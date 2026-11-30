package handlers

import (
	"net/http"
	"strings"
	"time"

	"codon-backend/internal/models"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// CR7: the admin Test Series screen lists every Test Series test of a course (any status) with its type and
// series, and can edit (name, type, series) or delete one. Deleting removes that test only, never its series.

type seriesTestRow struct {
	ID          string     `json:"id"`
	Title       string     `json:"title"`
	Kind        string     `json:"kind"`
	ExamStyle   string     `json:"exam_style"`
	Status      string     `json:"status"`
	Delivery    string     `json:"delivery"`
	OpensAt     *time.Time `json:"opens_at,omitempty"`
	SeriesID    *string    `json:"series_id,omitempty"`
	SeriesTitle *string    `json:"series_title,omitempty"`
	HasSubject  bool       `json:"has_subject"`
	HasChapter  bool       `json:"has_chapter"`
	Attempts    int        `json:"attempts"`
	CreatedAt   time.Time  `json:"created_at"`
}

// seriesTestScope is the set of tests this screen manages: authored Test Series tests that aren't archived.
func seriesTestScope(db *gorm.DB) *gorm.DB {
	return db.Model(&models.Test{}).Where("module_type = ? AND origin = ? AND archived_at IS NULL", models.ModuleTestSeries, models.OriginAuthored)
}

func (h *ExamHandler) loadSeriesTest(c *gin.Context) (*models.Test, bool) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		respondErr(c, http.StatusNotFound, "not_found", "test not found")
		return nil, false
	}
	var t models.Test
	if seriesTestScope(h.DB.WithContext(c.Request.Context())).Where("id = ?", id).First(&t).Error != nil {
		respondErr(c, http.StatusNotFound, "not_found", "test not found")
		return nil, false
	}
	return &t, true
}

func (h *ExamHandler) seriesTestRows(c *gin.Context, q *gorm.DB) []seriesTestRow {
	ctx := c.Request.Context()
	var tests []models.Test
	q.Order("created_at DESC").Limit(500).Find(&tests)
	ids := make([]uuid.UUID, 0, len(tests))
	var seriesIDs []uuid.UUID
	for _, t := range tests {
		ids = append(ids, t.ID)
		if t.SeriesID != nil {
			seriesIDs = append(seriesIDs, *t.SeriesID)
		}
	}
	titles := map[uuid.UUID]string{}
	if len(seriesIDs) > 0 {
		var ss []models.TestSeries
		h.DB.WithContext(ctx).Select("id", "title").Where("id IN ?", seriesIDs).Find(&ss)
		for _, s := range ss {
			titles[s.ID] = s.Title
		}
	}
	attempts := map[uuid.UUID]int{}
	if len(ids) > 0 {
		var counts []struct {
			TestID uuid.UUID
			N      int
		}
		h.DB.WithContext(ctx).Raw(`SELECT test_id, COUNT(*) AS n FROM student_attempts WHERE test_id IN ? GROUP BY test_id`, ids).Scan(&counts)
		for _, r := range counts {
			attempts[r.TestID] = r.N
		}
	}
	rows := make([]seriesTestRow, 0, len(tests))
	for _, t := range tests {
		r := seriesTestRow{ID: t.ID.String(), Title: t.Title, Kind: t.Kind, ExamStyle: t.ExamStyle, Status: string(t.Status), Delivery: t.Delivery,
			OpensAt: t.OpensAt, HasSubject: t.SubjectID != nil, HasChapter: t.ChapterID != nil, Attempts: attempts[t.ID], CreatedAt: t.CreatedAt}
		if t.SeriesID != nil {
			sid := t.SeriesID.String()
			r.SeriesID = &sid
			if title, ok := titles[*t.SeriesID]; ok {
				r.SeriesTitle = &title
			}
		}
		rows = append(rows, r)
	}
	return rows
}

// AdminSeriesTests lists the Test Series tests of a course, newest first.
func (h *ExamHandler) AdminSeriesTests(c *gin.Context) {
	cid, err := uuid.Parse(c.Query("course_id"))
	if err != nil {
		respondErr(c, http.StatusBadRequest, "bad_request", "course_id is required")
		return
	}
	q := seriesTestScope(h.DB.WithContext(c.Request.Context())).Where("course_id = ?", cid)
	c.JSON(http.StatusOK, gin.H{"tests": h.seriesTestRows(c, q)})
}

// kindFits says why a test can't take a kind, or "" when it can.
func kindFits(t *models.Test, kind string) string {
	switch kind {
	case models.KindFull, models.KindPYQ:
		if t.ExamStyle == models.ExamStyleSchool {
			return "A school-style test can't be a Grand test."
		}
	case models.KindSubject, models.KindPart:
		if t.SubjectID == nil {
			return "This test has no subject. Open it in the test editor to choose one first."
		}
	case models.KindChapter:
		if t.ChapterID == nil {
			return "This test has no chapter. Open it in the test editor to choose one first."
		}
	default:
		return "Unknown test type."
	}
	return ""
}

// AdminUpdateSeriesTest changes a test's name, type or series. A series_id of "" takes it out of its series.
func (h *ExamHandler) AdminUpdateSeriesTest(c *gin.Context) {
	t, ok := h.loadSeriesTest(c)
	if !ok {
		return
	}
	var req struct {
		Title    *string `json:"title"`
		Kind     *string `json:"kind"`
		SeriesID *string `json:"series_id"`
	}
	if c.ShouldBindJSON(&req) != nil {
		respondErr(c, http.StatusBadRequest, "invalid_body", "bad body")
		return
	}
	updates := map[string]interface{}{}
	if req.Title != nil {
		title := strings.TrimSpace(*req.Title)
		if title == "" || len([]rune(title)) > 200 {
			respondErr(c, http.StatusBadRequest, "invalid_title", "A name of 1 to 200 characters is required.")
			return
		}
		updates["title"] = title
	}
	if req.Kind != nil && *req.Kind != t.Kind {
		if why := kindFits(t, *req.Kind); why != "" {
			respondErr(c, http.StatusBadRequest, "invalid_kind", why)
			return
		}
		updates["kind"] = *req.Kind
	}
	if req.SeriesID != nil {
		if *req.SeriesID == "" {
			updates["series_id"] = nil
		} else {
			sid, err := uuid.Parse(*req.SeriesID)
			var s models.TestSeries
			if err != nil || h.DB.WithContext(c.Request.Context()).First(&s, "id = ?", sid).Error != nil {
				respondErr(c, http.StatusBadRequest, "invalid_series", "That series no longer exists.")
				return
			}
			if s.CourseID != t.CourseID {
				respondErr(c, http.StatusBadRequest, "invalid_series", "That series belongs to another course.")
				return
			}
			updates["series_id"] = sid
		}
	}
	if len(updates) > 0 {
		if err := h.DB.WithContext(c.Request.Context()).Model(t).Updates(updates).Error; err != nil {
			respondErr(c, http.StatusInternalServerError, "internal", "could not save the test")
			return
		}
	}
	rows := h.seriesTestRows(c, seriesTestScope(h.DB.WithContext(c.Request.Context())).Where("id = ?", t.ID))
	if len(rows) == 0 {
		respondErr(c, http.StatusNotFound, "not_found", "test not found")
		return
	}
	c.JSON(http.StatusOK, rows[0])
}

// AdminDeleteSeriesTest deletes one test in any status, with its attempts and questions. Its series stays.
func (h *ExamHandler) AdminDeleteSeriesTest(c *gin.Context) {
	t, ok := h.loadSeriesTest(c)
	if !ok {
		return
	}
	err := h.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		return deleteTestCascade(tx, t)
	})
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "internal", "could not delete the test")
		return
	}
	c.JSON(http.StatusOK, gin.H{"deleted": true})
}
