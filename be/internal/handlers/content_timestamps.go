package handlers

import (
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"codon-backend/internal/middleware"
	"codon-backend/internal/models"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// listTimestamps returns a lecture's chapter marks in time order (never nil).
func listTimestamps(db *gorm.DB, item uuid.UUID) []models.VideoTimestamp {
	out := []models.VideoTimestamp{}
	db.Where("content_item_id = ?", item).Order("seconds, position").Find(&out)
	return out
}

// ParseClock reads "mm:ss" or "hh:mm:ss" (also "m:ss") into seconds.
func ParseClock(s string) (int, bool) {
	parts := strings.Split(strings.TrimSpace(s), ":")
	if len(parts) < 2 || len(parts) > 3 {
		return 0, false
	}
	total := 0
	for i, p := range parts {
		n, err := strconv.Atoi(strings.TrimSpace(p))
		if err != nil || n < 0 || (i > 0 && n > 59) {
			return 0, false
		}
		total = total*60 + n
	}
	return total, true
}

func (h *ContentHandler) ownedLecture(c *gin.Context) (*models.ContentItem, bool) {
	teacher := middleware.GetUser(c)
	var item models.ContentItem
	q := h.DB.Where("id = ?", c.Param("id"))
	if !canManageAllContent(teacher) {
		q = q.Where("uploaded_by = ?", teacher.ID)
	}
	if q.First(&item).Error != nil {
		respondErr(c, http.StatusNotFound, "not_found", "content item not found")
		return nil, false
	}
	if !requireCourse(c, item.CourseID) {
		return nil, false
	}
	return &item, true
}

// ListTimestamps godoc
//
//	@Summary	A lecture's timestamps (Teacher/Admin)
//	@Tags		Teacher
//	@Security	BearerAuth
//	@Router		/api/v1/teacher/content/{id}/timestamps [get]
func (h *ContentHandler) ListTimestamps(c *gin.Context) {
	item, ok := h.ownedLecture(c)
	if !ok {
		return
	}
	c.JSON(http.StatusOK, gin.H{"timestamps": listTimestamps(h.DB, item.ID)})
}

// ReplaceTimestamps godoc
//
//	@Summary		Replace a lecture's timestamps (Teacher/Admin)
//	@Description	Typed by hand or read from the one-video CSV (Subject, Chapter, Topic, Timestamp). Each mark is a time (mm:ss or hh:mm:ss) and a label; an upload replaces the marks already saved.
//	@Tags			Teacher
//	@Security		BearerAuth
//	@Router			/api/v1/teacher/content/{id}/timestamps [put]
func (h *ContentHandler) ReplaceTimestamps(c *gin.Context) {
	item, ok := h.ownedLecture(c)
	if !ok {
		return
	}
	var r struct {
		Timestamps []struct {
			Time  string `json:"time"`
			Label string `json:"label"`
		} `json:"timestamps"`
	}
	if c.ShouldBindJSON(&r) != nil || len(r.Timestamps) > 300 {
		respondErr(c, http.StatusBadRequest, "bad_request", "send up to 300 timestamps")
		return
	}
	marks := make([]models.VideoTimestamp, 0, len(r.Timestamps))
	problems := []string{}
	for i, t := range r.Timestamps {
		sec, ok := ParseClock(t.Time)
		label := strings.TrimSpace(t.Label)
		switch {
		case !ok:
			problems = append(problems, rowProblem(i, "time must look like 02:15 or 1:02:15"))
		case label == "" || len([]rune(label)) > 160:
			problems = append(problems, rowProblem(i, "a label of up to 160 characters is needed"))
		case item.DurationSeconds > 0 && sec > item.DurationSeconds:
			problems = append(problems, rowProblem(i, "the time is after the end of the video"))
		default:
			marks = append(marks, models.VideoTimestamp{ContentItemID: item.ID, Seconds: sec, Label: label, Position: i, CreatedAt: time.Now()})
		}
	}
	if len(problems) > 0 {
		respondErr(c, http.StatusUnprocessableEntity, "invalid_rows", "fix these timestamps", problems)
		return
	}
	sort.SliceStable(marks, func(i, j int) bool { return marks[i].Seconds < marks[j].Seconds })
	err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("content_item_id = ?", item.ID).Delete(&models.VideoTimestamp{}).Error; err != nil {
			return err
		}
		if len(marks) == 0 {
			return nil
		}
		return tx.Create(&marks).Error
	})
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "internal", "could not save the timestamps")
		return
	}
	c.JSON(http.StatusOK, gin.H{"timestamps": listTimestamps(h.DB, item.ID)})
}
