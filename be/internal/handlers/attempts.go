package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"codon-backend/internal/items"
	"codon-backend/internal/media"
	"codon-backend/internal/middleware"
	"codon-backend/internal/models"
	"codon-backend/internal/services"
	"codon-backend/internal/settings"
	"codon-backend/internal/validate"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

type AttemptHandler struct {
	DB          *gorm.DB
	ScoringKSvc *services.ScoringService
	Sub         *services.SubscriptionService
}

func NewAttemptHandler(db *gorm.DB, scoringSvc *services.ScoringService, sub *services.SubscriptionService) *AttemptHandler {
	return &AttemptHandler{DB: db, ScoringKSvc: scoringSvc, Sub: sub}
}

// respondService translates a service error into the standard coded envelope.
func respondService(c *gin.Context, err error) {
	var ce *services.CodedError
	if errors.As(err, &ce) {
		respondErr(c, ce.Status, ce.Code, ce.Msg, ce.Details)
		return
	}
	respondErr(c, http.StatusBadRequest, "bad_request", err.Error())
}

// sessionCtx tags the request context with the caller's login session (for the
// one-active-device-per-attempt rule).
func sessionCtx(c *gin.Context) context.Context {
	var id *uuid.UUID
	if sess := middleware.GetSession(c); sess != nil {
		id = &sess.ID
	}
	return services.WithSession(c.Request.Context(), id)
}

// visibleToUser reports whether a test may be seen by this user: public tests
// by everyone, private (generated) tests only by their owner.
func visibleToUser(t *models.Test, userID uuid.UUID) bool {
	if t.Visibility != models.VisibilityPrivate {
		return true
	}
	return t.OwnerUserID != nil && *t.OwnerUserID == userID
}

// StartAttempt godoc
//
//	@Summary		Start or resume a test attempt
//	@Description	Starts a new attempt for the given test, or resumes the in-progress one. Timed tests get a server-side deadline (`attempt.expires_at`); `server_now` lets the client correct for clock skew. If the previous attempt already ran out of time it is auto-submitted and 409 `attempt_expired` (with the attempt id) is returned. Subscription gating is checked by the route before this handler runs.
//	@Tags			Attempts
//	@Security		BearerAuth
//	@Produce		json
//	@Param			id	path		string	true	"Test UUID"
//	@Success		200	{object}	services.StartResult
//	@Failure		403	{object}	errorResponse	"Subscription required"
//	@Failure		404	{object}	errorResponse
//	@Failure		409	{object}	errorResponse	"attempt_expired"
//	@Router			/api/v1/tests/{id}/attempts [post]
func (h *AttemptHandler) StartAttempt(c *gin.Context) {
	user := middleware.GetUser(c)
	testID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		respondErr(c, http.StatusBadRequest, "invalid_id", "invalid test id")
		return
	}

	var test models.Test
	if err := h.DB.WithContext(c.Request.Context()).
		Where("id = ? AND status = ? AND archived_at IS NULL", testID, models.StatusPublished).
		First(&test).Error; err != nil || !(visibleToUser(&test, user.ID) || h.openedByCode(user.ID, &test)) {
		respondErr(c, http.StatusNotFound, "test_not_found", "test not found")
		return
	}
	// A custom module is solved once from its Start screen. Solving it again needs its code.
	if test.Origin == models.OriginGenerated && test.ShareCode != nil {
		var solved int64
		h.DB.WithContext(c.Request.Context()).Model(&models.StudentAttempt{}).Where("user_id = ? AND test_id = ? AND status = ?", user.ID, test.ID, models.AttemptSubmitted).Count(&solved)
		if solved > 0 && !strings.EqualFold(c.GetHeader("X-Custom-Code"), *test.ShareCode) {
			respondErr(c, http.StatusConflict, "already_solved", "you have solved this module. To try it again, enter its code in Challenges.")
			return
		}
	}

	if err := h.Sub.Allow(c.Request.Context(), user, test.RequiresSubscription, test.CourseID); err != nil {
		respondErr(c, http.StatusForbidden, "subscription_required", err.Error())
		return
	}

	res, err := h.ScoringKSvc.StartAttempt(sessionCtx(c), user.ID, &test)
	if err != nil {
		respondService(c, err)
		return
	}
	c.JSON(http.StatusOK, res)
}

// optString distinguishes "field absent" from "field: null" (clear the answer).
type optString struct {
	Set bool
	Val *string
}

func (o *optString) UnmarshalJSON(b []byte) error {
	o.Set = true
	if string(b) == "null" {
		o.Val = nil
		return nil
	}
	var s string
	if err := json.Unmarshal(b, &s); err != nil {
		return err
	}
	o.Val = &s
	return nil
}

type upsertAnswerRequest struct {
	SelectedOption   optString  `json:"selected_option" swaggertype:"string" example:"B"`
	TimeSpentSeconds *int       `json:"time_spent_seconds" example:"42"`
	TimeTakenSeconds *int       `json:"time_taken_seconds" example:"42"` // legacy alias sent by older app builds
	MarkedForReview  *bool      `json:"marked_for_review"`
	Confidence       *string    `json:"confidence" enums:"sure,unsure,guess"`
	AnsweredAt       *time.Time `json:"answered_at"`
}

func (r upsertAnswerRequest) toInput() services.AnswerInput {
	in := services.AnswerInput{
		SelectedSet: r.SelectedOption.Set, Selected: r.SelectedOption.Val,
		TimeSpent: r.TimeSpentSeconds, Marked: r.MarkedForReview, Confidence: r.Confidence, AnsweredAt: r.AnsweredAt,
	}
	if in.TimeSpent == nil {
		in.TimeSpent = r.TimeTakenSeconds
	}
	return in
}

// UpsertAnswer godoc
//
//	@Summary		Save / update / clear an answer
//	@Description	Partial update of one answer inside an in-progress attempt. `selected_option: "A".."D"` sets it, `null` clears it; omitted fields are left untouched, so toggling `marked_for_review` never wipes the answer. The question must belong to the attempt's test (422 `invalid_question`), the attempt must not be past its deadline (409 `attempt_expired`), and in tutor mode a revealed answer is locked (409 `answer_locked`).
//	@Tags			Attempts
//	@Security		BearerAuth
//	@Accept			json
//	@Produce		json
//	@Param			id			path		string				true	"Attempt UUID"
//	@Param			question_id	path		string				true	"Question UUID"
//	@Param			body		body		upsertAnswerRequest	true	"Answer fields"
//	@Success		200			{object}	messageResponse
//	@Failure		400			{object}	errorResponse
//	@Failure		403			{object}	errorResponse
//	@Failure		409			{object}	errorResponse
//	@Failure		422			{object}	errorResponse
//	@Router			/api/v1/attempts/{id}/answers/{question_id} [put]
func (h *AttemptHandler) UpsertAnswer(c *gin.Context) {
	user := middleware.GetUser(c)
	attemptID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		respondErr(c, http.StatusBadRequest, "invalid_id", "invalid attempt id")
		return
	}
	questionID, err := uuid.Parse(c.Param("question_id"))
	if err != nil {
		respondErr(c, http.StatusBadRequest, "invalid_id", "invalid question id")
		return
	}
	var req upsertAnswerRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if err := h.ScoringKSvc.UpsertAnswer(sessionCtx(c), user.ID, attemptID, questionID, req.toInput()); err != nil {
		respondService(c, err)
		return
	}
	c.JSON(http.StatusOK, messageResponse{Message: "answer saved"})
}

type batchAnswerItem struct {
	QuestionID string `json:"question_id"`
	upsertAnswerRequest
}

type batchAnswersRequest struct {
	Answers []batchAnswerItem `json:"answers"`
}

// BatchUpsertAnswers godoc
//
//	@Summary		Batch-sync answers (offline recovery)
//	@Description	Applies up to 200 answer updates at once. Each item carries an optional client `answered_at`; an update older than what the server already has is ignored (last-write-wins). Returns a per-item result; one bad item never fails the batch.
//	@Tags			Attempts
//	@Security		BearerAuth
//	@Accept			json
//	@Produce		json
//	@Param			id		path		string					true	"Attempt UUID"
//	@Param			body	body		batchAnswersRequest		true	"Answers"
//	@Success		200		{object}	map[string]interface{}
//	@Router			/api/v1/attempts/{id}/answers [put]
func (h *AttemptHandler) BatchUpsertAnswers(c *gin.Context) {
	user := middleware.GetUser(c)
	attemptID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		respondErr(c, http.StatusBadRequest, "invalid_id", "invalid attempt id")
		return
	}
	var req batchAnswersRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if len(req.Answers) == 0 || len(req.Answers) > 200 {
		respondErr(c, http.StatusBadRequest, "bad_request", "answers must contain 1-200 items")
		return
	}
	items := make([]services.BatchItem, 0, len(req.Answers))
	for _, a := range req.Answers {
		qid, err := uuid.Parse(a.QuestionID)
		if err != nil {
			respondErr(c, http.StatusBadRequest, "invalid_id", "invalid question id: "+a.QuestionID)
			return
		}
		items = append(items, services.BatchItem{QuestionID: qid, Input: a.upsertAnswerRequest.toInput()})
	}
	res, err := h.ScoringKSvc.BatchUpsert(sessionCtx(c), user.ID, attemptID, items)
	if err != nil {
		respondService(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"results": res})
}

// RevealAnswer godoc
//
//	@Summary		Reveal the answer for one question (tutor mode)
//	@Description	Only valid for attempts started in tutor mode, after an answer has been selected. Locks the answer and returns the correct option and explanation for that single question. Exam-mode attempts get 403 `not_tutor_mode`.
//	@Tags			Attempts
//	@Security		BearerAuth
//	@Produce		json
//	@Param			id			path		string	true	"Attempt UUID"
//	@Param			question_id	path		string	true	"Question UUID"
//	@Success		200			{object}	services.RevealResult
//	@Failure		403			{object}	errorResponse
//	@Failure		409			{object}	errorResponse
//	@Router			/api/v1/attempts/{id}/answers/{question_id}/reveal [post]
func (h *AttemptHandler) RevealAnswer(c *gin.Context) {
	user := middleware.GetUser(c)
	attemptID, err1 := uuid.Parse(c.Param("id"))
	questionID, err2 := uuid.Parse(c.Param("question_id"))
	if err1 != nil || err2 != nil {
		respondErr(c, http.StatusBadRequest, "invalid_id", "invalid id")
		return
	}
	res, err := h.ScoringKSvc.Reveal(sessionCtx(c), user.ID, attemptID, questionID)
	if err != nil {
		respondService(c, err)
		return
	}
	resp := gin.H{
		"question_id": res.QuestionID, "correct_option": res.CorrectOption, "explanation": res.Explanation,
		"is_correct": res.IsCorrect, "marks": res.Marks,
		"content_format": res.Question.ContentFormat,
		"ref_book":       res.Question.RefBook, "ref_edition": res.Question.RefEdition, "ref_pages": res.Question.RefPages,
	}
	if shares := optionShares(h.DB, c.Request.Context(), []uuid.UUID{res.QuestionID})[res.QuestionID]; shares != nil {
		resp["option_shares"] = shares
		resp["percent_correct"] = shares[res.CorrectOption]
	}
	mc := media.NewCollector()
	mc.Add(res.Question.ContentFormat, res.Explanation)
	resp["media"] = media.NewService(h.DB).ResolveCollector(c.Request.Context(), mc, media.URLTTL(nil))
	c.JSON(http.StatusOK, resp)
}

type submitAttemptRequest struct {
	TimeTakenSeconds *int `json:"time_taken_seconds" example:"1800"`
}

// SubmitAttempt godoc
//
//	@Summary		Submit a test attempt
//	@Description	Finalizes the attempt. The score is computed server-side from the test's marks settings. Unattempted questions score 0. Submitting after the deadline still works (the server clamps time taken to the test duration).
//	@Tags			Attempts
//	@Security		BearerAuth
//	@Accept			json
//	@Produce		json
//	@Param			id		path		string					true	"Attempt UUID"
//	@Param			body	body		submitAttemptRequest	false	"Optional: time taken in seconds"
//	@Success		200		{object}	models.StudentAttempt
//	@Failure		400		{object}	errorResponse
//	@Router			/api/v1/attempts/{id}/submit [post]
func (h *AttemptHandler) SubmitAttempt(c *gin.Context) {
	user := middleware.GetUser(c)
	attemptID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		respondErr(c, http.StatusBadRequest, "invalid_id", "invalid attempt id")
		return
	}
	var req submitAttemptRequest
	_ = c.ShouldBindJSON(&req)

	attempt, err := h.ScoringKSvc.SubmitAttempt(sessionCtx(c), attemptID, user.ID, req.TimeTakenSeconds)
	if err != nil {
		respondService(c, err)
		return
	}
	// A live test keeps the score back until results open.
	var t models.Test
	if h.DB.WithContext(c.Request.Context()).First(&t, "id = ?", attempt.TestID).Error == nil && !services.ResultsReleased(&t, time.Now()) {
		hideScores(attempt)
	}
	c.JSON(http.StatusOK, attempt)
}

// GetResult godoc
//
//	@Summary		Get attempt result
//	@Description	Scored summary for a submitted attempt plus a `breakdown` by subject, chapter and difficulty computed from question-level metadata. Accuracy = correct ÷ attempted.
//	@Tags			Attempts
//	@Security		BearerAuth
//	@Produce		json
//	@Param			id	path		string	true	"Attempt UUID"
//	@Success		200	{object}	map[string]interface{}
//	@Failure		404	{object}	errorResponse
//	@Router			/api/v1/attempts/{id}/result [get]
func (h *AttemptHandler) GetResult(c *gin.Context) {
	user := middleware.GetUser(c)
	attemptID := c.Param("id")

	var attempt models.StudentAttempt
	if err := h.DB.WithContext(c.Request.Context()).
		Where("id = ? AND user_id = ? AND status = ?", attemptID, user.ID, models.AttemptSubmitted).
		Preload("Test").
		First(&attempt).Error; err != nil {
		respondErr(c, http.StatusNotFound, "result_not_found", "result not found")
		return
	}
	if !services.ResultsReleased(&attempt.Test, time.Now()) {
		// A live test keeps scores, ranks and answers back until the release time.
		at, _ := services.EarliestResults(&attempt.Test)
		if attempt.Test.ResultsAt != nil && attempt.Test.ResultsAt.After(at) {
			at = *attempt.Test.ResultsAt
		}
		hideScores(&attempt)
		c.JSON(http.StatusOK, gin.H{"pending": true, "results_at": at, "attempt": attempt})
		return
	}
	bd, err := h.ScoringKSvc.Breakdown(c.Request.Context(), attempt.ID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "internal", "failed to compute breakdown")
		return
	}
	out := gin.H{"attempt": attempt, "breakdown": bd}
	if cohort := h.cohortFor(c.Request.Context(), user, &attempt); cohort != nil {
		out["cohort"] = cohort
	}
	if attempt.Test.ModuleType == models.ModuleQBank && attempt.Test.Origin == models.OriginAuthored {
		out["qbank"] = h.qbankSummary(c.Request.Context(), user.ID, &attempt)
	}
	c.JSON(http.StatusOK, out)
}

// qbankSummary is what a solved QBank module's result adds: how many modules the student has solved in this subject,
// how many bookmarks they saved from this module, and how they did against other students (a share of peers they beat,
// shown only once enough students have solved it).
func (h *AttemptHandler) qbankSummary(ctx context.Context, userID uuid.UUID, a *models.StudentAttempt) gin.H {
	out := gin.H{}
	var solved, total int64
	if a.Test.SubjectID != nil {
		h.DB.WithContext(ctx).Raw(`SELECT count(*) FROM tests t WHERE t.module_type = 'qbank' AND t.origin = 'authored' AND t.status = 'published' AND t.subject_id = ? AND t.course_id = ?`, *a.Test.SubjectID, a.Test.CourseID).Scan(&total)
		h.DB.WithContext(ctx).Raw(`SELECT count(DISTINCT t.id) FROM tests t JOIN student_attempts sa ON sa.test_id = t.id AND sa.user_id = ? AND sa.status = 'submitted'
			WHERE t.module_type = 'qbank' AND t.origin = 'authored' AND t.status = 'published' AND t.subject_id = ? AND t.course_id = ?`, userID, *a.Test.SubjectID, a.Test.CourseID).Scan(&solved)
	}
	out["solved"], out["total"] = solved, total
	var marks int64
	h.DB.WithContext(ctx).Raw(`SELECT count(*) FROM bookmarks b JOIN attempt_answers aa ON aa.question_id = b.item_id AND aa.attempt_id = ? WHERE b.user_id = ? AND b.item_type = 'question'`, a.ID, userID).Scan(&marks)
	out["bookmarks"] = marks
	if a.Score != nil && a.TotalMarks != nil && *a.TotalMarks > 0 {
		var peers []float64
		h.DB.WithContext(ctx).Raw(`SELECT (sa.score * 100 / sa.total_marks)::float8 FROM student_attempts sa JOIN users u ON u.id = sa.user_id
			WHERE sa.test_id = ? AND sa.status = 'submitted' AND sa.user_id <> ? AND u.role = 'student' AND sa.total_marks > 0`, a.TestID, userID).Scan(&peers)
		if len(peers) >= settings.Default.Int("results.qbank_peers_min") {
			mine := *a.Score * 100 / *a.TotalMarks
			beat := 0
			for _, p := range peers {
				if p < mine {
					beat++
				}
			}
			out["peers"] = len(peers)
			out["better_than_pct"] = beat * 100 / len(peers)
		}
	}
	return out
}

// cohortFor places a Test Series result among the students whose official attempt counts: rank among N, the
// share of students you are ahead of once N is large enough for a percentile, and the average and best score.
// A practice attempt (a retake, or one taken after a live window closed) gets an estimated rank against that cohort.
func (h *AttemptHandler) cohortFor(ctx context.Context, user *models.User, a *models.StudentAttempt) gin.H {
	if a.Test.ModuleType != models.ModuleTestSeries || a.Score == nil {
		return nil
	}
	rows := examCohort(ctx, h.DB, &a.Test)
	if len(rows) == 0 {
		return nil
	}
	if a.Test.RankVisibility == models.RankSubscribers && h.Sub.Allow(ctx, user, true, a.Test.CourseID) != nil {
		return gin.H{"locked": true, "total": len(rows)}
	}
	total := int64(len(rows))
	rank := int64(rankIn(rows, *a.Score))
	var sum float64
	for _, r := range rows {
		sum += r.Score
	}
	out := gin.H{"rank": rank, "total": total, "estimated": !a.Official, "avg_score": sum / float64(total), "top_score": rows[0].Score}
	if total >= int64(settings.Default.Int("results.percentile_min")) {
		out["top_percent"] = (rank*100 + total - 1) / total
		out["percentile"] = float64(total-rank) * 100 / float64(total)
	}
	return out
}

// hideScores removes the numbers of a result that is not released yet.
func hideScores(a *models.StudentAttempt) {
	a.Score, a.TotalMarks, a.CorrectCount, a.WrongCount, a.UnattemptedCount = nil, nil, nil, nil, nil
}

type reviewItem struct {
	QuestionID       uuid.UUID             `json:"question_id"`
	Position         int                   `json:"position"`
	ContentFormat    string                `json:"content_format"`
	QuestionText     string                `json:"question_text"`
	OptionA          string                `json:"option_a"`
	OptionB          string                `json:"option_b"`
	OptionC          string                `json:"option_c"`
	OptionD          string                `json:"option_d"`
	CorrectOption    models.CorrectOption  `json:"correct_option"`
	Explanation      *string               `json:"explanation"`
	SelectedOption   *models.CorrectOption `json:"selected_option"`
	IsCorrect        *bool                 `json:"is_correct"`
	MarksAwarded     *float64              `json:"marks_awarded"`
	MarkedForReview  bool                  `json:"marked_for_review"`
	TimeSpentSeconds *int                  `json:"time_spent_seconds,omitempty"`
	Confidence       *string               `json:"confidence,omitempty"`
	QuestionMeta     reviewMeta            `json:"question_meta"`
	Bookmarked       bool                  `json:"bookmarked"`
	ReportedByMe     bool                  `json:"reported_by_me"`
	MyRating         *int                  `json:"my_rating,omitempty"`
	CohortCorrectPct *float64              `json:"cohort_correct_pct,omitempty"`
	OptionShares     map[string]int        `json:"option_shares,omitempty"` // percent of students who chose each option
	MyNote           *string               `json:"my_note,omitempty"`
}

type reviewMeta struct {
	SubjectID  *uuid.UUID `json:"subject_id,omitempty"`
	Subject    string     `json:"subject,omitempty"`
	ChapterID  *uuid.UUID `json:"chapter_id,omitempty"`
	Chapter    string     `json:"chapter,omitempty"`
	Difficulty *string    `json:"difficulty,omitempty"`
	NCERTClass *int       `json:"ncert_class,omitempty"`
	NCERTPage  *int       `json:"ncert_page,omitempty"`
	// Tags and References for the tag chip and the References block under the explanation.
	Tags       []string `json:"tags,omitempty"`
	RefBook    *string  `json:"ref_book,omitempty"`
	RefEdition *string  `json:"ref_edition,omitempty"`
	RefPages   *string  `json:"ref_pages,omitempty"`
}

// GetReview godoc
//
//	@Summary		Get attempt review
//	@Description	Per-question review for a submitted attempt, ordered by question position. `filter` = all|correct|wrong|unattempted|marked|bookmarked. Without `limit` all items are returned (backwards compatible); with `limit` + `cursor` (the last `position` seen) it paginates. Rich-text fields come with a resolved `media` map.
//	@Tags			Attempts
//	@Security		BearerAuth
//	@Produce		json
//	@Param			id		path		string	true	"Attempt UUID"
//	@Param			filter	query		string	false	"all|correct|wrong|unattempted|marked|bookmarked"
//	@Param			limit	query		int		false	"Page size"
//	@Param			cursor	query		int		false	"Last position from the previous page"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		404		{object}	errorResponse
//	@Router			/api/v1/attempts/{id}/review [get]
func (h *AttemptHandler) GetReview(c *gin.Context) {
	user := middleware.GetUser(c)
	attemptID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		respondErr(c, http.StatusBadRequest, "invalid_id", "invalid attempt id")
		return
	}
	ctx := c.Request.Context()

	var attempt models.StudentAttempt
	if err := h.DB.WithContext(ctx).Preload("Test").
		Where("id = ? AND user_id = ? AND status = ?", attemptID, user.ID, models.AttemptSubmitted).
		First(&attempt).Error; err != nil {
		respondErr(c, http.StatusNotFound, "attempt_not_found", "attempt not found or not submitted")
		return
	}
	if !services.ResultsReleased(&attempt.Test, time.Now()) {
		respondErr(c, http.StatusForbidden, "results_pending", "answers open when results are released")
		return
	}

	q := h.DB.WithContext(ctx).Table("attempt_answers aa").
		Select(`aa.question_id, aa.position, aa.selected_option, aa.is_correct, aa.marks_awarded,
			aa.marked_for_review, aa.time_spent_seconds, aa.confidence,
			q.content_format, q.question_text, q.option_a, q.option_b, q.option_c, q.option_d,
			q.correct_option, q.explanation, q.subject_id, q.chapter_id, q.difficulty, q.ncert_class, q.ncert_page, q.ref_book, q.ref_edition, q.ref_pages,
			s.name AS subject_name, ch.name AS chapter_name`).
		Joins("JOIN questions q ON q.id = aa.question_id").
		Joins("LEFT JOIN subjects s ON s.id = q.subject_id").
		Joins("LEFT JOIN chapters ch ON ch.id = q.chapter_id").
		Where("aa.attempt_id = ?", attemptID)

	if sid := c.Query("subject_id"); sid != "" {
		q = q.Where("q.subject_id = ?", sid)
	}
	// Tap-to-review from the result page's By chapter / By difficulty rows, and the Sure / Unsure / Guess filter.
	if v := c.Query("chapter_id"); v != "" {
		q = q.Where("q.chapter_id = ?", v)
	}
	if v := c.Query("difficulty"); v != "" {
		q = q.Where("lower(q.difficulty::text) = lower(?)", v)
	}
	if v := c.Query("confidence"); v != "" {
		var want []string
		for _, k := range strings.Split(v, ",") {
			if k = strings.TrimSpace(k); validate.OneOf(k, []string{"sure", "unsure", "guess"}) {
				want = append(want, k)
			}
		}
		if len(want) == 0 {
			respondErr(c, http.StatusBadRequest, "invalid_confidence", "confidence must be sure, unsure or guess")
			return
		}
		q = q.Where("aa.confidence IN ?", want)
	}
	switch c.DefaultQuery("filter", "all") {
	case "correct":
		q = q.Where("aa.is_correct IS TRUE")
	case "wrong":
		q = q.Where("aa.selected_option IS NOT NULL AND aa.is_correct IS NOT TRUE")
	case "unattempted":
		q = q.Where("aa.selected_option IS NULL")
	case "marked":
		q = q.Where("aa.marked_for_review IS TRUE")
	case "bookmarked":
		q = q.Where("EXISTS (SELECT 1 FROM bookmarks b WHERE b.user_id = ? AND b.item_type = 'question' AND b.item_id = aa.question_id)", user.ID)
	case "all":
	default:
		respondErr(c, http.StatusBadRequest, "invalid_filter", "filter must be all, correct, wrong, unattempted, marked or bookmarked")
		return
	}

	limit := 0
	if raw := c.Query("limit"); raw != "" {
		limit, _ = strconv.Atoi(raw)
		if limit < 1 {
			limit = 50
		}
		if limit > 200 {
			limit = 200
		}
		if cur, err := strconv.Atoi(c.Query("cursor")); err == nil {
			q = q.Where("aa.position > ?", cur)
		}
	}
	q = q.Order("aa.position ASC, aa.question_id ASC")
	if limit > 0 {
		q = q.Limit(limit + 1)
	} else {
		q = q.Limit(500)
	}

	var rows []struct {
		QuestionID       uuid.UUID
		Position         int
		SelectedOption   *models.CorrectOption
		IsCorrect        *bool
		MarksAwarded     *float64
		MarkedForReview  bool
		TimeSpentSeconds *int
		Confidence       *string
		ContentFormat    string
		QuestionText     string
		OptionA          string
		OptionB          string
		OptionC          string
		OptionD          string
		CorrectOption    models.CorrectOption
		Explanation      *string
		SubjectID        *uuid.UUID
		ChapterID        *uuid.UUID
		Difficulty       *string
		NCERTClass       *int
		NCERTPage        *int
		RefBook          *string
		RefEdition       *string
		RefPages         *string
		SubjectName      *string
		ChapterName      *string
	}
	if err := q.Scan(&rows).Error; err != nil {
		respondErr(c, http.StatusInternalServerError, "internal", "failed to load review")
		return
	}
	nextCursor := ""
	if limit > 0 && len(rows) > limit {
		rows = rows[:limit]
		nextCursor = strconv.Itoa(rows[len(rows)-1].Position)
	}

	ids := make([]uuid.UUID, len(rows))
	for i, r := range rows {
		ids[i] = r.QuestionID
	}
	bookmarked := idSet(h.DB, ctx, "SELECT item_id FROM bookmarks WHERE user_id = ? AND item_type = 'question' AND item_id IN ?", user.ID, ids)
	reported := idSet(h.DB, ctx, "SELECT item_id FROM content_reports WHERE reporter_id = ? AND item_type = 'question' AND item_id IN ?", user.ID, ids)
	myRatings := items.MyRatings(ctx, h.DB, user.ID, items.Question, ids)
	cohort := cohortCorrectPct(h.DB, ctx, ids)
	shares := optionShares(h.DB, ctx, ids)
	tagsBy := tagNames(h.DB, ctx, ids)
	notes := map[uuid.UUID]string{}
	if len(ids) > 0 {
		var ns []models.QuestionNote
		h.DB.WithContext(ctx).Where("user_id = ? AND question_id IN ?", user.ID, ids).Find(&ns)
		for _, n := range ns {
			notes[n.QuestionID] = n.Body
		}
	}

	reviewItems := make([]reviewItem, len(rows))
	mc := media.NewCollector()
	for i, r := range rows {
		it := reviewItem{
			QuestionID: r.QuestionID, Position: r.Position, ContentFormat: r.ContentFormat,
			QuestionText: r.QuestionText, OptionA: r.OptionA, OptionB: r.OptionB, OptionC: r.OptionC, OptionD: r.OptionD,
			CorrectOption: r.CorrectOption, Explanation: r.Explanation, SelectedOption: r.SelectedOption,
			IsCorrect: r.IsCorrect, MarksAwarded: r.MarksAwarded, MarkedForReview: r.MarkedForReview,
			TimeSpentSeconds: r.TimeSpentSeconds, Confidence: r.Confidence,
			Bookmarked: bookmarked[r.QuestionID], ReportedByMe: reported[r.QuestionID],
			QuestionMeta: reviewMeta{SubjectID: r.SubjectID, ChapterID: r.ChapterID, Difficulty: r.Difficulty, NCERTClass: r.NCERTClass, NCERTPage: r.NCERTPage, Tags: tagsBy[r.QuestionID], RefBook: r.RefBook, RefEdition: r.RefEdition, RefPages: r.RefPages},
		}
		if r.SubjectName != nil {
			it.QuestionMeta.Subject = *r.SubjectName
		}
		if r.ChapterName != nil {
			it.QuestionMeta.Chapter = *r.ChapterName
		}
		it.MyRating = items.Ptr(myRatings, r.QuestionID)
		if n, ok := notes[r.QuestionID]; ok {
			nn := n
			it.MyNote = &nn
		}
		if p, ok := cohort[r.QuestionID]; ok {
			pp := p
			it.CohortCorrectPct = &pp
		}
		it.OptionShares = shares[r.QuestionID]
		reviewItems[i] = it
		mc.Add(r.ContentFormat, &reviewItems[i].QuestionText, &reviewItems[i].OptionA, &reviewItems[i].OptionB, &reviewItems[i].OptionC, &reviewItems[i].OptionD, reviewItems[i].Explanation)
	}

	out := gin.H{
		"attempt_id": attemptID, "review": reviewItems, "next_cursor": nilIfEmpty(nextCursor),
		"media": media.NewService(h.DB).ResolveCollector(ctx, mc, media.URLTTL(testDuration(h.DB, ctx, attempt.TestID))),
	}
	// First page only: the review filter's choices for the WHOLE attempt (every subject in course order, and how
	// many answers were tagged Sure / Unsure / Guess), so long tests don't miss subjects not yet loaded.
	if c.Query("cursor") == "" {
		type facet struct {
			ID   uuid.UUID `json:"id"`
			Name string    `json:"name"`
		}
		subjects := []facet{}
		h.DB.WithContext(ctx).Raw(`SELECT DISTINCT s.id, s.name, s.order_index FROM attempt_answers aa
			JOIN questions q ON q.id = aa.question_id JOIN subjects s ON s.id = q.subject_id
			WHERE aa.attempt_id = ? ORDER BY s.order_index, s.name`, attemptID).Scan(&subjects)
		var conf []struct {
			Confidence string
			N          int
		}
		h.DB.WithContext(ctx).Raw(`SELECT aa.confidence, count(*) AS n FROM attempt_answers aa
			WHERE aa.attempt_id = ? AND aa.confidence IS NOT NULL AND aa.selected_option IS NOT NULL GROUP BY aa.confidence`, attemptID).Scan(&conf)
		counts := map[string]int{}
		for _, r := range conf {
			counts[r.Confidence] = r.N
		}
		out["facets"] = gin.H{"subjects": subjects, "confidence": counts}
	}
	c.JSON(http.StatusOK, out)
}

func nilIfEmpty(s string) interface{} {
	if s == "" {
		return nil
	}
	return s
}

// Takeover godoc
//
//	@Summary		Move an in-progress attempt to this device
//	@Description	An attempt is bound to the login session that started it. If it is open on another device, writes from this one fail with 409 `attempt_active_elsewhere` until this call moves it here.
//	@Tags			Attempts
//	@Security		BearerAuth
//	@Param			id	path	string	true	"Attempt UUID"
//	@Success		200	{object}	messageResponse
//	@Router			/api/v1/attempts/{id}/takeover [post]
func (h *AttemptHandler) Takeover(c *gin.Context) {
	user := middleware.GetUser(c)
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		respondErr(c, http.StatusBadRequest, "invalid_id", "invalid attempt id")
		return
	}
	if err := h.ScoringKSvc.Takeover(sessionCtx(c), user.ID, id); err != nil {
		respondService(c, err)
		return
	}
	c.JSON(http.StatusOK, messageResponse{Message: "attempt moved to this device"})
}

// DiscardAttempt throws away an attempt that is still in progress: its answers go and the test is as if never started.
// An official attempt inside a live exam window cannot be discarded; the student submits or lets the clock end it.
func (h *AttemptHandler) DiscardAttempt(c *gin.Context) {
	user := middleware.GetUser(c)
	ctx := c.Request.Context()
	var a models.StudentAttempt
	if h.DB.WithContext(ctx).Preload("Test").Where("id = ? AND user_id = ?", c.Param("id"), user.ID).First(&a).Error != nil {
		respondErr(c, http.StatusNotFound, "not_found", "attempt not found")
		return
	}
	if a.Status != models.AttemptInProgress {
		respondErr(c, http.StatusConflict, "not_in_progress", "only an attempt in progress can be discarded")
		return
	}
	if a.Test.Delivery == "live" && a.Official {
		respondErr(c, http.StatusConflict, "live_attempt", "a live exam attempt can't be discarded. Submit it instead")
		return
	}
	err := h.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("attempt_id = ?", a.ID).Delete(&models.AttemptAnswer{}).Error; err != nil {
			return err
		}
		return tx.Delete(&models.StudentAttempt{}, "id = ?", a.ID).Error
	})
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "internal", "could not discard")
		return
	}
	c.JSON(http.StatusOK, gin.H{"discarded": true})
}

// visibleOrOpened is visibleToUser, plus a custom module the student opened with its code.
func visibleOrOpened(db *gorm.DB, t *models.Test, userID uuid.UUID) bool {
	if visibleToUser(t, userID) {
		return true
	}
	if t.Origin != models.OriginGenerated || t.ShareCode == nil {
		return false
	}
	var n int64
	db.Model(&models.CustomModuleOpen{}).Where("user_id = ? AND test_id = ?", userID, t.ID).Count(&n)
	return n > 0
}

// openedByCode: a student may solve a friend's custom module once they opened it with its code.
func (h *AttemptHandler) openedByCode(userID uuid.UUID, t *models.Test) bool {
	if t.Origin != models.OriginGenerated || t.ShareCode == nil {
		return false
	}
	var n int64
	h.DB.Model(&models.CustomModuleOpen{}).Where("user_id = ? AND test_id = ?", userID, t.ID).Count(&n)
	return n > 0
}
