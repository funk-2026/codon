package handlers

import (
	"net/http"

	"codon-backend/internal/httpx"
	"codon-backend/internal/models"
	"codon-backend/internal/validate"

	"github.com/gin-gonic/gin"
	"github.com/lib/pq"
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
