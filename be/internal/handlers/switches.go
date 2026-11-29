package handlers

import (
	"net/http"

	"codon-backend/internal/httpx"
	"codon-backend/internal/media"
	"codon-backend/internal/middleware"
	"codon-backend/internal/models"
	"codon-backend/internal/validate"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/lib/pq"
	"gorm.io/gorm"
)

// visibleSQL is the WHERE fragment that keeps a row only when its content type is switched on for both its subject
// and its chapter (Course Structure switches). kind is one of models.SwitchTypes (a constant, never user input).
// chapterCol may be empty when the row has no chapter.
func visibleSQL(kind, subjectCol, chapterCol string) string {
	s := "NOT EXISTS (SELECT 1 FROM subjects hs WHERE hs.id = " + subjectCol + " AND '" + kind + "' = ANY(hs.hidden_types))"
	if chapterCol != "" {
		s += " AND NOT EXISTS (SELECT 1 FROM chapters hc WHERE hc.id = " + chapterCol + " AND '" + kind + "' = ANY(hc.hidden_types))"
	}
	return s
}

type switchRequest struct {
	Type string `json:"type" enums:"qbank,videos,pulse,flashcards"`
	On   bool   `json:"on"`
}

// SetSwitch godoc
//
//	@Summary		Switch a content type on or off for a subject or chapter
//	@Description	Off hides that type (QBank, Videos, Pulse, Flashcards) from students: for a subject, in every chapter of it; for a chapter, in that chapter only. Nothing is deleted.
//	@Tags			Curriculum
//	@Security		BearerAuth
//	@Accept			json
//	@Produce		json
//	@Param			kind	path		string			true	"subject|chapter"
//	@Param			id		path		string			true	"Subject or chapter UUID"
//	@Param			body	body		switchRequest	true	"Type and state"
//	@Success		200		{object}	map[string]interface{}
//	@Router			/api/v1/admin/structure/{kind}/{id}/switches [put]
func (h *CurriculumHandler) SetSwitch(c *gin.Context) {
	kind := c.Param("kind")
	if kind != "subject" && kind != "chapter" {
		respondErr(c, http.StatusBadRequest, "invalid_kind", "kind must be subject or chapter")
		return
	}
	id, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	var req switchRequest
	if err := c.ShouldBindJSON(&req); err != nil || !validate.OneOf(req.Type, models.SwitchTypes) {
		respondErr(c, http.StatusBadRequest, "invalid_type", "type must be qbank, videos, pulse or flashcards")
		return
	}
	table := "subjects"
	if kind == "chapter" {
		table = "chapters"
	}
	expr := "array_append(array_remove(hidden_types, ?), ?)"
	args := []interface{}{req.Type, req.Type, id}
	if req.On {
		expr = "array_remove(hidden_types, ?)"
		args = []interface{}{req.Type, id}
	}
	res := h.DB.WithContext(c.Request.Context()).Exec("UPDATE "+table+" SET hidden_types = "+expr+", updated_at = now() WHERE id = ?", args...)
	if res.Error != nil {
		httpx.Fail(c, res.Error)
		return
	}
	if res.RowsAffected == 0 {
		respondErr(c, http.StatusNotFound, "not_found", kind+" not found")
		return
	}
	var arr pq.StringArray
	_ = h.DB.WithContext(c.Request.Context()).Raw("SELECT hidden_types FROM "+table+" WHERE id = ?", id).Row().Scan(&arr)
	hidden := []string(arr)
	if hidden == nil {
		hidden = []string{}
	}
	c.JSON(http.StatusOK, gin.H{"hidden_types": hidden})
}

// SetIcon godoc
//
//	@Summary		Set or remove a subject's or chapter's icon
//	@Description	media_id is a structure_icon upload (PNG, JPG or SVG); an empty string removes the icon so the app shows the first-letter icon. Teachers can set icons in their own course.
//	@Tags			Curriculum
//	@Security		BearerAuth
//	@Accept			json
//	@Produce		json
//	@Param			kind	path		string	true	"subject|chapter"
//	@Param			id		path		string	true	"Subject or chapter UUID"
//	@Success		200		{object}	map[string]interface{}
//	@Router			/api/v1/teacher/structure/{kind}/{id}/icon [put]
func (h *CurriculumHandler) SetIcon(c *gin.Context) {
	kind := c.Param("kind")
	table := map[string]string{"subject": "subjects", "chapter": "chapters"}[kind]
	if table == "" {
		respondErr(c, http.StatusBadRequest, "invalid_kind", "kind must be subject or chapter")
		return
	}
	id, ok := httpx.ParamUUID(c, "id")
	if !ok {
		return
	}
	course, found := courseOfNode(h.DB.WithContext(c.Request.Context()), kind, id)
	if !found {
		respondErr(c, http.StatusNotFound, "not_found", kind+" not found")
		return
	}
	if !requireCourse(c, course) {
		return
	}
	var req struct {
		MediaID string `json:"media_id"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	var value interface{}
	if req.MediaID != "" {
		mid, err := uuid.Parse(req.MediaID)
		if err != nil {
			respondErr(c, http.StatusBadRequest, "invalid_id", "invalid media_id")
			return
		}
		if serr := media.CheckOwned(c.Request.Context(), h.DB, middleware.GetUser(c), mid, "structure_icon"); serr != nil {
			respondService(c, serr)
			return
		}
		value = mid
	}
	h.DB.WithContext(c.Request.Context()).Exec("UPDATE "+table+" SET icon_media_id = ?, updated_at = now() WHERE id = ?", value, id)
	icons := iconViews(c, h.DB, []*uuid.UUID{nilIfZero(value)})
	c.JSON(http.StatusOK, gin.H{"icon_media_id": value, "media": icons})
}

func nilIfZero(v interface{}) *uuid.UUID {
	if id, ok := v.(uuid.UUID); ok {
		return &id
	}
	return nil
}

// iconViews resolves icon media ids to views (URL, and mime so an SVG is drawn with an SVG renderer).
func iconViews(c *gin.Context, db *gorm.DB, ids []*uuid.UUID) map[string]media.View {
	mc := media.NewCollector()
	for _, id := range ids {
		mc.AddID(id)
	}
	return media.NewService(db).ResolveCollector(c.Request.Context(), mc, media.URLTTL(nil))
}
