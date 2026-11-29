package handlers

import (
	"encoding/json"
	"net/http"
	"strings"

	"codon-backend/internal/jobs"
	"codon-backend/internal/middleware"
	"codon-backend/internal/models"
	"codon-backend/internal/services"
	"codon-backend/internal/validate"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type scopedImportRequest struct {
	CourseID  string               `json:"course_id"`
	Scope     services.ImportScope `json:"scope"`
	FileKey   string               `json:"file_key"`
	BundleKey string               `json:"bundle_key"`
	Mode      string               `json:"mode" enums:"validate,commit"`
}

// ScopedQBankImport godoc
//
//	@Summary		Import one QBank CSV across many chapters (CR6)
//	@Description	The upload screen chooses all subjects, some subjects, or some chapters of a subject. Each row carries Subject, Chapter and Topic and is filed into that chapter's QBank module (made when missing). Rows outside the scope or not found in the course are skipped and listed. Validate first, then commit with POST /teacher/csv-imports/{id}/commit, like a single-module import.
//	@Tags			Tests
//	@Security		BearerAuth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		scopedImportRequest	true	"Course, scope and files"
//	@Success		202		{object}	csvImportAcceptedResponse
//	@Router			/api/v1/teacher/qbank/import [post]
func (h *TestHandler) ScopedQBankImport(c *gin.Context) {
	user := middleware.GetUser(c)
	ctx := c.Request.Context()
	var req scopedImportRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	course, err := uuid.Parse(req.CourseID)
	if err != nil {
		respondErr(c, http.StatusBadRequest, "invalid_course", "choose a course")
		return
	}
	if !requireCourse(c, course) {
		return
	}
	if !req.Scope.Valid() {
		respondErr(c, http.StatusBadRequest, "invalid_scope", "choose all subjects, some subjects, or some chapters")
		return
	}
	mode := req.Mode
	if mode == "" {
		mode = services.ImportModeValidate
	}
	if !validate.OneOf(mode, []string{services.ImportModeValidate, services.ImportModeCommit}) {
		respondErr(c, http.StatusBadRequest, "invalid_mode", "mode must be validate or commit")
		return
	}
	if req.FileKey == "" && req.BundleKey == "" {
		respondErr(c, http.StatusBadRequest, "bad_request", "file_key or bundle_key is required")
		return
	}
	for _, k := range []string{req.FileKey, req.BundleKey} {
		if k != "" && !strings.Contains(k, "/"+user.ID.String()+"/") && user.Role != models.RoleAdmin {
			respondErr(c, http.StatusForbidden, "foreign_file", "that file was not uploaded by you")
			return
		}
	}
	raw, _ := json.Marshal(req.Scope)
	batch := models.CSVImportBatch{
		TeacherID: user.ID, FileKey: req.FileKey, Status: models.ImportProcessing, Mode: mode,
		CourseID: &course, Scope: models.JSONB(raw),
	}
	if req.BundleKey != "" {
		batch.BundleKey = &req.BundleKey
	}
	if err := h.DB.WithContext(ctx).Create(&batch).Error; err != nil {
		respondErr(c, http.StatusInternalServerError, "internal", "failed to create import batch")
		return
	}
	if err := jobs.EnqueueJob(h.DB, jobs.JobTypeCSVImport, jobs.CSVImportPayload{BatchID: batch.ID, FileKey: req.FileKey}); err != nil {
		respondErr(c, http.StatusInternalServerError, "internal", "failed to enqueue import job")
		return
	}
	c.JSON(http.StatusAccepted, csvImportAcceptedResponse{BatchID: batch.ID, Status: "processing"})
}
