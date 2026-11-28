package handlers

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"codon-backend/internal/httpx"
	"codon-backend/internal/items"
	"codon-backend/internal/middleware"
	"codon-backend/internal/models"
	"codon-backend/internal/services"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// Course Structure (CR-004 sections 14, 15, 20, 21): one tree of subjects, chapters and topics per course. Its order
// is the order every student screen follows. Deleting a node removes everything under it once the admin confirms;
// tests that students have already attempted are archived (kept with their attempts) instead of deleted.

// createTopic adds a topic at the end of its chapter. A topic name is unique inside its chapter.
func createTopic(db *gorm.DB, chapter uuid.UUID, name string) (models.Topic, error) {
	n := strings.Join(strings.Fields(name), " ")
	if n == "" || len(n) > 120 {
		return models.Topic{}, services.Invalid("invalid_name", "a topic name of up to 120 characters is needed")
	}
	var dup int64
	db.Model(&models.Topic{}).Where("chapter_id = ? AND lower(name) = ?", chapter, strings.ToLower(n)).Count(&dup)
	if dup > 0 {
		return models.Topic{}, services.Conflict("topic_exists", "this chapter already has a topic with that name")
	}
	var next int
	db.Model(&models.Topic{}).Where("chapter_id = ?", chapter).Select("COALESCE(max(order_index), 0) + 1").Scan(&next)
	t := models.Topic{ChapterID: chapter, Name: n, OrderIndex: next}
	return t, db.Create(&t).Error
}

// usage counts what sits under a subject, chapter or topic, for the delete confirmation.
type usage struct {
	Chapters   int64 `json:"chapters"`
	Topics     int64 `json:"topics"`
	Videos     int64 `json:"videos"`
	Tests      int64 `json:"tests"`
	Questions  int64 `json:"questions"`
	Flashcards int64 `json:"flashcard_decks"`
	Pulse      int64 `json:"pulse_items"`
	SchemaRows int64 `json:"schema_rows"`
	Attempted  int64 `json:"attempted_tests"`
}

func (u usage) empty() bool {
	return u.Chapters+u.Topics+u.Videos+u.Tests+u.Questions+u.Flashcards+u.Pulse+u.SchemaRows == 0
}

func countUsage(db *gorm.DB, kind string, id uuid.UUID) usage {
	var u usage
	col := kind + "_id"
	count := func(dst *int64, q string, args ...interface{}) { db.Raw(q, args...).Scan(dst) }
	switch kind {
	case "subject":
		count(&u.Chapters, "SELECT count(*) FROM chapters WHERE subject_id = ?", id)
		count(&u.Topics, "SELECT count(*) FROM topics t JOIN chapters ch ON ch.id = t.chapter_id WHERE ch.subject_id = ?", id)
		count(&u.Videos, "SELECT count(*) FROM content_items ci JOIN chapters ch ON ch.id = ci.chapter_id WHERE ch.subject_id = ?", id)
		count(&u.Pulse, "SELECT count(*) FROM pulse_items WHERE subject_id = ?", id)
		count(&u.SchemaRows, "SELECT count(*) FROM schema_years y JOIN topics t ON t.id = y.topic_id JOIN chapters ch ON ch.id = t.chapter_id WHERE ch.subject_id = ?", id)
	case "chapter":
		count(&u.Topics, "SELECT count(*) FROM topics WHERE chapter_id = ?", id)
		count(&u.Videos, "SELECT count(*) FROM content_items WHERE chapter_id = ?", id)
		count(&u.Pulse, "SELECT count(*) FROM pulse_items WHERE chapter_id = ?", id)
		count(&u.SchemaRows, "SELECT count(*) FROM schema_years y JOIN topics t ON t.id = y.topic_id WHERE t.chapter_id = ?", id)
	case "topic":
		count(&u.Pulse, "SELECT count(*) FROM pulse_items WHERE topic_id = ?", id)
		count(&u.SchemaRows, "SELECT count(*) FROM schema_years WHERE topic_id = ?", id)
		count(&u.Flashcards, "SELECT count(*) FROM flashcard_decks WHERE topic_id = ?", id)
		count(&u.Questions, "SELECT count(*) FROM questions WHERE topic_id = ?", id)
		return u
	}
	count(&u.Tests, "SELECT count(*) FROM tests WHERE "+col+" = ? AND origin = 'authored' AND archived_at IS NULL", id)
	count(&u.Attempted, "SELECT count(*) FROM tests t WHERE t."+col+" = ? AND t.archived_at IS NULL AND EXISTS (SELECT 1 FROM student_attempts a WHERE a.test_id = t.id)", id)
	count(&u.Questions, "SELECT count(*) FROM questions WHERE "+col+" = ?", id)
	count(&u.Flashcards, "SELECT count(*) FROM flashcard_decks WHERE "+col+" = ?", id)
	return u
}

func deletePulseTx(tx *gorm.DB, where string, id uuid.UUID) error {
	var ids []uuid.UUID
	tx.Model(&models.PulseItem{}).Where(where+" = ?", id).Pluck("id", &ids)
	for _, pid := range ids {
		if err := items.Cleanup(tx, items.Pulse, pid); err != nil {
			return err
		}
	}
	if len(ids) > 0 {
		if err := tx.Where("item_id IN ?", ids).Delete(&models.PulseRead{}).Error; err != nil {
			return err
		}
	}
	return tx.Where(where+" = ?", id).Delete(&models.PulseItem{}).Error
}

func deleteDecksTx(tx *gorm.DB, where string, id uuid.UUID) error {
	var ids []uuid.UUID
	tx.Model(&models.FlashcardDeck{}).Where(where+" = ?", id).Pluck("id", &ids)
	for _, did := range ids {
		if err := items.Cleanup(tx, items.FlashcardDeck, did); err != nil {
			return err
		}
	}
	return tx.Where(where+" = ?", id).Delete(&models.FlashcardDeck{}).Error // cards and their states cascade
}

// deleteTopicTx removes a topic, its Schema rows and statuses, its Pulse items and decks. Questions tagged with it keep
// living in their tests, untagged.
func deleteTopicTx(tx *gorm.DB, id uuid.UUID) error {
	steps := []func() error{
		func() error { return tx.Where("topic_id = ?", id).Delete(&models.SchemaYear{}).Error },
		func() error { return tx.Where("topic_id = ?", id).Delete(&models.SchemaStatus{}).Error },
		func() error { return deletePulseTx(tx, "topic_id", id) },
		func() error { return deleteDecksTx(tx, "topic_id", id) },
		func() error {
			return tx.Model(&models.Question{}).Where("topic_id = ?", id).Update("topic_id", nil).Error
		},
		func() error { return tx.Delete(&models.Topic{}, "id = ?", id).Error },
	}
	for _, s := range steps {
		if err := s(); err != nil {
			return err
		}
	}
	return nil
}

// retireTestsTx deletes the tests under a subject or chapter. A test students have attempted is archived instead and
// detached from the structure, so attempts, scores and leaderboards stay intact.
func retireTestsTx(tx *gorm.DB, col string, id uuid.UUID) error {
	var tests []models.Test
	tx.Where(col+" = ?", id).Find(&tests)
	now := time.Now()
	for _, t := range tests {
		var attempts int64
		tx.Model(&models.StudentAttempt{}).Where("test_id = ?", t.ID).Count(&attempts)
		if attempts > 0 {
			upd := map[string]interface{}{col: nil, "updated_at": now}
			if t.ArchivedAt == nil {
				upd["archived_at"] = now
			}
			if col == "subject_id" {
				upd["chapter_id"] = nil
			}
			if err := tx.Model(&models.Test{}).Where("id = ?", t.ID).Updates(upd).Error; err != nil {
				return err
			}
			continue
		}
		if err := items.Cleanup(tx, items.Test, t.ID); err != nil {
			return err
		}
		if err := tx.Delete(&models.Test{}, "id = ?", t.ID).Error; err != nil {
			return err
		}
	}
	return tx.Model(&models.Question{}).Where(col+" = ?", id).Update(col, nil).Error
}

func deleteChapterTx(tx *gorm.DB, id uuid.UUID) error {
	var topicIDs []uuid.UUID
	tx.Model(&models.Topic{}).Where("chapter_id = ?", id).Pluck("id", &topicIDs)
	for _, t := range topicIDs {
		if err := deleteTopicTx(tx, t); err != nil {
			return err
		}
	}
	if err := deletePulseTx(tx, "chapter_id", id); err != nil {
		return err
	}
	if err := deleteDecksTx(tx, "chapter_id", id); err != nil {
		return err
	}
	var contentIDs []uuid.UUID
	tx.Model(&models.ContentItem{}).Where("chapter_id = ?", id).Pluck("id", &contentIDs)
	for _, cid := range contentIDs {
		if err := items.Cleanup(tx, items.Content, cid); err != nil {
			return err
		}
	}
	if err := tx.Where("chapter_id = ?", id).Delete(&models.ContentItem{}).Error; err != nil {
		return err
	}
	if err := retireTestsTx(tx, "chapter_id", id); err != nil {
		return err
	}
	return tx.Delete(&models.Chapter{}, "id = ?", id).Error
}

func deleteSubjectTx(tx *gorm.DB, id uuid.UUID) error {
	var chapterIDs []uuid.UUID
	tx.Model(&models.Chapter{}).Where("subject_id = ?", id).Pluck("id", &chapterIDs)
	for _, ch := range chapterIDs {
		if err := deleteChapterTx(tx, ch); err != nil {
			return err
		}
	}
	if err := deletePulseTx(tx, "subject_id", id); err != nil {
		return err
	}
	if err := deleteDecksTx(tx, "subject_id", id); err != nil {
		return err
	}
	if err := retireTestsTx(tx, "subject_id", id); err != nil {
		return err
	}
	return tx.Delete(&models.Subject{}, "id = ?", id).Error
}

// StructureUsage godoc
//
//	@Summary	What sits under a subject, chapter or topic (Admin), for the delete confirmation
//	@Tags		Courses
//	@Security	BearerAuth
//	@Param		kind	path	string	true	"subject, chapter or topic"
//	@Param		id		path	string	true	"UUID"
//	@Router		/api/v1/admin/structure/{kind}/{id}/usage [get]
func (h *CurriculumHandler) StructureUsage(c *gin.Context) {
	kind := c.Param("kind")
	id, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	if kind != "subject" && kind != "chapter" && kind != "topic" {
		respondErr(c, http.StatusBadRequest, "bad_kind", "kind must be subject, chapter or topic")
		return
	}
	c.JSON(http.StatusOK, countUsage(h.DB.WithContext(c.Request.Context()), kind, id))
}

// deleteNode is the one delete path for subjects, chapters and topics. Without ?force=true a node that still holds
// something is refused with its counts, so the app can ask the admin to confirm.
func (h *CurriculumHandler) deleteNode(c *gin.Context, kind string) {
	id, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	db := h.DB.WithContext(c.Request.Context())
	var name string
	table := map[string]string{"subject": "subjects", "chapter": "chapters", "topic": "topics"}[kind]
	if db.Table(table).Where("id = ?", id).Select("name").Scan(&name).Error != nil || name == "" {
		respondErr(c, http.StatusNotFound, "not_found", kind+" not found")
		return
	}
	u := countUsage(db, kind, id)
	if !u.empty() && c.Query("force") != "true" {
		respondErr(c, http.StatusConflict, kind+"_in_use", "this "+kind+" still has content; confirm to delete everything under it", u)
		return
	}
	err := db.Transaction(func(tx *gorm.DB) error {
		var err error
		switch kind {
		case "subject":
			err = deleteSubjectTx(tx, id)
		case "chapter":
			err = deleteChapterTx(tx, id)
		default:
			err = deleteTopicTx(tx, id)
		}
		if err != nil {
			return err
		}
		return auditAdmin(tx, middleware.GetUser(c), kind+".delete", kind+":"+id.String(), map[string]interface{}{"name": name, "usage": u}, nil)
	})
	if err != nil {
		httpx.Fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": kind + " deleted", "removed": u})
}

// DeleteSubject godoc
//
//	@Summary		Delete a subject (Admin)
//	@Description	409 with counts when it still holds content, unless force=true, which deletes everything under it.
//	@Tags			Courses
//	@Security		BearerAuth
//	@Param			id		path	string	true	"Subject UUID"
//	@Param			force	query	bool	false	"Delete everything under it"
//	@Router			/api/v1/admin/subjects/{id} [delete]
func (h *CurriculumHandler) DeleteSubject(c *gin.Context) { h.deleteNode(c, "subject") }

// DeleteChapter godoc
//
//	@Summary	Delete a chapter (Admin); see DeleteSubject
//	@Tags		Courses
//	@Security	BearerAuth
//	@Router		/api/v1/admin/chapters/{id} [delete]
func (h *CurriculumHandler) DeleteChapter(c *gin.Context) { h.deleteNode(c, "chapter") }

// DeleteTopic godoc
//
//	@Summary	Delete a topic (Admin); see DeleteSubject
//	@Tags		Courses
//	@Security	BearerAuth
//	@Router		/api/v1/admin/topics/{id} [delete]
func (h *CurriculumHandler) DeleteTopic(c *gin.Context) { h.deleteNode(c, "topic") }

// MoveNode godoc
//
//	@Summary	Move a subject, chapter or topic up or down among its siblings (Admin)
//	@Tags		Courses
//	@Security	BearerAuth
//	@Router		/api/v1/admin/structure/move [post]
func (h *CurriculumHandler) MoveNode(c *gin.Context) {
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
	if err != nil || (r.Direction != "up" && r.Direction != "down") {
		respondErr(c, http.StatusBadRequest, "bad_request", "id and direction (up or down) are needed")
		return
	}
	table, parent := map[string]string{"subject": "subjects", "chapter": "chapters", "topic": "topics"}[r.Kind], map[string]string{"subject": "course_id", "chapter": "subject_id", "topic": "chapter_id"}[r.Kind]
	if table == "" {
		respondErr(c, http.StatusBadRequest, "bad_kind", "kind must be subject, chapter or topic")
		return
	}
	err = h.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		parentID := parentOf(tx, table, parent, id)
		if parentID == uuid.Nil {
			return services.NotFound("not_found", r.Kind+" not found")
		}
		var ids []uuid.UUID
		if err := tx.Table(table).Where(parent+" = ?", parentID).Order("order_index, name, created_at").Pluck("id", &ids).Error; err != nil {
			return err
		}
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

// parseExpected validates a bracket number (1 or 2 digits).
func parseExpected(v *int) error {
	if v != nil && (*v < 0 || *v > 99) {
		return services.Invalid("invalid_expected", "the number in brackets must have one or two digits (0 to 99)")
	}
	return nil
}

// SetExpected godoc
//
//	@Summary	Set or clear the number in brackets on a subject, chapter or topic (Schema)
//	@Tags		Courses
//	@Security	BearerAuth
//	@Router		/api/v1/teacher/structure/{kind}/{id}/expected [put]
func (h *CurriculumHandler) SetExpected(c *gin.Context) {
	kind := c.Param("kind")
	id, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	table := map[string]string{"subject": "subjects", "chapter": "chapters", "topic": "topics"}[kind]
	if table == "" {
		respondErr(c, http.StatusBadRequest, "bad_kind", "kind must be subject, chapter or topic")
		return
	}
	var r struct {
		Expected *int `json:"expected"`
	}
	if c.ShouldBindJSON(&r) != nil {
		respondErr(c, http.StatusBadRequest, "bad_request", "bad body")
		return
	}
	if err := parseExpected(r.Expected); err != nil {
		respondService(c, err)
		return
	}
	course, found := courseOfNode(h.DB, kind, id)
	if !found {
		respondErr(c, http.StatusNotFound, "not_found", kind+" not found")
		return
	}
	if !requireCourse(c, course) {
		return
	}
	var val interface{}
	if r.Expected != nil {
		val = *r.Expected
	}
	if err := h.DB.Table(table).Where("id = ?", id).Update("expected_questions", val).Error; err != nil {
		httpx.Fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"expected": r.Expected})
}

func courseOfNode(db *gorm.DB, kind string, id uuid.UUID) (uuid.UUID, bool) {
	var ids []uuid.UUID
	switch kind {
	case "subject":
		db.Table("subjects").Where("id = ?", id).Pluck("course_id", &ids)
	case "chapter":
		db.Table("chapters ch").Joins("JOIN subjects s ON s.id = ch.subject_id").Where("ch.id = ?", id).Pluck("s.course_id", &ids)
	case "topic":
		db.Table("topics t").Joins("JOIN chapters ch ON ch.id = t.chapter_id").Joins("JOIN subjects s ON s.id = ch.subject_id").Where("t.id = ?", id).Pluck("s.course_id", &ids)
	}
	if len(ids) == 0 {
		return uuid.Nil, false
	}
	return ids[0], true
}

// parentOf reads one uuid column of a row.
func parentOf(db *gorm.DB, table, col string, id uuid.UUID) uuid.UUID {
	var ids []uuid.UUID
	db.Table(table).Where("id = ?", id).Pluck(col, &ids)
	if len(ids) == 0 {
		return uuid.Nil
	}
	return ids[0]
}

// ImportStructure godoc
//
//	@Summary		Import Course Structure from CSV rows (Admin)
//	@Description	Columns Course, Subject, Chapter, Topic name. Missing subjects, chapters and topics are created at the end, in file order; existing ones are left as they are. Nothing is saved when a row is wrong.
//	@Tags			Courses
//	@Security		BearerAuth
//	@Router			/api/v1/admin/structure/import [post]
func (h *CurriculumHandler) ImportStructure(c *gin.Context) {
	var r struct {
		Rows []struct {
			Course  string `json:"course"`
			Subject string `json:"subject"`
			Chapter string `json:"chapter"`
			Topic   string `json:"topic"`
		} `json:"rows"`
	}
	if c.ShouldBindJSON(&r) != nil || len(r.Rows) == 0 || len(r.Rows) > 20000 {
		respondErr(c, http.StatusBadRequest, "bad_request", "send between 1 and 20000 rows")
		return
	}
	var courses []models.Course
	h.DB.Find(&courses)
	byName := map[string]models.Course{}
	for _, co := range courses {
		byName[norm(co.Name)] = co
		byName[norm(co.Slug)] = co
	}
	problems := []string{}
	for i, row := range r.Rows {
		switch {
		case byName[norm(row.Course)].ID == uuid.Nil:
			problems = append(problems, rowProblem(i, "course '"+strings.TrimSpace(row.Course)+"' does not exist"))
		case strings.TrimSpace(row.Subject) == "" || strings.TrimSpace(row.Chapter) == "":
			problems = append(problems, rowProblem(i, "Subject and Chapter are needed"))
		case len(row.Topic) > 120 || len(row.Subject) > 120 || len(row.Chapter) > 160:
			problems = append(problems, rowProblem(i, "a name is too long"))
		}
		if len(problems) >= 50 {
			break
		}
	}
	if len(problems) > 0 {
		respondErr(c, http.StatusUnprocessableEntity, "invalid_rows", "fix these rows and upload again", problems)
		return
	}
	made := map[string]int{"subjects": 0, "chapters": 0, "topics": 0}
	err := h.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		cache := map[uuid.UUID]structure{}
		for _, row := range r.Rows {
			course := byName[norm(row.Course)]
			st, ok := cache[course.ID]
			if !ok {
				st = loadStructure(tx, course.ID)
				cache[course.ID] = st
			}
			sName, cName, tName := strings.Join(strings.Fields(row.Subject), " "), strings.Join(strings.Fields(row.Chapter), " "), strings.Join(strings.Fields(row.Topic), " ")
			s, ok := st.subjects[norm(sName)]
			if !ok {
				var next int
				tx.Model(&models.Subject{}).Where("course_id = ?", course.ID).Select("COALESCE(max(order_index), 0) + 1").Scan(&next)
				s = models.Subject{CourseID: course.ID, Name: sName, OrderIndex: next}
				if err := tx.Create(&s).Error; err != nil {
					return err
				}
				st.subjects[norm(sName)] = s
				made["subjects"]++
			}
			ck := s.ID.String() + "|" + norm(cName)
			ch, ok := st.chapters[ck]
			if !ok {
				var next int
				tx.Model(&models.Chapter{}).Where("subject_id = ?", s.ID).Select("COALESCE(max(order_index), 0) + 1").Scan(&next)
				ch = models.Chapter{SubjectID: s.ID, Name: cName, OrderIndex: next}
				if err := tx.Create(&ch).Error; err != nil {
					return err
				}
				st.chapters[ck] = ch
				made["chapters"]++
			}
			if tName == "" {
				continue
			}
			tk := ch.ID.String() + "|" + norm(tName)
			if _, ok := st.topics[tk]; ok {
				continue
			}
			t, err := createTopic(tx, ch.ID, tName)
			if err != nil {
				return err
			}
			st.topics[tk] = t
			made["topics"]++
		}
		return auditAdmin(tx, middleware.GetUser(c), "structure.import", "rows:"+strconv.Itoa(len(r.Rows)), nil, made)
	})
	if err != nil {
		httpx.Fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"rows": len(r.Rows), "created": made})
}

// chapterItem is one thing listed under a chapter in Course Structure.
type chapterItem struct {
	ID     uuid.UUID `json:"id"`
	Title  string    `json:"title"`
	Status string    `json:"status,omitempty"`
	Detail string    `json:"detail,omitempty"`
}

// ChapterContents godoc
//
//	@Summary	Everything under a chapter, by section, for Course Structure (Admin)
//	@Tags		Courses
//	@Security	BearerAuth
//	@Router		/api/v1/admin/chapters/{id}/contents [get]
func (h *CurriculumHandler) ChapterContents(c *gin.Context) {
	id, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	db := h.DB.WithContext(c.Request.Context())
	var ch models.Chapter
	if db.First(&ch, "id = ?", id).Error != nil {
		respondErr(c, http.StatusNotFound, "not_found", "chapter not found")
		return
	}
	list := func(q string) []chapterItem {
		out := []chapterItem{}
		db.Raw(q, id).Scan(&out)
		return out
	}
	var sub models.Subject
	db.Select("id", "name", "hidden_types").First(&sub, "id = ?", ch.SubjectID)
	subjectHidden := []string(sub.HiddenTypes)
	if subjectHidden == nil {
		subjectHidden = []string{}
	}
	c.JSON(http.StatusOK, gin.H{
		"chapter":        ch,
		"subject_hidden": subjectHidden,
		"subject_name":   sub.Name,
		"videos":         list(`SELECT id, title, status, content_type AS detail FROM content_items WHERE chapter_id = ? ORDER BY created_at`),
		"qbank": list(`SELECT id, title, status, total_questions::text || ' questions' AS detail FROM tests
			WHERE chapter_id = ? AND module_type = 'qbank' AND origin = 'authored' AND archived_at IS NULL ORDER BY created_at`),
		"test_series": list(`SELECT id, title, status, total_questions::text || ' questions' AS detail FROM tests
			WHERE chapter_id = ? AND module_type <> 'qbank' AND origin = 'authored' AND archived_at IS NULL ORDER BY created_at`),
		"pulse": list(`SELECT p.id, p.title, CASE WHEN p.is_active THEN 'published' ELSE 'draft' END AS status, COALESCE(t.name, '') AS detail
			FROM pulse_items p LEFT JOIN topics t ON t.id = p.topic_id WHERE p.chapter_id = ? ORDER BY t.order_index NULLS FIRST, p.order_index`),
		"flashcards": list(`SELECT id, title, status, card_count::text || ' cards' AS detail FROM flashcard_decks WHERE chapter_id = ? ORDER BY created_at`),
		"schema": list(`SELECT t.id, t.name AS title, '' AS status, count(y.id)::text || ' rows' AS detail FROM topics t
			LEFT JOIN schema_years y ON y.topic_id = t.id WHERE t.chapter_id = ? GROUP BY t.id ORDER BY t.order_index, t.name`),
		"topics": list(`SELECT id, name AS title, '' AS status, COALESCE(expected_questions::text, '') AS detail FROM topics WHERE chapter_id = ? ORDER BY order_index, name`),
	})
}
