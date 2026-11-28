package handlers

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"codon-backend/internal/httpx"
	"codon-backend/internal/middleware"
	"codon-backend/internal/models"
	"codon-backend/internal/services"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// BoardPaperHandler serves Board Papers (CR-004 sections 12 and 13): per course, the admin creates boards, then subjects
// under each board, then uploads many PDFs into a subject at once. Students go Board → Subject → Papers.
type BoardPaperHandler struct{ DB *gorm.DB }

func NewBoardPaperHandler(db *gorm.DB) *BoardPaperHandler { return &BoardPaperHandler{DB: db} }

type boardSubjectView struct {
	ID         uuid.UUID `json:"id"`
	BoardID    uuid.UUID `json:"board_id"`
	Name       string    `json:"name"`
	OrderIndex int       `json:"order_index"`
	Papers     int       `json:"papers"`
}

type boardView struct {
	ID         uuid.UUID          `json:"id"`
	CourseID   uuid.UUID          `json:"course_id"`
	Name       string             `json:"name"`
	OrderIndex int                `json:"order_index"`
	Subjects   []boardSubjectView `json:"subjects"`
}

// boards lists a course's boards with their subjects and paper counts. Students only see subjects with a paper and
// boards with such a subject.
func (h *BoardPaperHandler) boards(c *gin.Context, course string, studentView bool) []boardView {
	db := h.DB.WithContext(c.Request.Context())
	var bs []models.BoardPaperBoard
	db.Where("course_id = ?", course).Order("order_index, name").Find(&bs)
	out := []boardView{}
	if len(bs) == 0 {
		return out
	}
	ids := make([]uuid.UUID, len(bs))
	for i, b := range bs {
		ids[i] = b.ID
	}
	subs := []boardSubjectView{}
	active := ""
	if studentView {
		active = " AND d.is_active"
	}
	db.Raw(`SELECT s.id, s.board_id, s.name, s.order_index, count(d.id)::int AS papers FROM board_paper_subjects s
		LEFT JOIN reference_docs d ON d.board_subject_id = s.id AND d.kind = 'board_paper'`+active+`
		WHERE s.board_id IN ? GROUP BY s.id ORDER BY s.order_index, s.name`, ids).Scan(&subs)
	by := map[uuid.UUID][]boardSubjectView{}
	for _, s := range subs {
		if studentView && s.Papers == 0 {
			continue
		}
		by[s.BoardID] = append(by[s.BoardID], s)
	}
	for _, b := range bs {
		list := by[b.ID]
		if studentView && len(list) == 0 {
			continue
		}
		if list == nil {
			list = []boardSubjectView{}
		}
		out = append(out, boardView{ID: b.ID, CourseID: b.CourseID, Name: b.Name, OrderIndex: b.OrderIndex, Subjects: list})
	}
	return out
}

// StudentBoards godoc
//
//	@Summary	Board papers of my course: boards and their subjects (only those with papers)
//	@Tags		Reference
//	@Security	BearerAuth
//	@Param		course_id	query	string	false	"Course (defaults to mine)"
//	@Router		/api/v1/board-papers [get]
func (h *BoardPaperHandler) StudentBoards(c *gin.Context) {
	course := c.Query("course_id")
	if course == "" {
		if u := middleware.GetUser(c); u.SelectedCourseID != nil {
			course = u.SelectedCourseID.String()
		}
	}
	if _, err := uuid.Parse(course); err != nil {
		c.JSON(http.StatusOK, gin.H{"boards": []boardView{}})
		return
	}
	c.JSON(http.StatusOK, gin.H{"boards": h.boards(c, course, true)})
}

// StudentPapers godoc
//
//	@Summary	The papers of one board subject, in the admin's order
//	@Tags		Reference
//	@Security	BearerAuth
//	@Router		/api/v1/board-papers/subjects/{id} [get]
func (h *BoardPaperHandler) StudentPapers(c *gin.Context) {
	id, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	var s models.BoardPaperSubject
	if h.DB.First(&s, "id = ?", id).Error != nil {
		respondErr(c, http.StatusNotFound, "not_found", "subject not found")
		return
	}
	var b models.BoardPaperBoard
	h.DB.First(&b, "id = ?", s.BoardID)
	docs := []models.ReferenceDoc{}
	q := h.DB.Where("board_subject_id = ? AND kind = ?", id, models.RefBoardPaper)
	if middleware.GetUser(c).Role != models.RoleAdmin {
		q = q.Where("is_active")
	}
	q.Order("order_index, title").Find(&docs)
	c.JSON(http.StatusOK, gin.H{"board": b, "subject": s, "papers": docs})
}

// AdminBoards godoc
//
//	@Summary	Boards, subjects and paper counts of a course (Admin)
//	@Tags		Reference
//	@Security	BearerAuth
//	@Router		/api/v1/admin/board-papers/boards [get]
func (h *BoardPaperHandler) AdminBoards(c *gin.Context) {
	course := c.Query("course_id")
	if _, err := uuid.Parse(course); err != nil {
		respondErr(c, http.StatusBadRequest, "bad_request", "course_id is required")
		return
	}
	c.JSON(http.StatusOK, gin.H{"boards": h.boards(c, course, false)})
}

type boardNameReq struct {
	CourseID string  `json:"course_id"`
	Name     *string `json:"name"`
}

func cleanName(n *string, max int) (string, error) {
	if n == nil {
		return "", services.Invalid("invalid_name", "a name is needed")
	}
	v := strings.Join(strings.Fields(*n), " ")
	if v == "" || len([]rune(v)) > max {
		return "", services.Invalid("invalid_name", "a name is needed (up to 80 characters)")
	}
	return v, nil
}

func (h *BoardPaperHandler) AdminCreateBoard(c *gin.Context) {
	var r boardNameReq
	if c.ShouldBindJSON(&r) != nil {
		respondErr(c, http.StatusBadRequest, "bad_request", "bad body")
		return
	}
	course, err := uuid.Parse(r.CourseID)
	name, nerr := cleanName(r.Name, 80)
	if err != nil {
		respondErr(c, http.StatusBadRequest, "bad_request", "choose a course")
		return
	}
	if nerr != nil {
		respondService(c, nerr)
		return
	}
	var dup int64
	h.DB.Model(&models.BoardPaperBoard{}).Where("course_id = ? AND lower(name) = ?", course, strings.ToLower(name)).Count(&dup)
	if dup > 0 {
		respondErr(c, http.StatusConflict, "board_exists", "this course already has a board with that name")
		return
	}
	b := models.BoardPaperBoard{CourseID: course, Name: name}
	h.DB.Model(&models.BoardPaperBoard{}).Where("course_id = ?", course).Select("COALESCE(max(order_index), 0) + 1").Scan(&b.OrderIndex)
	if err := h.DB.Create(&b).Error; err != nil {
		httpx.Fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, b)
}

func (h *BoardPaperHandler) AdminUpdateBoard(c *gin.Context) {
	var r boardNameReq
	name, err := "", c.ShouldBindJSON(&r)
	if err == nil {
		name, err = cleanName(r.Name, 80)
	}
	if err != nil {
		respondErr(c, http.StatusBadRequest, "invalid_name", "a name is needed (up to 80 characters)")
		return
	}
	res := h.DB.Model(&models.BoardPaperBoard{}).Where("id = ?", c.Param("id")).Updates(map[string]interface{}{"name": name, "updated_at": time.Now()})
	if res.RowsAffected == 0 {
		respondErr(c, http.StatusNotFound, "not_found", "board not found")
		return
	}
	c.JSON(http.StatusOK, gin.H{"name": name})
}

// AdminDeleteBoard removes a board with its subjects and their papers.
func (h *BoardPaperHandler) AdminDeleteBoard(c *gin.Context) {
	id, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	err := h.DB.Transaction(func(tx *gorm.DB) error {
		var subIDs []uuid.UUID
		tx.Model(&models.BoardPaperSubject{}).Where("board_id = ?", id).Pluck("id", &subIDs)
		if len(subIDs) > 0 {
			if err := tx.Where("board_subject_id IN ?", subIDs).Delete(&models.ReferenceDoc{}).Error; err != nil {
				return err
			}
		}
		if err := tx.Where("board_id = ?", id).Delete(&models.BoardPaperSubject{}).Error; err != nil {
			return err
		}
		return tx.Delete(&models.BoardPaperBoard{}, "id = ?", id).Error
	})
	if err != nil {
		httpx.Fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"deleted": true})
}

func (h *BoardPaperHandler) AdminCreateSubject(c *gin.Context) {
	board, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	var r boardNameReq
	name, err := "", c.ShouldBindJSON(&r)
	if err == nil {
		name, err = cleanName(r.Name, 80)
	}
	if err != nil {
		respondErr(c, http.StatusBadRequest, "invalid_name", "a name is needed (up to 80 characters)")
		return
	}
	var n int64
	h.DB.Model(&models.BoardPaperBoard{}).Where("id = ?", board).Count(&n)
	if n == 0 {
		respondErr(c, http.StatusNotFound, "not_found", "board not found")
		return
	}
	h.DB.Model(&models.BoardPaperSubject{}).Where("board_id = ? AND lower(name) = ?", board, strings.ToLower(name)).Count(&n)
	if n > 0 {
		respondErr(c, http.StatusConflict, "subject_exists", "this board already has a subject with that name")
		return
	}
	s := models.BoardPaperSubject{BoardID: board, Name: name}
	h.DB.Model(&models.BoardPaperSubject{}).Where("board_id = ?", board).Select("COALESCE(max(order_index), 0) + 1").Scan(&s.OrderIndex)
	if err := h.DB.Create(&s).Error; err != nil {
		httpx.Fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, s)
}

func (h *BoardPaperHandler) AdminUpdateSubject(c *gin.Context) {
	var r boardNameReq
	name, err := "", c.ShouldBindJSON(&r)
	if err == nil {
		name, err = cleanName(r.Name, 80)
	}
	if err != nil {
		respondErr(c, http.StatusBadRequest, "invalid_name", "a name is needed (up to 80 characters)")
		return
	}
	res := h.DB.Model(&models.BoardPaperSubject{}).Where("id = ?", c.Param("id")).Updates(map[string]interface{}{"name": name, "updated_at": time.Now()})
	if res.RowsAffected == 0 {
		respondErr(c, http.StatusNotFound, "not_found", "subject not found")
		return
	}
	c.JSON(http.StatusOK, gin.H{"name": name})
}

func (h *BoardPaperHandler) AdminDeleteSubject(c *gin.Context) {
	id, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("board_subject_id = ?", id).Delete(&models.ReferenceDoc{}).Error; err != nil {
			return err
		}
		return tx.Delete(&models.BoardPaperSubject{}, "id = ?", id).Error
	})
	if err != nil {
		httpx.Fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"deleted": true})
}

// AdminAddPapers godoc
//
//	@Summary		Add many PDFs to a board subject at once (Admin)
//	@Description	Each paper is an uploaded reference_pdf; the title defaults to the file name without ".pdf". Up to 50 per call.
//	@Tags			Reference
//	@Security		BearerAuth
//	@Router			/api/v1/admin/board-papers/subjects/{id}/papers [post]
func (h *BoardPaperHandler) AdminAddPapers(c *gin.Context) {
	id, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	var r struct {
		Papers []struct {
			Title     string `json:"title"`
			FileKey   string `json:"file_key"`
			FileName  string `json:"file_name"`
			SizeBytes int64  `json:"size_bytes"`
		} `json:"papers"`
	}
	if c.ShouldBindJSON(&r) != nil || len(r.Papers) == 0 || len(r.Papers) > 50 {
		respondErr(c, http.StatusBadRequest, "bad_request", "send between 1 and 50 papers")
		return
	}
	var s models.BoardPaperSubject
	if h.DB.First(&s, "id = ?", id).Error != nil {
		respondErr(c, http.StatusNotFound, "not_found", "subject not found")
		return
	}
	var b models.BoardPaperBoard
	h.DB.First(&b, "id = ?", s.BoardID)
	docs := make([]models.ReferenceDoc, 0, len(r.Papers))
	var next int
	h.DB.Model(&models.ReferenceDoc{}).Where("board_subject_id = ?", id).Select("COALESCE(max(order_index), 0)").Scan(&next)
	for i, p := range r.Papers {
		if !strings.HasPrefix(p.FileKey, "reference_pdf/") {
			respondErr(c, http.StatusBadRequest, "invalid_pdf", "every PDF must be uploaded with purpose reference_pdf")
			return
		}
		title := strings.TrimSpace(p.Title)
		if title == "" {
			title = strings.TrimSpace(strings.TrimSuffix(strings.TrimSuffix(p.FileName, ".pdf"), ".PDF"))
		}
		if title == "" {
			title = "Paper " + strconv.Itoa(next+i+1)
		}
		if len([]rune(title)) > 160 {
			title = string([]rune(title)[:160])
		}
		docs = append(docs, models.ReferenceDoc{Kind: models.RefBoardPaper, Title: title, Board: b.Name, Subject: s.Name, FileKey: p.FileKey,
			FileName: p.FileName, SizeBytes: p.SizeBytes, IsActive: true, BoardSubjectID: &s.ID, OrderIndex: next + i + 1})
	}
	if err := h.DB.Create(&docs).Error; err != nil {
		httpx.Fail(c, err)
		return
	}
	_ = auditAdmin(h.DB.WithContext(c.Request.Context()), middleware.GetUser(c), "board_papers.add", "board_subject:"+s.ID.String(), nil, map[string]int{"papers": len(docs)})
	c.JSON(http.StatusCreated, gin.H{"papers": docs})
}

// AdminMove moves a board, a board subject or a paper up or down.
func (h *BoardPaperHandler) AdminMove(c *gin.Context) {
	var r struct {
		Kind      string `json:"kind"`
		ID        string `json:"id"`
		Direction string `json:"direction"`
	}
	if c.ShouldBindJSON(&r) != nil {
		respondErr(c, http.StatusBadRequest, "bad_request", "bad body")
		return
	}
	id, err := uuid.Parse(r.ID)
	table, parent := map[string]string{"board": "board_paper_boards", "subject": "board_paper_subjects", "paper": "reference_docs"}[r.Kind],
		map[string]string{"board": "course_id", "subject": "board_id", "paper": "board_subject_id"}[r.Kind]
	if err != nil || table == "" || (r.Direction != "up" && r.Direction != "down") {
		respondErr(c, http.StatusBadRequest, "bad_request", "kind (board, subject or paper), id and direction are needed")
		return
	}
	err = h.DB.Transaction(func(tx *gorm.DB) error {
		p := parentOf(tx, table, parent, id)
		if p == uuid.Nil {
			return services.NotFound("not_found", "not found")
		}
		var ids []uuid.UUID
		order := "order_index, name"
		if r.Kind == "paper" {
			order = "order_index, title"
		}
		tx.Table(table).Where(parent+" = ?", p).Order(order).Pluck("id", &ids)
		reordered, moved := moveInList(ids, id, r.Direction)
		if !moved {
			return nil
		}
		for i, x := range reordered {
			if err := tx.Table(table).Where("id = ?", x).Update("order_index", i+1).Error; err != nil {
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
