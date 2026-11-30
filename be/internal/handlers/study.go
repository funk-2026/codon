package handlers

import (
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"codon-backend/internal/media"
	"codon-backend/internal/middleware"
	"codon-backend/internal/models"
	"codon-backend/internal/services"
)

// StudyHandler serves Pulse (one-minute revision items) and Schema (syllabus topics with a status per student).
// Both read the Course Structure: subjects, chapters and topics, in the order set there.
type StudyHandler struct{ DB *gorm.DB }

func NewStudyHandler(db *gorm.DB) *StudyHandler { return &StudyHandler{DB: db} }

// PulseMaxBody is the longest text explanation of a Pulse item (characters).
const PulseMaxBody = 6000

// ── Pulse ────────────────────────────────────────────────────────────────────

type pulseRow struct {
	ID           uuid.UUID  `json:"id"`
	Title        string     `json:"title"`
	Body         string     `json:"body"`
	MediaID      *uuid.UUID `json:"media_id,omitempty"`
	SubjectID    uuid.UUID  `json:"subject_id"`
	SubjectName  string     `json:"subject_name"`
	SubjectOrder int        `json:"subject_order"`
	ChapterID    uuid.UUID  `json:"chapter_id"`
	ChapterName  string     `json:"chapter_name"`
	ChapterOrder int        `json:"chapter_order"`
	TopicID      *uuid.UUID `json:"topic_id,omitempty"`
	TopicName    string     `json:"topic_name,omitempty"`
	OrderIndex   int        `json:"order_index"`
	Read         bool       `json:"read"`
}

const pulseSelect = `SELECT p.id, p.title, p.body, p.media_id, p.subject_id, s.name AS subject_name, s.order_index AS subject_order,
	p.chapter_id, ch.name AS chapter_name, ch.order_index AS chapter_order, p.topic_id, COALESCE(t.name, '') AS topic_name,
	p.order_index, (r.item_id IS NOT NULL) AS read
	FROM pulse_items p JOIN subjects s ON s.id = p.subject_id JOIN chapters ch ON ch.id = p.chapter_id
	LEFT JOIN topics t ON t.id = p.topic_id
	LEFT JOIN pulse_reads r ON r.item_id = p.id AND r.user_id = ?`

// The Course Structure order, used by every list here.
const pulseOrder = " ORDER BY s.order_index, s.name, ch.order_index, ch.name, t.order_index NULLS FIRST, p.order_index, p.created_at"

func (h *StudyHandler) pulseRows(c *gin.Context, course string, forStudent bool) ([]pulseRow, map[string]media.View) {
	user := middleware.GetUser(c)
	rows := []pulseRow{}
	q := pulseSelect + " WHERE p.is_active"
	if forStudent {
		q += " AND " + visibleSQL(models.SwitchPulse, "p.subject_id", "p.chapter_id")
	}
	args := []interface{}{user.ID}
	if course != "" {
		q += " AND p.course_id = ?"
		args = append(args, course)
	}
	h.DB.WithContext(c.Request.Context()).Raw(q+pulseOrder, args...).Scan(&rows)
	mc := media.NewCollector()
	for i := range rows {
		mc.AddID(rows[i].MediaID)
	}
	return rows, media.NewService(h.DB).ResolveCollector(c.Request.Context(), mc, media.URLTTL(nil))
}

// PulseList is every active Pulse item of the course, in Course Structure order, with whether I have read it.
func (h *StudyHandler) PulseList(c *gin.Context) {
	rows, m := h.pulseRows(c, c.Query("course_id"), true)
	c.JSON(http.StatusOK, gin.H{"items": rows, "media": m})
}

// PulseRead notes that I read an item. Only the first read counts.
func (h *StudyHandler) PulseRead(c *gin.Context) {
	user := middleware.GetUser(c)
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		respondErr(c, http.StatusBadRequest, "invalid_id", "bad id")
		return
	}
	var n int64
	h.DB.Model(&models.PulseItem{}).Where("id = ? AND is_active", id).Count(&n)
	if n == 0 {
		respondErr(c, http.StatusNotFound, "not_found", "item not found")
		return
	}
	h.DB.Clauses(clause.OnConflict{DoNothing: true}).Create(&models.PulseRead{UserID: user.ID, ItemID: id, ReadAt: time.Now()})
	c.JSON(http.StatusOK, gin.H{"read": true})
}

type pulseDone struct {
	ID          uuid.UUID `json:"id"`
	Title       string    `json:"title"`
	SubjectName string    `json:"subject"`
	ChapterName string    `json:"chapter"`
	ReadAt      time.Time `json:"read_at"`
}

// MyPulseReads feeds the Pulse graph: each item I read, with the time.
func (h *StudyHandler) MyPulseReads(c *gin.Context) {
	user := middleware.GetUser(c)
	rows := []pulseDone{}
	h.DB.WithContext(c.Request.Context()).Raw(`SELECT p.id, p.title, s.name AS subject_name, ch.name AS chapter_name, r.read_at
		FROM pulse_reads r JOIN pulse_items p ON p.id = r.item_id JOIN subjects s ON s.id = p.subject_id JOIN chapters ch ON ch.id = p.chapter_id
		WHERE r.user_id = ? ORDER BY r.read_at`, user.ID).Scan(&rows)
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

type pulseReq struct {
	CourseID  string  `json:"course_id"`
	SubjectID string  `json:"subject_id"`
	ChapterID string  `json:"chapter_id"`
	TopicID   *string `json:"topic_id"`
	Title     *string `json:"title"`
	Body      *string `json:"body"`
	// MediaID is a pulse_image upload; "" removes the image.
	MediaID *string `json:"media_id"`
}

// optUUID reads an optional id: nil = not sent, "" = clear.
func optUUID(s *string) (id *uuid.UUID, clear bool, ok bool) {
	if s == nil {
		return nil, false, true
	}
	if strings.TrimSpace(*s) == "" {
		return nil, true, true
	}
	v, err := uuid.Parse(strings.TrimSpace(*s))
	if err != nil {
		return nil, false, false
	}
	return &v, false, true
}

// topicInChapter checks a topic belongs to the chapter.
func (h *StudyHandler) topicInChapter(topic, chapter uuid.UUID) bool {
	var n int64
	h.DB.Model(&models.Topic{}).Where("id = ? AND chapter_id = ?", topic, chapter).Count(&n)
	return n > 0
}

// TeacherPulseCreate adds an item. Teachers and admins publish straight away; Pulse items are short and carry no answer key.
func (h *StudyHandler) TeacherPulseCreate(c *gin.Context) {
	user := middleware.GetUser(c)
	var r pulseReq
	if c.ShouldBindJSON(&r) != nil || r.Title == nil || strings.TrimSpace(*r.Title) == "" {
		respondErr(c, http.StatusBadRequest, "invalid_body", "a subtopic name is needed")
		return
	}
	course, e1 := uuid.Parse(r.CourseID)
	subject, e2 := uuid.Parse(r.SubjectID)
	chapter, e3 := uuid.Parse(r.ChapterID)
	if e1 != nil || e2 != nil || e3 != nil {
		respondErr(c, http.StatusBadRequest, "invalid_body", "choose the course, subject and chapter")
		return
	}
	if !requireCourse(c, course) {
		return
	}
	var ch models.Chapter
	if h.DB.Where("id = ? AND subject_id = ?", chapter, subject).First(&ch).Error != nil {
		respondErr(c, http.StatusBadRequest, "invalid_chapter", "that chapter is not in that subject")
		return
	}
	item := models.PulseItem{CourseID: course, SubjectID: subject, ChapterID: chapter, Title: strings.TrimSpace(*r.Title), AuthorID: &user.ID, IsActive: true}
	if !h.applyPulse(c, &item, r) {
		return
	}
	var next int
	h.DB.Model(&models.PulseItem{}).Where("chapter_id = ?", chapter).Select("COALESCE(max(order_index), 0) + 1").Scan(&next)
	item.OrderIndex = next
	if err := h.DB.Create(&item).Error; err != nil {
		respondErr(c, http.StatusInternalServerError, "internal", "could not save")
		return
	}
	c.JSON(http.StatusCreated, item)
}

// applyPulse copies body, topic and image from a request onto an item, checking each.
func (h *StudyHandler) applyPulse(c *gin.Context, item *models.PulseItem, r pulseReq) bool {
	if r.Body != nil {
		b := strings.TrimSpace(*r.Body)
		if utf8.RuneCountInString(b) > PulseMaxBody {
			respondErr(c, http.StatusBadRequest, "body_too_long", "the explanation can be at most 6000 characters")
			return false
		}
		item.Body = b
	}
	if id, clear, ok := optUUID(r.TopicID); !ok {
		respondErr(c, http.StatusBadRequest, "invalid_topic", "invalid topic_id")
		return false
	} else if clear {
		item.TopicID = nil
	} else if id != nil {
		if !h.topicInChapter(*id, item.ChapterID) {
			respondErr(c, http.StatusBadRequest, "invalid_topic", "that topic is not in this chapter")
			return false
		}
		item.TopicID = id
	}
	if id, clear, ok := optUUID(r.MediaID); !ok {
		respondErr(c, http.StatusBadRequest, "invalid_id", "invalid media_id")
		return false
	} else if clear {
		item.MediaID = nil
	} else if id != nil {
		if err := media.CheckOwned(c.Request.Context(), h.DB, middleware.GetUser(c), *id, "pulse_image"); err != nil {
			respondService(c, err)
			return false
		}
		item.MediaID = id
	}
	return true
}

func (h *StudyHandler) TeacherPulseList(c *gin.Context) {
	rows, m := h.pulseRows(c, scopedCourseParam(c, c.Query("course_id")), false)
	c.JSON(http.StatusOK, gin.H{"items": rows, "media": m})
}

func (h *StudyHandler) TeacherPulseUpdate(c *gin.Context) {
	var item models.PulseItem
	if h.DB.First(&item, "id = ?", c.Param("id")).Error != nil {
		respondErr(c, http.StatusNotFound, "not_found", "item not found")
		return
	}
	if !requireCourse(c, item.CourseID) {
		return
	}
	var r pulseReq
	if c.ShouldBindJSON(&r) != nil {
		respondErr(c, http.StatusBadRequest, "invalid_body", "bad body")
		return
	}
	if r.Title != nil && strings.TrimSpace(*r.Title) != "" {
		item.Title = strings.TrimSpace(*r.Title)
	}
	if !h.applyPulse(c, &item, r) {
		return
	}
	h.DB.Save(&item)
	c.JSON(http.StatusOK, item)
}

func (h *StudyHandler) TeacherPulseDelete(c *gin.Context) {
	var item models.PulseItem
	if h.DB.First(&item, "id = ?", c.Param("id")).Error != nil {
		respondErr(c, http.StatusNotFound, "not_found", "item not found")
		return
	}
	if !requireCourse(c, item.CourseID) {
		return
	}
	h.DB.Where("item_id = ?", item.ID).Delete(&models.PulseRead{})
	h.DB.Delete(&models.PulseItem{}, "id = ?", item.ID)
	c.JSON(http.StatusOK, gin.H{"deleted": true})
}

// PulseMove swaps an item with its neighbour in the same chapter (direction "up" or "down").
func (h *StudyHandler) TeacherPulseMove(c *gin.Context) {
	var it models.PulseItem
	if h.DB.First(&it, "id = ?", c.Param("id")).Error != nil {
		respondErr(c, http.StatusNotFound, "not_found", "item not found")
		return
	}
	if !requireCourse(c, it.CourseID) {
		return
	}
	var r struct {
		Direction string `json:"direction"`
	}
	if c.ShouldBindJSON(&r) != nil || (r.Direction != "up" && r.Direction != "down") {
		respondErr(c, http.StatusBadRequest, "invalid_body", "direction must be up or down")
		return
	}
	var peers []models.PulseItem
	h.DB.Where("chapter_id = ? AND is_active", it.ChapterID).Order("order_index, created_at").Find(&peers)
	ids := make([]uuid.UUID, len(peers))
	for i, p := range peers {
		ids[i] = p.ID
	}
	if reordered, moved := moveInList(ids, it.ID, r.Direction); moved {
		for i, id := range reordered {
			h.DB.Model(&models.PulseItem{}).Where("id = ?", id).Update("order_index", i+1)
		}
	}
	c.JSON(http.StatusOK, gin.H{"moved": true})
}

// moveInList swaps id with its neighbour; moved is false at either end or when id is missing.
func moveInList(ids []uuid.UUID, id uuid.UUID, direction string) ([]uuid.UUID, bool) {
	idx := -1
	for i, x := range ids {
		if x == id {
			idx = i
		}
	}
	j := idx - 1
	if direction == "down" {
		j = idx + 1
	}
	if idx < 0 || j < 0 || j >= len(ids) {
		return ids, false
	}
	out := append([]uuid.UUID(nil), ids...)
	out[idx], out[j] = out[j], out[idx]
	return out, true
}

// ── Course Structure lookups shared by the CSV imports ──────────────────────

// structure is a course's subjects, chapters and topics keyed by lower-case name, so CSV rows can be matched.
type structure struct {
	subjects map[string]models.Subject
	chapters map[string]models.Chapter // subjectID|name
	topics   map[string]models.Topic   // chapterID|name
}

func loadStructure(db *gorm.DB, course uuid.UUID) structure {
	st := structure{subjects: map[string]models.Subject{}, chapters: map[string]models.Chapter{}, topics: map[string]models.Topic{}}
	var subs []models.Subject
	db.Where("course_id = ?", course).Find(&subs)
	subIDs := make([]uuid.UUID, 0, len(subs))
	for _, s := range subs {
		st.subjects[norm(s.Name)] = s
		subIDs = append(subIDs, s.ID)
	}
	if len(subIDs) == 0 {
		return st
	}
	var chs []models.Chapter
	db.Where("subject_id IN ?", subIDs).Find(&chs)
	chIDs := make([]uuid.UUID, 0, len(chs))
	for _, ch := range chs {
		st.chapters[ch.SubjectID.String()+"|"+norm(ch.Name)] = ch
		chIDs = append(chIDs, ch.ID)
	}
	if len(chIDs) == 0 {
		return st
	}
	var tps []models.Topic
	db.Where("chapter_id IN ?", chIDs).Find(&tps)
	for _, t := range tps {
		st.topics[t.ChapterID.String()+"|"+norm(t.Name)] = t
	}
	return st
}

func norm(s string) string { return strings.ToLower(strings.Join(strings.Fields(s), " ")) }

// find resolves names to rows. topic may be empty (then t is nil). The message names what was not found.
func (st structure) find(subject, chapter, topic string) (s models.Subject, ch models.Chapter, t *models.Topic, msg string) {
	s, ok := st.subjects[norm(subject)]
	if !ok {
		return s, ch, nil, "subject '" + strings.TrimSpace(subject) + "' is not in Course Structure"
	}
	ch, ok = st.chapters[s.ID.String()+"|"+norm(chapter)]
	if !ok {
		return s, ch, nil, "chapter '" + strings.TrimSpace(chapter) + "' is not under " + s.Name + " in Course Structure"
	}
	if strings.TrimSpace(topic) == "" {
		return s, ch, nil, ""
	}
	tp, ok := st.topics[ch.ID.String()+"|"+norm(topic)]
	if !ok {
		return s, ch, nil, "topic '" + strings.TrimSpace(topic) + "' is not under " + ch.Name + " in Course Structure"
	}
	return s, ch, &tp, ""
}

func rowProblem(i int, msg string) string { return "Row " + strconv.Itoa(i+1) + ": " + msg }

// ── Pulse CSV import ─────────────────────────────────────────────────────────

type pulseImportRow struct {
	Subject     string  `json:"subject"`
	Chapter     string  `json:"chapter"`
	Topic       string  `json:"topic"`
	Subtopic    string  `json:"subtopic"`
	Explanation string  `json:"explanation"`
	MediaID     *string `json:"media_id"`
	// Image is a file name in the uploaded ZIP (CR6), the explanation's picture.
	Image string `json:"image"`
}

// TeacherPulseImport loads Pulse items from the CSV (Course, Subject, Chapter, Topic, Subtopic name, Explanation,
// Image). The subject, chapter and topic must already be in Course Structure. An item with the same chapter, topic and
// subtopic name is updated, so a corrected file can be uploaded again. CR6: images come from a ZIP like QBank's; rows
// outside the chosen scope, or with a problem, are skipped and listed while the good rows are saved.
func (h *StudyHandler) TeacherPulseImport(c *gin.Context) {
	user := middleware.GetUser(c)
	var r struct {
		CourseID string           `json:"course_id"`
		Rows     []pulseImportRow `json:"rows"`
		bulkOptions
	}
	if c.ShouldBindJSON(&r) != nil {
		respondErr(c, http.StatusBadRequest, "invalid_body", "bad body")
		return
	}
	course, err := uuid.Parse(r.CourseID)
	if err != nil || len(r.Rows) == 0 || len(r.Rows) > 5000 {
		respondErr(c, http.StatusBadRequest, "invalid_body", "choose a course and send between 1 and 5000 rows")
		return
	}
	if !requireCourse(c, course) {
		return
	}
	st := loadStructure(h.DB, course)
	imgs, bad := newBundleImages(c, h.DB, user, r.BundleKey, "pulse_image")
	if bad != "" {
		respondErr(c, http.StatusUnprocessableEntity, "bad_zip", bad)
		return
	}
	type ready struct {
		item  models.PulseItem
		media *uuid.UUID
	}
	var out []ready
	problems := []string{}
	for i, row := range r.Rows {
		s, ch, t, msg := st.find(row.Subject, row.Chapter, row.Topic)
		switch {
		case msg != "":
			problems = append(problems, rowProblem(i, msg))
			continue
		case !r.inScope(s.ID, ch.ID):
			problems = append(problems, rowProblem(i, s.Name+" › "+ch.Name+" is "+services.OutOfScopeMsg))
			continue
		case strings.TrimSpace(row.Image) != "" && !imgs.has(row.Image):
			problems = append(problems, rowProblem(i, "image "+row.Image+" is not in the ZIP"))
			continue
		case strings.TrimSpace(row.Subtopic) == "":
			problems = append(problems, rowProblem(i, "Subtopic name is missing"))
			continue
		case utf8.RuneCountInString(strings.TrimSpace(row.Explanation)) > PulseMaxBody:
			problems = append(problems, rowProblem(i, "Explanation is longer than 6000 characters"))
			continue
		}
		it := models.PulseItem{CourseID: course, SubjectID: s.ID, ChapterID: ch.ID, Title: strings.TrimSpace(row.Subtopic), Body: strings.TrimSpace(row.Explanation), AuthorID: &user.ID, IsActive: true}
		if t != nil {
			it.TopicID = &t.ID
		}
		mid, _, ok := optUUID(row.MediaID)
		if !ok {
			problems = append(problems, rowProblem(i, "Explanation image could not be read"))
			continue
		}
		if mid != nil {
			if err := media.CheckOwned(c.Request.Context(), h.DB, user, *mid, "pulse_image"); err != nil {
				problems = append(problems, rowProblem(i, "Explanation image is not ready"))
				continue
			}
		}
		if name := strings.TrimSpace(row.Image); name != "" && mid == nil {
			id, why := imgs.id(name)
			if why != "" {
				problems = append(problems, rowProblem(i, why))
				continue
			}
			mid = id
		}
		out = append(out, ready{it, mid})
	}
	if len(out) == 0 {
		respondErr(c, http.StatusUnprocessableEntity, "invalid_rows", "no row could be imported; fix these rows and upload again", problems)
		return
	}
	created, updated := 0, 0
	err = h.DB.Transaction(func(tx *gorm.DB) error {
		for _, rd := range out {
			var ex models.PulseItem
			q := tx.Where("chapter_id = ? AND lower(title) = ? AND is_active", rd.item.ChapterID, strings.ToLower(rd.item.Title))
			if rd.item.TopicID != nil {
				q = q.Where("topic_id = ?", *rd.item.TopicID)
			} else {
				q = q.Where("topic_id IS NULL")
			}
			if q.First(&ex).Error == nil {
				upd := map[string]interface{}{"body": rd.item.Body, "updated_at": time.Now()}
				if rd.media != nil {
					upd["media_id"] = *rd.media
				}
				if err := tx.Model(&ex).Updates(upd).Error; err != nil {
					return err
				}
				updated++
				continue
			}
			it := rd.item
			it.MediaID = rd.media
			var next int
			tx.Model(&models.PulseItem{}).Where("chapter_id = ?", it.ChapterID).Select("COALESCE(max(order_index), 0) + 1").Scan(&next)
			it.OrderIndex = next
			if err := tx.Create(&it).Error; err != nil {
				return err
			}
			created++
		}
		return nil
	})
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "internal", "the import failed and nothing was saved")
		return
	}
	c.JSON(http.StatusOK, gin.H{"rows": len(out), "created": created, "updated": updated, "skipped": problems})
}

// ── Schema ───────────────────────────────────────────────────────────────────

type schemaTopicOut struct {
	ID       uuid.UUID      `json:"id"`
	Name     string         `json:"name"`
	Expected *int           `json:"expected"`
	Total    int            `json:"total"`
	ByYear   map[string]int `json:"by_year"`
	Status   string         `json:"status"`
}
type schemaChapterOut struct {
	ID       uuid.UUID        `json:"id"`
	Name     string           `json:"name"`
	Expected *int             `json:"expected"`
	Topics   []schemaTopicOut `json:"topics"`
}
type schemaSubjectOut struct {
	ID       uuid.UUID          `json:"id"`
	Name     string             `json:"name"`
	Expected *int               `json:"expected"`
	Chapters []schemaChapterOut `json:"chapters"`
}

func yearLabel(year int, re bool) string {
	if re {
		return strconv.Itoa(year) + " Re"
	}
	return strconv.Itoa(year)
}

// SchemaOverview is the syllabus tree of a course in Course Structure order, with my status on each topic, the
// questions asked per year, and the expected exam questions at each level. Chapters without topics and subjects
// without chapters are left out; every list is an array, never null.
func (h *StudyHandler) SchemaOverview(c *gin.Context) {
	user := middleware.GetUser(c)
	ctx := c.Request.Context()
	out := []schemaSubjectOut{}
	course := c.Query("course_id")
	if course == "" && user.SelectedCourseID != nil {
		course = user.SelectedCourseID.String()
	}
	if _, err := uuid.Parse(course); err != nil {
		c.JSON(http.StatusOK, gin.H{"subjects": out, "years": []string{}})
		return
	}
	var subs []models.Subject
	h.DB.WithContext(ctx).Where("course_id = ?", course).Order("order_index, name").Find(&subs)
	subIDs := make([]uuid.UUID, len(subs))
	for i, s := range subs {
		subIDs[i] = s.ID
	}
	var chs []models.Chapter
	if len(subIDs) > 0 {
		h.DB.WithContext(ctx).Where("subject_id IN ?", subIDs).Order("order_index, name").Find(&chs)
	}
	chIDs := make([]uuid.UUID, len(chs))
	for i, ch := range chs {
		chIDs[i] = ch.ID
	}
	var topics []models.Topic
	if len(chIDs) > 0 {
		h.DB.WithContext(ctx).Where("chapter_id IN ?", chIDs).Order("order_index, name").Find(&topics)
	}
	ids := make([]uuid.UUID, len(topics))
	for i, t := range topics {
		ids[i] = t.ID
	}
	var yrs []models.SchemaYear
	var sts []models.SchemaStatus
	if len(ids) > 0 {
		h.DB.WithContext(ctx).Where("topic_id IN ?", ids).Find(&yrs)
		h.DB.WithContext(ctx).Where("user_id = ? AND topic_id IN ?", user.ID, ids).Find(&sts)
	}
	status := map[uuid.UUID]string{}
	for _, s := range sts {
		status[s.TopicID] = s.Status
	}
	byYear := map[uuid.UUID]map[string]int{}
	totals := map[uuid.UUID]int{}
	yearSet := map[string][2]int{}
	for _, y := range yrs {
		l := yearLabel(y.Year, y.ReExam)
		if byYear[y.TopicID] == nil {
			byYear[y.TopicID] = map[string]int{}
		}
		byYear[y.TopicID][l] += y.Questions
		totals[y.TopicID] += y.Questions
		re := 0
		if y.ReExam {
			re = 1
		}
		yearSet[l] = [2]int{y.Year, re}
	}
	topicsByChapter := map[uuid.UUID][]schemaTopicOut{}
	for _, t := range topics {
		st := status[t.ID]
		if st == "" {
			st = models.SchemaYetToRead
		}
		by := byYear[t.ID]
		if by == nil {
			by = map[string]int{}
		}
		topicsByChapter[t.ChapterID] = append(topicsByChapter[t.ChapterID], schemaTopicOut{ID: t.ID, Name: t.Name, Expected: t.ExpectedQuestions, Total: totals[t.ID], ByYear: by, Status: st})
	}
	chaptersBySubject := map[uuid.UUID][]schemaChapterOut{}
	for _, ch := range chs {
		if len(topicsByChapter[ch.ID]) == 0 {
			continue
		}
		chaptersBySubject[ch.SubjectID] = append(chaptersBySubject[ch.SubjectID], schemaChapterOut{ID: ch.ID, Name: ch.Name, Expected: ch.ExpectedQuestions, Topics: topicsByChapter[ch.ID]})
	}
	for _, s := range subs {
		if len(chaptersBySubject[s.ID]) == 0 {
			continue
		}
		out = append(out, schemaSubjectOut{ID: s.ID, Name: s.Name, Expected: s.ExpectedQuestions, Chapters: chaptersBySubject[s.ID]})
	}
	labels := make([]string, 0, len(yearSet))
	for l := range yearSet {
		labels = append(labels, l)
	}
	sort.Slice(labels, func(i, j int) bool {
		a, b := yearSet[labels[i]], yearSet[labels[j]]
		if a[0] != b[0] {
			return a[0] > b[0]
		}
		return a[1] < b[1]
	})
	c.JSON(http.StatusOK, gin.H{"subjects": out, "years": labels})
}

type schemaRow struct {
	Year      string `json:"year"`
	Subtopic  string `json:"subtopic"`
	Questions int    `json:"questions"`
}

// topicPath is a topic with its chapter and subject.
type topicPath struct {
	models.Topic
	SubjectID   uuid.UUID
	SubjectName string
	ChapterName string
	CourseID    uuid.UUID
}

func (h *StudyHandler) topicPath(id string) (topicPath, bool) {
	var tp topicPath
	err := h.DB.Raw(`SELECT t.*, s.id AS subject_id, s.name AS subject_name, ch.name AS chapter_name, s.course_id
		FROM topics t JOIN chapters ch ON ch.id = t.chapter_id JOIN subjects s ON s.id = ch.subject_id WHERE t.id = ?`, id).Scan(&tp).Error
	return tp, err == nil && tp.ID != uuid.Nil
}

// SchemaTopicDetail is one topic: the path, the total and the Year | Subtopic | Qs rows, newest year first.
func (h *StudyHandler) SchemaTopicDetail(c *gin.Context) {
	t, ok := h.topicPath(c.Param("id"))
	if !ok {
		respondErr(c, http.StatusNotFound, "not_found", "topic not found")
		return
	}
	var ys []models.SchemaYear
	h.DB.Where("topic_id = ?", t.ID).Order("year DESC, re_exam ASC, id ASC").Find(&ys)
	rows := make([]schemaRow, len(ys))
	total := 0
	for i, y := range ys {
		rows[i] = schemaRow{Year: yearLabel(y.Year, y.ReExam), Subtopic: y.Subtopic, Questions: y.Questions}
		total += y.Questions
	}
	c.JSON(http.StatusOK, gin.H{"id": t.ID, "name": t.Name, "subject": t.SubjectName, "chapter": t.ChapterName, "expected": t.ExpectedQuestions, "total": total, "rows": rows})
}

// SetSchemaStatus saves my status on a topic. Moving to Confident stamps the day; moving away clears it.
func (h *StudyHandler) SetSchemaStatus(c *gin.Context) {
	user := middleware.GetUser(c)
	topic, err := uuid.Parse(c.Param("id"))
	var r struct {
		Status string `json:"status"`
	}
	if err != nil || c.ShouldBindJSON(&r) != nil || (r.Status != models.SchemaYetToRead && r.Status != models.SchemaYetToRevise && r.Status != models.SchemaConfident) {
		respondErr(c, http.StatusBadRequest, "invalid_status", "status must be yet_to_read, yet_to_revise or confident")
		return
	}
	var n int64
	h.DB.Model(&models.Topic{}).Where("id = ?", topic).Count(&n)
	if n == 0 {
		respondErr(c, http.StatusNotFound, "not_found", "topic not found")
		return
	}
	now := time.Now()
	row := models.SchemaStatus{UserID: user.ID, TopicID: topic, Status: r.Status, UpdatedAt: now}
	var prev models.SchemaStatus
	hadConfident := h.DB.Where("user_id = ? AND topic_id = ?", user.ID, topic).First(&prev).Error == nil && prev.Status == models.SchemaConfident && prev.ConfidentAt != nil
	switch {
	case r.Status == models.SchemaConfident && hadConfident:
		row.ConfidentAt = prev.ConfidentAt
	case r.Status == models.SchemaConfident:
		row.ConfidentAt = &now
	}
	h.DB.Save(&row)
	c.JSON(http.StatusOK, gin.H{"status": r.Status})
}

type schemaDone struct {
	ID      uuid.UUID `json:"id"`
	Name    string    `json:"name"`
	Subject string    `json:"subject"`
	Chapter string    `json:"chapter"`
	At      time.Time `json:"at"`
}

// MySchemaCompletions feeds the Schema graph: topics that are Confident now, with the day they became so.
func (h *StudyHandler) MySchemaCompletions(c *gin.Context) {
	user := middleware.GetUser(c)
	rows := []schemaDone{}
	h.DB.WithContext(c.Request.Context()).Raw(`SELECT t.id, t.name, s.name AS subject, ch.name AS chapter, st.confident_at AS at
		FROM schema_statuses st JOIN topics t ON t.id = st.topic_id JOIN chapters ch ON ch.id = t.chapter_id JOIN subjects s ON s.id = ch.subject_id
		WHERE st.user_id = ? AND st.status = 'confident' AND st.confident_at IS NOT NULL ORDER BY st.confident_at`, user.ID).Scan(&rows)
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

type schemaImportRow struct {
	Subject   string `json:"subject"`
	Chapter   string `json:"chapter"`
	Topic     string `json:"topic"`
	Year      string `json:"year"`
	Subtopic  string `json:"subtopic"`
	Questions int    `json:"questions"`
}

// parseYear reads "2022" or "2022 Re".
func parseYear(s string) (int, bool, bool) {
	f := strings.Fields(s)
	if len(f) == 0 || len(f) > 2 {
		return 0, false, false
	}
	y, err := strconv.Atoi(f[0])
	if err != nil || y < 1990 || y > 2100 {
		return 0, false, false
	}
	if len(f) == 2 {
		return y, strings.EqualFold(f[1], "re"), strings.EqualFold(f[1], "re")
	}
	return y, false, true
}

// AdminSchemaImport loads the schema table: one row per topic, year and subtopic (the app turns the PM's repeating
// Year | Subtopic | Number of questions groups into one row each). Subject, chapter and topic must already be in
// Course Structure. The year rows of every topic named in the upload are replaced, so a corrected table can be uploaded
// again. Nothing is saved when a row is wrong.
func (h *StudyHandler) AdminSchemaImport(c *gin.Context) {
	var r struct {
		CourseID string            `json:"course_id"`
		Rows     []schemaImportRow `json:"rows"`
	}
	if c.ShouldBindJSON(&r) != nil {
		respondErr(c, http.StatusBadRequest, "invalid_body", "bad body")
		return
	}
	course, err := uuid.Parse(r.CourseID)
	if err != nil || len(r.Rows) == 0 || len(r.Rows) > 20000 {
		respondErr(c, http.StatusBadRequest, "invalid_body", "choose a course and send between 1 and 20000 rows")
		return
	}
	if !requireCourse(c, course) {
		return
	}
	st := loadStructure(h.DB, course)
	type ready struct {
		topic uuid.UUID
		year  models.SchemaYear
	}
	var out []ready
	problems := []string{}
	for i, row := range r.Rows {
		_, _, t, msg := st.find(row.Subject, row.Chapter, row.Topic)
		if msg == "" && t == nil {
			msg = "Topic is missing"
		}
		y, re, ok := parseYear(row.Year)
		switch {
		case msg != "":
			problems = append(problems, rowProblem(i, msg))
		case !ok:
			problems = append(problems, rowProblem(i, "Year must look like 2022 or 2022 Re"))
		case row.Questions < 0:
			problems = append(problems, rowProblem(i, "Number of questions must be 0 or more"))
		default:
			out = append(out, ready{t.ID, models.SchemaYear{TopicID: t.ID, Year: y, ReExam: re, Subtopic: strings.TrimSpace(row.Subtopic), Questions: row.Questions}})
		}
		if len(problems) >= 50 {
			break
		}
	}
	if len(problems) > 0 {
		respondErr(c, http.StatusUnprocessableEntity, "invalid_rows", "fix these rows and upload again", problems)
		return
	}
	touched := map[uuid.UUID]bool{}
	err = h.DB.Transaction(func(tx *gorm.DB) error {
		for _, rd := range out {
			if !touched[rd.topic] {
				if err := tx.Where("topic_id = ?", rd.topic).Delete(&models.SchemaYear{}).Error; err != nil {
					return err
				}
				touched[rd.topic] = true
			}
			y := rd.year
			if err := tx.Create(&y).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "internal", "the import failed and nothing was saved")
		return
	}
	c.JSON(http.StatusOK, gin.H{"rows": len(out), "topics": len(touched), "new_topics": 0})
}

type cardDone struct {
	ID      uuid.UUID `json:"id"`
	Name    string    `json:"name"`
	Subject string    `json:"subject"`
	Chapter string    `json:"chapter"`
	At      time.Time `json:"at"`
}

// MyFlashcardActivity feeds the Flashcards graph: each card with the last day I reviewed it.
func (h *StudyHandler) MyFlashcardActivity(c *gin.Context) {
	user := middleware.GetUser(c)
	rows := []cardDone{}
	h.DB.WithContext(c.Request.Context()).Raw(`SELECT f.id, d.title AS name, COALESCE(s.name, '') AS subject, COALESCE(ch.name, '') AS chapter, st.updated_at AS at
		FROM flashcard_states st JOIN flashcards f ON f.id = st.card_id JOIN flashcard_decks d ON d.id = f.deck_id
		LEFT JOIN subjects s ON s.id = d.subject_id LEFT JOIN chapters ch ON ch.id = d.chapter_id
		WHERE st.user_id = ? AND st.reps > 0 ORDER BY st.updated_at`, user.ID).Scan(&rows)
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

// ── Schema management (teachers and admins) ─────────────────────────────────
// Schema topics are Course Structure topics, so adding or renaming one here changes Course Structure too.

type schemaListRow struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"`
	SubjectID uuid.UUID `json:"subject_id"`
	Subject   string    `json:"subject"`
	ChapterID uuid.UUID `json:"chapter_id"`
	Chapter   string    `json:"chapter"`
	Expected  *int      `json:"expected"`
	Total     int       `json:"total"`
	Rows      int       `json:"rows"`
}

// ManageSchemaList lists every topic of a course with its totals, in Course Structure order, for editing.
func (h *StudyHandler) ManageSchemaList(c *gin.Context) {
	rows := []schemaListRow{}
	course := scopedCourseParam(c, c.Query("course_id"))
	if course == "" {
		c.JSON(http.StatusOK, gin.H{"topics": rows})
		return
	}
	h.DB.WithContext(c.Request.Context()).Raw(`SELECT t.id, t.name, s.id AS subject_id, s.name AS subject, t.chapter_id, ch.name AS chapter,
		t.expected_questions AS expected, COALESCE(sum(y.questions), 0)::int AS total, count(y.id)::int AS rows
		FROM topics t JOIN chapters ch ON ch.id = t.chapter_id JOIN subjects s ON s.id = ch.subject_id
		LEFT JOIN schema_years y ON y.topic_id = t.id WHERE s.course_id = ?
		GROUP BY t.id, s.id, s.name, s.order_index, ch.name, ch.order_index
		ORDER BY s.order_index, s.name, ch.order_index, ch.name, t.order_index, t.name`, course).Scan(&rows)
	c.JSON(http.StatusOK, gin.H{"topics": rows})
}

type schemaTopicReq struct {
	CourseID  string  `json:"course_id"`
	SubjectID string  `json:"subject_id"`
	ChapterID string  `json:"chapter_id"`
	Name      *string `json:"name"`
}

func (h *StudyHandler) ManageSchemaCreate(c *gin.Context) {
	var r schemaTopicReq
	if c.ShouldBindJSON(&r) != nil || r.Name == nil || strings.TrimSpace(*r.Name) == "" {
		respondErr(c, http.StatusBadRequest, "invalid_body", "a topic name is needed")
		return
	}
	chapter, err := uuid.Parse(r.ChapterID)
	if err != nil {
		respondErr(c, http.StatusBadRequest, "invalid_body", "choose the subject and chapter")
		return
	}
	var ch models.Chapter
	if h.DB.Where("id = ?", chapter).First(&ch).Error != nil {
		respondErr(c, http.StatusBadRequest, "invalid_chapter", "chapter not found")
		return
	}
	var sub models.Subject
	h.DB.First(&sub, "id = ?", ch.SubjectID)
	if !requireCourse(c, sub.CourseID) {
		return
	}
	t, err := createTopic(h.DB, ch.ID, *r.Name)
	if err != nil {
		respondService(c, err)
		return
	}
	c.JSON(http.StatusCreated, t)
}

// ManageSchemaUpdate renames a topic, and may move it to another chapter of the same subject.
func (h *StudyHandler) ManageSchemaUpdate(c *gin.Context) {
	tp, ok := h.topicPath(c.Param("id"))
	if !ok {
		respondErr(c, http.StatusNotFound, "not_found", "topic not found")
		return
	}
	if !requireCourse(c, tp.CourseID) {
		return
	}
	var r schemaTopicReq
	if c.ShouldBindJSON(&r) != nil {
		respondErr(c, http.StatusBadRequest, "invalid_body", "bad body")
		return
	}
	upd := map[string]interface{}{}
	if r.Name != nil {
		n := strings.TrimSpace(*r.Name)
		if n == "" {
			respondErr(c, http.StatusBadRequest, "invalid_body", "a topic name is needed")
			return
		}
		upd["name"] = n
	}
	if r.ChapterID != "" && r.ChapterID != tp.ChapterID.String() {
		var ch models.Chapter
		if h.DB.Where("id = ? AND subject_id = ?", r.ChapterID, tp.SubjectID).First(&ch).Error != nil {
			respondErr(c, http.StatusBadRequest, "invalid_chapter", "that chapter is not in this topic's subject")
			return
		}
		upd["chapter_id"] = ch.ID
	}
	if len(upd) > 0 {
		h.DB.Model(&models.Topic{}).Where("id = ?", tp.ID).Updates(upd)
	}
	var t models.Topic
	h.DB.First(&t, "id = ?", tp.ID)
	c.JSON(http.StatusOK, t)
}

// ManageSchemaDelete removes a topic and everything under it (see deleteTopicTx).
func (h *StudyHandler) ManageSchemaDelete(c *gin.Context) {
	tp, ok := h.topicPath(c.Param("id"))
	if !ok {
		respondErr(c, http.StatusNotFound, "not_found", "topic not found")
		return
	}
	if !requireCourse(c, tp.CourseID) {
		return
	}
	if err := h.DB.Transaction(func(tx *gorm.DB) error { return deleteTopicTx(tx, tp.ID) }); err != nil {
		respondErr(c, http.StatusInternalServerError, "internal", "could not delete")
		return
	}
	c.JSON(http.StatusOK, gin.H{"deleted": true})
}

// ManageSchemaYears replaces a topic's Year | Subtopic | Qs rows. Every row is kept, including several subtopics
// in the same year.
func (h *StudyHandler) ManageSchemaYears(c *gin.Context) {
	tp, ok := h.topicPath(c.Param("id"))
	if !ok {
		respondErr(c, http.StatusNotFound, "not_found", "topic not found")
		return
	}
	if !requireCourse(c, tp.CourseID) {
		return
	}
	var r struct {
		Rows []struct {
			Year      string `json:"year"`
			Subtopic  string `json:"subtopic"`
			Questions int    `json:"questions"`
		} `json:"rows"`
	}
	if c.ShouldBindJSON(&r) != nil || len(r.Rows) > 500 {
		respondErr(c, http.StatusBadRequest, "invalid_body", "send up to 500 rows")
		return
	}
	var out []models.SchemaYear
	for i, row := range r.Rows {
		y, re, ok := parseYear(row.Year)
		if !ok || row.Questions < 0 {
			respondErr(c, http.StatusUnprocessableEntity, "invalid_rows", "row "+strconv.Itoa(i+1)+": the year must look like 2022 or 2022 Re, and questions must be 0 or more")
			return
		}
		out = append(out, models.SchemaYear{TopicID: tp.ID, Year: y, ReExam: re, Subtopic: strings.TrimSpace(row.Subtopic), Questions: row.Questions})
	}
	err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("topic_id = ?", tp.ID).Delete(&models.SchemaYear{}).Error; err != nil {
			return err
		}
		if len(out) > 0 {
			return tx.Create(&out).Error
		}
		return nil
	})
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "internal", "could not save")
		return
	}
	c.JSON(http.StatusOK, gin.H{"rows": len(out)})
}
