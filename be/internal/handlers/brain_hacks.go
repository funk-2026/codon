package handlers

import (
	"codon-backend/internal/bunny"
	"context"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"codon-backend/internal/httpx"
	"codon-backend/internal/items"
	"codon-backend/internal/media"
	"codon-backend/internal/middleware"
	"codon-backend/internal/models"
	"codon-backend/internal/pagination"
	"codon-backend/internal/services"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// BrainHackHandler: short study/wellbeing tips authored by teachers, approved
// by admins (same review workflow as tests and content), read by students.
type BrainHackHandler struct {
	DB     *gorm.DB
	Review *services.ReviewService
}

func NewBrainHackHandler(db *gorm.DB) *BrainHackHandler {
	return &BrainHackHandler{DB: db, Review: services.NewReviewService(db)}
}

var defaultHackCategories = []string{"Speed Reading", "Fourth Book", "Sleep", "Breathing"}

type hackRequest struct {
	Title        *string `json:"title"`
	Category     *string `json:"category"`
	Body         *string `json:"body"`
	CoverMediaID *string `json:"cover_media_id"`
	// Kind is "article" or "video"; a video needs a video_url (https) and has no body.
	Kind            *string `json:"kind"`
	VideoURL        *string `json:"video_url"`
	DurationSeconds *int    `json:"duration_seconds"`
	// VideoFileKey is an uploaded video ("bunny:<guid>" from /uploads/presign purpose video).
	VideoFileKey *string `json:"video_file_key"`
	CourseID     *string `json:"course_id"`
	// The article template fields around the body.
	Intro      *string `json:"intro"`
	Takeaway   *string `json:"takeaway"`
	AuthorLine *string `json:"author_line"`
}

func readMinutes(body string) int {
	n := len(strings.Fields(body)) / 200
	if n < 1 {
		return 1
	}
	return n
}

type hackView struct {
	models.BrainHack
	MyRating *int `json:"my_rating,omitempty"`
	// PlaybackURL is the HLS stream of an uploaded video, played in the lecture player.
	PlaybackURL string `json:"playback_url,omitempty"`
}

func hackPlayback(b models.BrainHack) string {
	if strings.HasPrefix(b.VideoFileKey, "bunny:") {
		return bunny.PlaybackURL(bunny.GUIDFromKey(b.VideoFileKey))
	}
	return ""
}

func (h *BrainHackHandler) mediaMap(c *gin.Context, hs []models.BrainHack) map[string]media.View {
	mc := media.NewCollector()
	for i := range hs {
		mc.Add(hs[i].ContentFormat, &hs[i].Body)
		mc.AddID(hs[i].CoverMediaID)
	}
	return media.NewService(h.DB).ResolveCollector(c.Request.Context(), mc, media.URLTTL(nil))
}

func (h *BrainHackHandler) apply(c *gin.Context, tx *gorm.DB, actor *models.User, b *models.BrainHack, req hackRequest) error {
	if req.Title != nil {
		t := strings.TrimSpace(*req.Title)
		if t == "" || utf8.RuneCountInString(t) > 120 {
			return services.Coded(http.StatusBadRequest, "invalid_title", "title must be 1-120 characters")
		}
		b.Title = t
	}
	if req.Category != nil {
		cat := strings.TrimSpace(*req.Category)
		if cat == "" || utf8.RuneCountInString(cat) > 30 {
			return services.Coded(http.StatusBadRequest, "invalid_category", "category must be 1-30 characters")
		}
		b.Category = cat
	}
	if req.Kind != nil {
		if *req.Kind != "article" && *req.Kind != "video" {
			return services.Coded(http.StatusBadRequest, "invalid_kind", "kind must be article or video")
		}
		b.Kind = *req.Kind
	}
	if req.VideoURL != nil {
		u := strings.TrimSpace(*req.VideoURL)
		if u != "" && (!strings.HasPrefix(u, "https://") || len(u) > 500) {
			return services.Coded(http.StatusBadRequest, "invalid_video_url", "the video link must start with https://")
		}
		b.VideoURL = u
	}
	if req.VideoFileKey != nil {
		k := strings.TrimSpace(*req.VideoFileKey)
		if k != "" && (!strings.HasPrefix(k, "bunny:") || len(k) > 200) {
			return services.Coded(http.StatusBadRequest, "invalid_video", "upload the video first")
		}
		b.VideoFileKey = k
	}
	if req.CourseID != nil {
		id, err := uuid.Parse(*req.CourseID)
		if err != nil {
			return services.Coded(http.StatusBadRequest, "invalid_course", "invalid course_id")
		}
		if !CourseAllowed(actor, id) {
			return services.Coded(http.StatusForbidden, "course_not_allowed", "you can only work in the course you were given")
		}
		b.CourseID = &id
	}
	for dst, src := range map[*string]*string{&b.Intro: req.Intro, &b.Takeaway: req.Takeaway, &b.AuthorLine: req.AuthorLine} {
		if src != nil {
			v := strings.TrimSpace(*src)
			if utf8.RuneCountInString(v) > 400 {
				return services.Coded(http.StatusBadRequest, "too_long", "intro, key takeaway and author line can be at most 400 characters")
			}
			*dst = v
		}
	}
	if req.DurationSeconds != nil {
		if *req.DurationSeconds < 0 || *req.DurationSeconds > 6*3600 {
			return services.Coded(http.StatusBadRequest, "invalid_duration", "duration must be between 0 seconds and 6 hours")
		}
		b.DurationSeconds = *req.DurationSeconds
	}
	if req.Body != nil {
		if strings.TrimSpace(*req.Body) == "" && b.Kind != "video" && (req.Kind == nil || *req.Kind != "video") {
			return services.Coded(http.StatusBadRequest, "invalid_body", "body is required")
		}
		b.Body = *req.Body
		b.ReadMinutes = readMinutes(b.Body)
	}
	if req.CoverMediaID != nil {
		if *req.CoverMediaID == "" {
			b.CoverMediaID = nil
		} else {
			id, err := uuid.Parse(*req.CoverMediaID)
			if err != nil {
				return services.Coded(http.StatusBadRequest, "invalid_id", "invalid cover_media_id")
			}
			if err := media.CheckOwned(c.Request.Context(), tx, actor, id, "brain_hack_image"); err != nil {
				return err
			}
			b.CoverMediaID = &id
		}
	}
	if b.Title == "" || b.Category == "" || (b.Body == "" && b.Kind != "video") {
		return nil // incomplete draft is fine; completeness is enforced on submit
	}
	if b.Kind == "video" && b.Body == "" {
		return nil // a video has no body to check for images
	}
	return media.SaveRefs(c.Request.Context(), tx, actor, "brain_hack", b.ID, b.ContentFormat,
		[]media.Field{{Name: "body", Text: b.Body, Kind: "explanation"}})
}

func (h *BrainHackHandler) mine(c *gin.Context) (*models.BrainHack, bool) {
	user := middleware.GetUser(c)
	var b models.BrainHack
	q := h.DB.WithContext(c.Request.Context()).Where("id = ?", c.Param("id"))
	if !canManageAllContent(user) {
		q = q.Where("author_id = ?", user.ID)
	}
	if q.First(&b).Error != nil {
		respondErr(c, http.StatusNotFound, "not_found", "brain hack not found")
		return nil, false
	}
	return &b, true
}

// Create godoc
//
//	@Summary		Create a Brain Hack draft (Teacher)
//	@Description	Body is rich text v1 (images via uploaded `brain_hack_image` media); optional cover image. Goes through draft → review → approved → published like other content.
//	@Tags			BrainHacks
//	@Security		BearerAuth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		hackRequest	true	"Hack"
//	@Success		201		{object}	models.BrainHack
//	@Router			/api/v1/teacher/brain-hacks [post]
func (h *BrainHackHandler) Create(c *gin.Context) {
	user := middleware.GetUser(c)
	var req hackRequest
	bound := c.ShouldBindJSON(&req) == nil
	isVideo := req.Kind != nil && *req.Kind == "video"
	if !bound || req.Title == nil || req.Category == nil || (req.Body == nil && !isVideo) {
		respondErr(c, http.StatusBadRequest, "bad_request", "title, category and body are required")
		return
	}
	b := models.BrainHack{ID: uuid.New(), AuthorID: user.ID, Status: models.StatusDraft, ContentFormat: models.ContentFormatRichV1, Kind: "article", CourseID: user.SelectedCourseID}
	if user.Role == models.RoleTeacher && user.TeacherCourseID != nil {
		b.CourseID = user.TeacherCourseID
	}
	err := h.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		if err := h.apply(c, tx, user, &b, req); err != nil {
			return err
		}
		if b.Kind == "video" {
			// Videos are numbered Video 1, 2, 3 in the order they were added; the admin can move them.
			tx.Model(&models.BrainHack{}).Where("kind = 'video' AND course_id IS NOT DISTINCT FROM ?", b.CourseID).Select("COALESCE(max(order_index), 0) + 1").Scan(&b.OrderIndex)
			// An admin's uploaded video goes live at once (CR-004 section 24); a teacher's goes to review.
			if user.Role == models.RoleAdmin && b.VideoFileKey != "" && b.Title != "" && b.Category != "" {
				now := time.Now()
				b.Status, b.ReviewedBy, b.ReviewedAt = models.StatusPublished, &user.ID, &now
			}
		}
		return tx.Create(&b).Error
	})
	if err != nil {
		respondService(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"brain_hack": b, "media": h.mediaMap(c, []models.BrainHack{b})})
}

// Update godoc
//
//	@Summary		Edit a Brain Hack (Teacher) — draft or rejected only
//	@Tags			BrainHacks
//	@Security		BearerAuth
//	@Accept			json
//	@Produce		json
//	@Param			id		path		string		true	"Brain hack UUID"
//	@Param			body	body		hackRequest	true	"Fields"
//	@Success		200		{object}	models.BrainHack
//	@Router			/api/v1/teacher/brain-hacks/{id} [patch]
func (h *BrainHackHandler) Update(c *gin.Context) {
	user := middleware.GetUser(c)
	b, ok := h.mine(c)
	if !ok {
		return
	}
	if b.Status != models.StatusDraft && b.Status != models.StatusRejected && user.Role != models.RoleAdmin {
		respondErr(c, http.StatusConflict, "locked", "only drafts and rejected hacks can be edited")
		return
	}
	var req hackRequest
	if c.ShouldBindJSON(&req) != nil {
		respondErr(c, http.StatusBadRequest, "bad_request", "invalid body")
		return
	}
	err := h.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		if err := h.apply(c, tx, user, b, req); err != nil {
			return err
		}
		return tx.Save(b).Error
	})
	if err != nil {
		respondService(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"brain_hack": b, "media": h.mediaMap(c, []models.BrainHack{*b})})
}

// Submit godoc
//
//	@Summary		Submit a Brain Hack for review (Teacher)
//	@Tags			BrainHacks
//	@Security		BearerAuth
//	@Param			id	path	string	true	"Brain hack UUID"
//	@Success		200	{object}	messageResponse
//	@Router			/api/v1/teacher/brain-hacks/{id}/submit-for-review [post]
func (h *BrainHackHandler) Submit(c *gin.Context) {
	user := middleware.GetUser(c)
	id, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	gate := func(ctx context.Context, id uuid.UUID) error {
		var b models.BrainHack
		if err := h.DB.WithContext(ctx).First(&b, "id = ?", id).Error; err != nil {
			return err
		}
		if b.Kind == "video" {
			if b.Title == "" || b.Category == "" || (b.VideoURL == "" && b.VideoFileKey == "") {
				return services.Invalid("incomplete", "title, category and the video are required")
			}
			return nil
		}
		if b.Title == "" || b.Body == "" || b.Category == "" {
			return services.Invalid("incomplete", "title, category and body are required")
		}
		return nil
	}
	if err := h.Review.SubmitWithNote(c.Request.Context(), user, services.ReviewHack, id, gate, submitNote(c)); err != nil {
		respondService(c, err)
		return
	}
	c.JSON(http.StatusOK, messageResponse{Message: "submitted for review"})
}

// Publish godoc
//
//	@Summary		Publish an approved Brain Hack (Teacher)
//	@Tags			BrainHacks
//	@Security		BearerAuth
//	@Param			id	path	string	true	"Brain hack UUID"
//	@Success		200	{object}	messageResponse
//	@Router			/api/v1/teacher/brain-hacks/{id}/publish [post]
func (h *BrainHackHandler) Publish(c *gin.Context) {
	id, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	if err := h.Review.Publish(c.Request.Context(), middleware.GetUser(c), services.ReviewHack, id, nil); err != nil {
		respondService(c, err)
		return
	}
	c.JSON(http.StatusOK, messageResponse{Message: "published"})
}

// Delete godoc
//
//	@Summary		Delete a draft/rejected Brain Hack (Teacher)
//	@Tags			BrainHacks
//	@Security		BearerAuth
//	@Param			id	path	string	true	"Brain hack UUID"
//	@Success		200	{object}	messageResponse
//	@Router			/api/v1/teacher/brain-hacks/{id} [delete]
func (h *BrainHackHandler) Delete(c *gin.Context) {
	b, ok := h.mine(c)
	if !ok {
		return
	}
	if (b.Status == models.StatusApproved || b.Status == models.StatusPublished) && middleware.GetUser(c).Role != models.RoleAdmin {
		respondErr(c, http.StatusConflict, "locked", "approved or published hacks can't be deleted")
		return
	}
	h.DB.Transaction(func(tx *gorm.DB) error {
		media.DeleteRefs(tx, "brain_hack", b.ID)
		items.Cleanup(tx, items.BrainHack, b.ID)
		return tx.Delete(b).Error
	})
	c.JSON(http.StatusOK, messageResponse{Message: "deleted"})
}

// TeacherList godoc
//
//	@Summary		My Brain Hacks (Teacher)
//	@Tags			BrainHacks
//	@Security		BearerAuth
//	@Produce		json
//	@Success		200	{object}	map[string]interface{}
//	@Router			/api/v1/teacher/brain-hacks [get]
func (h *BrainHackHandler) TeacherList(c *gin.Context) {
	user := middleware.GetUser(c)
	q := h.DB.WithContext(c.Request.Context())
	if !canManageAllContent(user) {
		q = q.Where("author_id = ?", user.ID)
	}
	if course := scopedCourseParam(c, c.Query("course_id")); course != "" {
		q = q.Where("course_id = ?", course)
	}
	hs, next, err := paged(c, q, "brain_hacks", hackKey)
	if err != nil {
		httpx.Fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"brain_hacks": hs, "next_cursor": nilIfEmpty(next), "media": h.mediaMap(c, hs)})
}

// TeacherGet godoc
//
//	@Summary		One of my Brain Hacks (Teacher)
//	@Tags			BrainHacks
//	@Security		BearerAuth
//	@Produce		json
//	@Param			id	path		string	true	"Brain hack UUID"
//	@Success		200	{object}	map[string]interface{}
//	@Router			/api/v1/teacher/brain-hacks/{id} [get]
func (h *BrainHackHandler) TeacherGet(c *gin.Context) {
	b, ok := h.mine(c)
	if !ok {
		return
	}
	c.JSON(http.StatusOK, gin.H{"brain_hack": b, "media": h.mediaMap(c, []models.BrainHack{*b})})
}

// AdminList godoc
//
//	@Summary		Brain Hacks awaiting review (Admin)
//	@Tags			BrainHacks
//	@Security		BearerAuth
//	@Produce		json
//	@Param			status	query		string	false	"Default pending_review"
//	@Success		200		{object}	map[string]interface{}
//	@Router			/api/v1/admin/brain-hacks [get]
func (h *BrainHackHandler) AdminList(c *gin.Context) {
	status, ok := statusParam(c)
	if !ok {
		return
	}
	q := h.DB.WithContext(c.Request.Context()).Where("status = ?", status)
	hs, next, err := paged(c, q, "brain_hacks", hackKey)
	if err != nil {
		httpx.Fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"brain_hacks": hs, "next_cursor": nilIfEmpty(next), "media": h.mediaMap(c, hs)})
}

// AdminGet godoc
//
//	@Summary		One Brain Hack with images (Admin)
//	@Tags			BrainHacks
//	@Security		BearerAuth
//	@Produce		json
//	@Param			id	path		string	true	"Brain hack UUID"
//	@Success		200	{object}	map[string]interface{}
//	@Router			/api/v1/admin/brain-hacks/{id} [get]
func (h *BrainHackHandler) AdminGet(c *gin.Context) {
	var b models.BrainHack
	if h.DB.First(&b, "id = ?", c.Param("id")).Error != nil {
		respondErr(c, http.StatusNotFound, "not_found", "brain hack not found")
		return
	}
	c.JSON(http.StatusOK, gin.H{"brain_hack": b, "media": h.mediaMap(c, []models.BrainHack{b})})
}

// Approve godoc
//
//	@Summary		Approve a Brain Hack (Admin)
//	@Tags			BrainHacks
//	@Security		BearerAuth
//	@Param			id	path	string	true	"Brain hack UUID"
//	@Success		200	{object}	messageResponse
//	@Router			/api/v1/admin/brain-hacks/{id}/approve [post]
func (h *BrainHackHandler) Approve(c *gin.Context) {
	id, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	if err := h.Review.Approve(c.Request.Context(), middleware.GetUser(c), services.ReviewHack, id); err != nil {
		respondService(c, err)
		return
	}
	c.JSON(http.StatusOK, messageResponse{Message: "approved"})
}

// Reject godoc
//
//	@Summary		Reject a Brain Hack (Admin)
//	@Tags			BrainHacks
//	@Security		BearerAuth
//	@Accept			json
//	@Param			id		path	string					true	"Brain hack UUID"
//	@Param			body	body	rejectContentRequest	true	"Reason"
//	@Success		200		{object}	messageResponse
//	@Router			/api/v1/admin/brain-hacks/{id}/reject [post]
func (h *BrainHackHandler) Reject(c *gin.Context) {
	id, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	var req rejectContentRequest
	if !httpx.Bind(c, &req) {
		return
	}
	if err := h.Review.Reject(c.Request.Context(), middleware.GetUser(c), services.ReviewHack, id, req.Reason); err != nil {
		respondService(c, err)
		return
	}
	c.JSON(http.StatusOK, messageResponse{Message: "rejected"})
}

// StudentList godoc
//
//	@Summary		Published Brain Hacks (Student)
//	@Description	Cursor-paginated; `category` filter; `sort=rating`. Cards carry rating aggregates and the caller's own rating.
//	@Tags			BrainHacks
//	@Security		BearerAuth
//	@Produce		json
//	@Param			category	query		string	false	"Category"
//	@Param			sort		query		string	false	"rating"
//	@Success		200			{object}	map[string]interface{}
//	@Router			/api/v1/brain-hacks [get]
func (h *BrainHackHandler) StudentList(c *gin.Context) {
	user := middleware.GetUser(c)
	limit := pagination.Limit(c.Query("limit"))
	q := h.DB.Model(&models.BrainHack{}).Where("brain_hacks.status = ?", models.StatusPublished)
	course := c.Query("course_id")
	if course == "" && user.SelectedCourseID != nil {
		course = user.SelectedCourseID.String()
	}
	if course != "" {
		q = q.Where("brain_hacks.course_id = ?", course)
	}
	videosInOrder := c.Query("kind") == "video" && c.Query("sort") != "rating"
	if v := c.Query("category"); v != "" {
		q = q.Where("brain_hacks.category = ?", v)
	}
	if v := c.Query("kind"); v == "article" || v == "video" {
		q = q.Where("brain_hacks.kind = ?", v)
	}
	switch {
	case videosInOrder:
		// Videos are a numbered list (Video 1, 2, 3) in the admin's order, all at once.
		q = q.Order("order_index ASC, created_at ASC").Limit(500)
	case c.Query("sort") == "rating":
		q = q.Order("rating_avg DESC, rating_count DESC").Limit(limit)
	default:
		q = pagination.Apply(q, "brain_hacks", pagination.Decode(c.Query("cursor")), limit)
	}
	var hs []models.BrainHack
	q.Find(&hs)
	next := ""
	if c.Query("sort") != "rating" && !videosInOrder {
		hs, next = pagination.Page(hs, limit, func(b models.BrainHack) (time.Time, uuid.UUID) { return b.CreatedAt, b.ID })
	}
	ids := make([]uuid.UUID, len(hs))
	for i, b := range hs {
		ids[i] = b.ID
	}
	mine := items.MyRatings(c.Request.Context(), h.DB, user.ID, items.BrainHack, ids)
	views := make([]hackView, len(hs))
	for i, b := range hs {
		views[i] = hackView{BrainHack: b, MyRating: items.Ptr(mine, b.ID), PlaybackURL: hackPlayback(b)}
	}
	c.JSON(http.StatusOK, gin.H{"brain_hacks": views, "next_cursor": nilIfEmpty(next), "media": h.mediaMap(c, hs)})
}

// Categories godoc
//
//	@Summary		Brain Hack categories in use
//	@Description	Categories are data: the defaults (Focus, Memory, Exam Day) plus any others in published hacks.
//	@Tags			BrainHacks
//	@Security		BearerAuth
//	@Produce		json
//	@Success		200	{object}	map[string]interface{}
//	@Router			/api/v1/brain-hacks/categories [get]
func (h *BrainHackHandler) Categories(c *gin.Context) {
	var cats []string
	h.DB.Model(&models.BrainHack{}).Where("status = ?", models.StatusPublished).Distinct().Pluck("category", &cats)
	seen := map[string]bool{}
	out := []string{}
	for _, x := range append(append([]string{}, defaultHackCategories...), cats...) {
		if !seen[x] {
			seen[x] = true
			out = append(out, x)
		}
	}
	c.JSON(http.StatusOK, gin.H{"categories": out})
}

// StudentGet godoc
//
//	@Summary		One published Brain Hack (Student)
//	@Tags			BrainHacks
//	@Security		BearerAuth
//	@Produce		json
//	@Param			id	path		string	true	"Brain hack UUID"
//	@Success		200	{object}	map[string]interface{}
//	@Router			/api/v1/brain-hacks/{id} [get]
func (h *BrainHackHandler) StudentGet(c *gin.Context) {
	user := middleware.GetUser(c)
	var b models.BrainHack
	if h.DB.First(&b, "id = ? AND status = ?", c.Param("id"), models.StatusPublished).Error != nil {
		respondErr(c, http.StatusNotFound, "not_found", "brain hack not found")
		return
	}
	v := hackView{BrainHack: b, PlaybackURL: hackPlayback(b)}
	var r models.Rating
	if h.DB.Where("user_id = ? AND item_type = 'brain_hack' AND item_id = ?", user.ID, b.ID).First(&r).Error == nil {
		x := r.Value
		v.MyRating = &x
	}
	c.JSON(http.StatusOK, gin.H{"brain_hack": v, "media": h.mediaMap(c, []models.BrainHack{b})})
}

func hackKey(b models.BrainHack) (time.Time, uuid.UUID) { return b.CreatedAt, b.ID }

// Move godoc
//
//	@Summary	Move a Brain Hack video up or down in the numbered list (Teacher/Admin)
//	@Tags		BrainHacks
//	@Security	BearerAuth
//	@Router		/api/v1/teacher/brain-hacks/{id}/move [post]
func (h *BrainHackHandler) Move(c *gin.Context) {
	b, ok := h.mine(c)
	if !ok {
		return
	}
	var r struct {
		Direction string `json:"direction"`
	}
	if c.ShouldBindJSON(&r) != nil || (r.Direction != "up" && r.Direction != "down") {
		respondErr(c, http.StatusBadRequest, "bad_request", "direction must be up or down")
		return
	}
	err := h.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		var ids []uuid.UUID
		tx.Model(&models.BrainHack{}).Where("kind = ? AND course_id IS NOT DISTINCT FROM ?", b.Kind, b.CourseID).Order("order_index, created_at").Pluck("id", &ids)
		reordered, moved := moveInList(ids, b.ID, r.Direction)
		if !moved {
			return nil
		}
		for i, id := range reordered {
			if err := tx.Model(&models.BrainHack{}).Where("id = ?", id).UpdateColumn("order_index", i+1).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		httpx.Fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"moved": true})
}
