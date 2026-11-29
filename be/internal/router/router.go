// Package router registers the assessment / custom-test / rich-content API
// routes. It is separate from cmd/api so integration tests can mount exactly
// the same routes the server serves.
package router

import (
	"codon-backend/internal/generation"
	"codon-backend/internal/handlers"
	"codon-backend/internal/middleware"
	"codon-backend/internal/models"
	"codon-backend/internal/services"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// Deps are the collaborators the routes need.
type Deps struct {
	DB      *gorm.DB
	Auth    gin.HandlerFunc
	SubSvc  *services.SubscriptionService
	Scoring *services.ScoringService

	Tests     *handlers.TestHandler
	Attempts  *handlers.AttemptHandler
	Media     *handlers.MediaHandler
	TQ        *handlers.TeacherQuestionHandler
	Taxonomy  *handlers.TaxonomyHandler
	AppConfig *handlers.AppConfigHandler
	Bookmarks *handlers.BookmarkHandler
	Reports   *handlers.ReportHandler
	Corrs     *handlers.CorrectionHandler
	Ratings   *handlers.RatingHandler
	Custom    *handlers.CustomTestHandler
	Analytics *handlers.AnalyticsHandler
	Hacks     *handlers.BrainHackHandler
	Cards     *handlers.FlashcardHandler
	Extras    *handlers.ExtrasHandler
	TE        *handlers.TeacherExtrasHandler
	Exams     *handlers.ExamHandler
	Reference *handlers.ReferenceHandler
	QBank     *handlers.QBankHandler
	Study     *handlers.StudyHandler
	Curr      *handlers.CurriculumHandler
	Boards    *handlers.BoardPaperHandler
	Extra     []func(api *gin.RouterGroup, d *Deps) // later milestones plug in here
}

// NewDeps builds all handlers from a DB and the shared services.
func NewDeps(db *gorm.DB, auth gin.HandlerFunc, sub *services.SubscriptionService, scoring *services.ScoringService) *Deps {
	eng := generation.NewEngine(db, sub)
	an := handlers.NewAnalyticsHandler(db, eng)
	return &Deps{
		Extras:    handlers.NewExtrasHandler(db, sub, eng, an),
		TE:        handlers.NewTeacherExtrasHandler(db, services.NewReviewService(db)),
		Exams:     handlers.NewExamHandler(db, sub),
		Reference: handlers.NewReferenceHandler(db),
		QBank:     handlers.NewQBankHandler(db, sub),
		Study:     handlers.NewStudyHandler(db),
		Curr:      handlers.NewCurriculumHandler(db),
		Boards:    handlers.NewBoardPaperHandler(db),
		DB:        db, Auth: auth, SubSvc: sub, Scoring: scoring,
		Tests: handlers.NewTestHandler(db), Attempts: handlers.NewAttemptHandler(db, scoring, sub),
		Media: handlers.NewMediaHandler(db), TQ: handlers.NewTeacherQuestionHandler(db),
		Taxonomy: handlers.NewTaxonomyHandler(db), AppConfig: handlers.NewAppConfigHandler(db),
		Bookmarks: handlers.NewBookmarkHandler(db), Reports: handlers.NewReportHandler(db),
		Corrs: handlers.NewCorrectionHandler(db), Ratings: handlers.NewRatingHandler(db),
		Custom: handlers.NewCustomTestHandler(db, eng), Analytics: an, Hacks: handlers.NewBrainHackHandler(db), Cards: handlers.NewFlashcardHandler(db, sub),
	}
}

// Register mounts every route owned by this package on api (/api/v1).
func Register(api *gin.RouterGroup, d *Deps) {
	auth := d.Auth

	api.GET("/app-config", auth, d.AppConfig.Get)
	api.GET("/public-config", d.AppConfig.Public)

	// Media pipeline (validated image uploads for rich content)
	api.POST("/media/presign", auth, d.Media.Presign)
	api.POST("/media/:id/complete", auth, d.Media.Complete)
	api.GET("/media/:id", auth, d.Media.Get)

	// Taxonomy lookups
	api.GET("/tags", auth, d.Taxonomy.ListTags)
	api.GET("/courses/:id/topics", auth, d.Taxonomy.ListTopics)

	// ── Bookmarks / reports / ratings (students; admins allowed by RequireRole) ──
	me := api.Group("/me").Use(auth)
	{
		me.GET("/bookmark-collections", d.Bookmarks.ListCollections)
		me.PUT("/bookmarks", d.Bookmarks.Put)
		me.GET("/bookmarks", d.Bookmarks.List)
		me.GET("/bookmarks/ids", d.Bookmarks.IDs)
		me.GET("/bookmarks/summary", d.Bookmarks.Summary)
		me.POST("/bookmarks/questions/:id/check", d.Bookmarks.CheckQuestion)
		me.DELETE("/bookmarks/:item_type/:item_id", d.Bookmarks.Delete)
		me.GET("/reports", d.Reports.Mine)
		me.GET("/video-notes", d.Extras.ListVideoNotes)
		me.POST("/video-notes", d.Extras.CreateVideoNote)
		me.PATCH("/video-notes/:id", d.Extras.UpdateVideoNote)
		me.DELETE("/video-notes/:id", d.Extras.DeleteVideoNote)
		me.POST("/push-tokens", d.Extras.RegisterPushToken)
		me.DELETE("/push-tokens/:token", d.Extras.DeletePushToken)
		me.GET("/notification-preferences", d.Extras.GetPrefs)
		me.PUT("/notification-preferences", d.Extras.PutPrefs)
		me.GET("/notifications", d.Extras.ListNotifications)
		me.POST("/notifications/read", d.Extras.MarkRead)
		me.GET("/analytics/mastery", d.Analytics.Mastery)
		me.GET("/analytics/coverage", d.Analytics.Coverage)
		me.GET("/analytics/weak-areas", d.Analytics.WeakAreas)
		me.GET("/analytics/trend", d.Analytics.Trend)
		me.GET("/recommendations", d.Analytics.Recommendations)
		me.GET("/question-notes", d.Analytics.ListNotes)
		me.PUT("/question-notes/:question_id", d.Analytics.PutNote)
		me.DELETE("/question-notes/:question_id", d.Analytics.DeleteNote)
	}
	api.POST("/reports", auth, d.Reports.Create)
	api.PUT("/ratings", auth, d.Ratings.Put)
	api.DELETE("/ratings/:item_type/:item_id", auth, d.Ratings.Delete)

	api.GET("/home/updates", auth, d.Extras.HomeUpdates)
	api.GET("/home/message", auth, d.Extras.HomeMessage)
	api.GET("/qbank/overview", auth, d.QBank.Overview)
	api.GET("/pulse", auth, d.Study.PulseList)
	api.POST("/pulse/:id/read", auth, d.Study.PulseRead)
	api.GET("/me/pulse/reads", auth, d.Study.MyPulseReads)
	api.GET("/me/flashcards/activity", auth, d.Study.MyFlashcardActivity)
	api.GET("/schema", auth, d.Study.SchemaOverview)
	api.GET("/schema/topics/:id", auth, d.Study.SchemaTopicDetail)
	api.PUT("/schema/topics/:id/status", auth, d.Study.SetSchemaStatus)
	api.GET("/me/schema/completions", auth, d.Study.MySchemaCompletions)
	api.GET("/reference-docs", auth, d.Reference.List)
	api.GET("/reference-docs/:id", auth, d.Reference.Get)
	api.GET("/faculty", auth, d.Reference.Faculty)
	api.GET("/board-papers", auth, d.Boards.StudentBoards)
	api.GET("/board-papers/subjects/:id", auth, d.Boards.StudentPapers)
	api.GET("/explore", auth, d.Extras.Explore)

	// ── Custom tests (student; behind the custom_test.enabled flag) ──
	ct := api.Group("/custom-tests").Use(auth).Use(middleware.RequireRole(models.RoleStudent, models.RoleAdmin)).Use(handlers.RequireFlag("custom_test.enabled"))
	{
		ct.GET("/builder-config", d.Custom.BuilderConfig)
		ct.POST("/open", d.Custom.OpenByCode)
		ct.GET("/challenges", d.Custom.Challenges)
		ct.GET("/:id/board", d.Custom.Board)
		ct.POST("/share", d.Custom.ShareBlueprint)
		ct.GET("/shared/:code", d.Custom.GetShared)
		ct.POST("/count", d.Custom.Count)
		ct.POST("", d.Custom.Generate)
		ct.GET("", d.Custom.List)
		ct.GET("/templates", d.Custom.ListTemplates)
		ct.POST("/templates", d.Custom.CreateTemplate)
		ct.PATCH("/templates/:id", d.Custom.UpdateTemplate)
		ct.DELETE("/templates/:id", d.Custom.DeleteTemplate)
		ct.POST("/from-attempt/:attempt_id", d.Custom.FromAttempt)
		ct.GET("/:id", d.Custom.Get)
		ct.PATCH("/:id", d.Custom.Rename)
		ct.DELETE("/:id", d.Custom.Delete)
		ct.POST("/:id/regenerate", d.Custom.Regenerate)
	}

	// ── Brain hacks (student read) ──
	bh := api.Group("/brain-hacks").Use(auth).Use(middleware.RequireRole(models.RoleStudent, models.RoleAdmin))
	{
		bh.GET("", d.Hacks.StudentList)
		bh.GET("/categories", d.Hacks.Categories)
		bh.GET("/:id", d.Hacks.StudentGet)
	}

	// ── Flashcards (student) ──
	fc := api.Group("/flashcards").Use(auth).Use(middleware.RequireRole(models.RoleStudent, models.RoleAdmin))
	{
		fc.GET("/decks", d.Cards.StudentDecks)
		fc.GET("/decks/:id/cards", d.Cards.StudentDeckCards)
		fc.GET("/decks/:id/study", d.Cards.Study)
		fc.GET("/quick", d.Cards.Quick)
		fc.POST("/cards/:id/review", d.Cards.Review)
	}

	// ── Tests (student) ──
	tests := api.Group("/tests").Use(auth).Use(middleware.RequireRole(models.RoleStudent, models.RoleAdmin))
	{
		tests.GET("", d.Tests.ListTests)
		tests.GET("/:id", d.Tests.GetTest)
		tests.POST("/:id/attempts", d.Attempts.StartAttempt)
		tests.GET("/:id/questions", d.Tests.GetQuestions)
		tests.POST("/:id/register", d.Exams.Register)
		tests.DELETE("/:id/register", d.Exams.Unregister)
		tests.GET("/:id/leaderboard", d.Exams.Leaderboard)
	}

	// ── Attempts (student) ──
	exams := api.Group("/exams").Use(auth).Use(middleware.RequireRole(models.RoleStudent, models.RoleAdmin))
	{
		exams.GET("", d.Exams.Exams)
		exams.GET("/grand-analysis", d.Exams.GrandAnalysis)
	}
	adminExams := api.Group("/admin/exams").Use(auth).Use(middleware.RequireRole(models.RoleAdmin))
	{
		adminExams.GET("", d.Exams.AdminExams)
		adminExams.POST("/:id/extend", d.Exams.ExtendExam)
		adminExams.POST("/:id/results-at", d.Exams.SetResultsAt)
		adminExams.POST("/:id/rescore", d.Exams.RescoreExam)
	}
	// CR7: the Test Series screen's test list, Edit and Delete (admin only).
	seriesTests := api.Group("/admin/series-tests").Use(auth).Use(middleware.RequireRole(models.RoleAdmin))
	{
		seriesTests.GET("", d.Exams.AdminSeriesTests)
		seriesTests.PATCH("/:id", d.Exams.AdminUpdateSeriesTest)
		seriesTests.DELETE("/:id", d.Exams.AdminDeleteSeriesTest)
	}

	attempts := api.Group("/attempts").Use(auth).Use(middleware.RequireRole(models.RoleStudent, models.RoleAdmin))
	{
		attempts.PUT("/:id/answers", d.Attempts.BatchUpsertAnswers)
		attempts.PUT("/:id/answers/:question_id", d.Attempts.UpsertAnswer)
		attempts.POST("/:id/answers/:question_id/reveal", d.Attempts.RevealAnswer)
		attempts.POST("/:id/takeover", d.Attempts.Takeover)
		attempts.POST("/:id/submit", d.Attempts.SubmitAttempt)
		attempts.POST("/:id/discard", d.Attempts.DiscardAttempt)
		attempts.GET("/:id/result", d.Attempts.GetResult)
		attempts.GET("/:id/review", d.Attempts.GetReview)
		attempts.GET("/:id/analysis", d.Exams.Analysis)
		attempts.POST("/:id/leave", d.Exams.Leave)
	}

	// ── Teacher: tests, questions, imports, media, taxonomy ──
	teacher := api.Group("/teacher").Use(auth).Use(middleware.RequireRole(models.RoleTeacher, models.RoleAdmin))
	{
		teacher.POST("/tests", d.Tests.CreateTest)
		teacher.PATCH("/tests/:id", d.Tests.UpdateTest)
		teacher.POST("/tests/:id/questions", d.Tests.AddQuestion)
		teacher.PATCH("/questions/:id", d.Tests.UpdateQuestion)
		teacher.DELETE("/questions/:id", d.Tests.DeleteQuestion)
		teacher.POST("/tests/:id/csv-import", d.Tests.CSVImport)
		teacher.POST("/qbank/import", d.Tests.ScopedQBankImport)
		teacher.POST("/csv-imports/:id/commit", d.Tests.CommitCSVImport)
		teacher.GET("/csv-imports/:id", d.Tests.GetCSVImport)
		teacher.GET("/csv-template", d.Tests.CSVTemplate)
		teacher.GET("/pulse", d.Study.TeacherPulseList)
		teacher.POST("/pulse", d.Study.TeacherPulseCreate)
		teacher.PATCH("/pulse/:id", d.Study.TeacherPulseUpdate)
		teacher.DELETE("/pulse/:id", d.Study.TeacherPulseDelete)
		teacher.POST("/pulse/:id/move", d.Study.TeacherPulseMove)
		teacher.POST("/pulse/import", d.Study.TeacherPulseImport)
		teacher.POST("/flashcards/import", d.Cards.ImportCards)
		teacher.PUT("/structure/:kind/:id/expected", d.Curr.SetExpected)
		teacher.PUT("/structure/:kind/:id/icon", d.Curr.SetIcon)
		teacher.POST("/schema/import", d.Study.AdminSchemaImport)
		teacher.GET("/schema/topics", d.Study.ManageSchemaList)
		teacher.POST("/schema/topics", d.Study.ManageSchemaCreate)
		teacher.PATCH("/schema/topics/:id", d.Study.ManageSchemaUpdate)
		teacher.DELETE("/schema/topics/:id", d.Study.ManageSchemaDelete)
		teacher.PUT("/schema/topics/:id/years", d.Study.ManageSchemaYears)
		teacher.POST("/tests/:id/submit-for-review", d.Tests.SubmitForReview)
		teacher.GET("/tests", d.Tests.ListTeacherTests)
		teacher.GET("/tests/:id", d.Tests.TeacherGetTest)
		teacher.POST("/tests/:id/publish", d.Tests.PublishTest)
		teacher.DELETE("/tests/:id", d.Tests.DeleteTest)

		teacher.GET("/questions", d.TQ.ListQuestions)
		teacher.POST("/questions/bulk-update", d.TQ.BulkUpdate)
		teacher.POST("/questions/check-duplicate", d.TQ.CheckDuplicate)
		teacher.GET("/questions/completeness", d.TQ.Completeness)

		teacher.GET("/media", d.Media.List)
		teacher.PATCH("/media/:id", d.Media.Update)
		teacher.DELETE("/media/:id", d.Media.Delete)

		teacher.POST("/chapters/:chapter_id/topics", d.Taxonomy.CreateTopic)

		teacher.POST("/flashcard-decks", d.Cards.CreateDeck)
		teacher.GET("/flashcard-decks", d.Cards.TeacherDecks)
		teacher.GET("/flashcard-decks/:id", d.Cards.TeacherDeck)
		teacher.PATCH("/flashcard-decks/:id", d.Cards.UpdateDeck)
		teacher.DELETE("/flashcard-decks/:id", d.Cards.DeleteDeck)
		teacher.POST("/flashcard-decks/:id/cards", d.Cards.AddCard)
		teacher.POST("/flashcard-decks/:id/cards/bulk", d.Cards.BulkAddCards)
		teacher.POST("/flashcard-decks/:id/reorder", d.Cards.ReorderCards)
		teacher.POST("/flashcard-decks/:id/submit-for-review", d.Cards.SubmitDeck)
		teacher.POST("/flashcard-decks/:id/publish", d.Cards.PublishDeck)
		teacher.PATCH("/flashcards/:id", d.Cards.UpdateCard)
		teacher.DELETE("/flashcards/:id", d.Cards.DeleteCard)
		teacher.POST("/brain-hacks", d.Hacks.Create)
		teacher.GET("/brain-hacks", d.Hacks.TeacherList)
		teacher.GET("/brain-hacks/:id", d.Hacks.TeacherGet)
		teacher.PATCH("/brain-hacks/:id", d.Hacks.Update)
		teacher.POST("/brain-hacks/:id/submit-for-review", d.Hacks.Submit)
		teacher.POST("/brain-hacks/:id/publish", d.Hacks.Publish)
		teacher.DELETE("/brain-hacks/:id", d.Hacks.Delete)
		teacher.POST("/brain-hacks/:id/move", d.Hacks.Move)
		teacher.POST("/questions/:id/corrections", d.Corrs.Submit)
		teacher.GET("/questions/:id/stats", d.Analytics.QuestionStats)
		teacher.GET("/inventory", d.Analytics.Inventory)
		// Author tools: scheduling, review turnaround, clone, hand-over, deleting lessons, impact.
		teacher.POST("/tests/:id/schedule", d.TE.ScheduleTest)
		teacher.POST("/content/:id/schedule", d.TE.ScheduleContent)
		teacher.POST("/brain-hacks/:id/schedule", d.TE.ScheduleHack)
		teacher.POST("/flashcard-decks/:id/schedule", d.TE.ScheduleDeck)
		teacher.GET("/review-stats", d.TE.ReviewStats)
		teacher.GET("/series", d.Exams.ListSeries)
		teacher.POST("/series", d.Exams.CreateSeries)
		teacher.PATCH("/series/:id", d.Exams.RenameSeries)
		teacher.DELETE("/series/:id", d.Exams.DeleteSeries)
		teacher.DELETE("/content/:id", d.TE.DeleteContent)
		teacher.POST("/tests/:id/clone", d.TE.CloneTest)
		teacher.POST("/tests/:id/transfer", d.TE.TransferTest)
		teacher.POST("/content/:id/transfer", d.TE.TransferContent)
		teacher.GET("/tests/:id/stats", d.TE.TestStats)
		teacher.GET("/content/:id/stats", d.TE.ContentStats)
		teacher.GET("/impact", d.TE.Impact)
		teacher.GET("/corrections", d.Corrs.Mine)
		teacher.GET("/reports", d.Reports.TeacherInbox)
		teacher.POST("/reports/:id/resolve", d.Reports.Resolve)
	}

	// ── Admin: settings + taxonomy ──
	admin := api.Group("/admin").Use(auth).Use(middleware.RequireRole(models.RoleAdmin))
	{
		admin.GET("/tests", d.Tests.AdminListTests)
		admin.GET("/tests/:id", d.Tests.AdminGetTest)
		admin.POST("/tests/:id/approve", d.Tests.AdminApproveTest)
		admin.POST("/tests/:id/reject", d.Tests.AdminRejectTest)
		admin.POST("/schema/import", d.Study.AdminSchemaImport)
		admin.GET("/reference-docs", d.Reference.AdminList)
		admin.POST("/reference-docs", d.Reference.AdminCreate)
		admin.PATCH("/reference-docs/:id", d.Reference.AdminUpdate)
		admin.DELETE("/reference-docs/:id", d.Reference.AdminDelete)
		admin.GET("/faculty", d.Reference.AdminFaculty)
		admin.POST("/faculty", d.Reference.AdminAddFaculty)
		admin.PATCH("/faculty/:id", d.Reference.AdminUpdateFaculty)
		admin.DELETE("/faculty/:id", d.Reference.AdminDeleteFaculty)
		admin.GET("/home-message", d.Extras.AdminHomeMessage)
		admin.PUT("/home-message", d.Extras.AdminSetHomeMessage)
		admin.GET("/home-updates", d.Extras.AdminListHome)
		admin.POST("/home-updates", d.Extras.AdminCreateHome)
		admin.PATCH("/home-updates/:id", d.Extras.AdminUpdateHome)
		admin.DELETE("/home-updates/:id", d.Extras.AdminDeleteHome)
		admin.GET("/flashcard-decks", d.Cards.AdminDecks)
		admin.GET("/flashcard-decks/:id", d.Cards.AdminDeck)
		admin.POST("/flashcard-decks/:id/approve", d.Cards.AdminApproveDeck)
		admin.POST("/flashcard-decks/:id/reject", d.Cards.AdminRejectDeck)
		admin.GET("/brain-hacks", d.Hacks.AdminList)
		admin.GET("/brain-hacks/:id", d.Hacks.AdminGet)
		admin.POST("/brain-hacks/:id/approve", d.Hacks.Approve)
		admin.POST("/brain-hacks/:id/reject", d.Hacks.Reject)
		admin.GET("/pool-health", d.Analytics.PoolHealth)
		admin.POST("/users/:id/purge-personal-data", d.Analytics.PurgePersonalData)
		admin.GET("/reports", d.Reports.AdminQueue)
		admin.POST("/reports/:id/resolve", d.Reports.Resolve)
		admin.POST("/reports/:id/dismiss", d.Reports.AdminDismiss)
		admin.POST("/reports/:id/reassign", d.Reports.AdminReassign)
		admin.GET("/corrections", d.Corrs.AdminQueue)
		admin.POST("/corrections/:id/approve", d.Corrs.Approve)
		admin.POST("/corrections/:id/reject", d.Corrs.Reject)
		admin.GET("/bookmark-collections", d.Bookmarks.AdminListCollections)
		admin.PATCH("/bookmark-collections/:id", d.Bookmarks.AdminPatchCollection)
		admin.GET("/custom-test/presets", d.Custom.AdminListPresets)
		admin.POST("/custom-test/presets", d.Custom.AdminCreatePreset)
		admin.PATCH("/custom-test/presets/:id", d.Custom.AdminUpdatePreset)
		admin.DELETE("/custom-test/presets/:id", d.Custom.AdminDeletePreset)
		admin.GET("/custom-test/metrics", d.Custom.AdminMetrics)
		admin.GET("/settings/custom-test", d.AppConfig.GetSettings)
		admin.PATCH("/settings/custom-test", d.AppConfig.PatchSettings)
		admin.PATCH("/topics/:id", d.Taxonomy.UpdateTopic)
		admin.DELETE("/topics/:id", d.Curr.DeleteTopic)
		admin.GET("/structure/:kind/:id/usage", d.Curr.StructureUsage)
		admin.POST("/structure/move", d.Curr.MoveNode)
		admin.PUT("/structure/:kind/:id/switches", d.Curr.SetSwitch)
		admin.POST("/structure/import", d.Curr.ImportStructure)
		admin.GET("/chapters/:id/contents", d.Curr.ChapterContents)
		admin.GET("/board-papers/boards", d.Boards.AdminBoards)
		admin.POST("/board-papers/boards", d.Boards.AdminCreateBoard)
		admin.PATCH("/board-papers/boards/:id", d.Boards.AdminUpdateBoard)
		admin.DELETE("/board-papers/boards/:id", d.Boards.AdminDeleteBoard)
		admin.POST("/board-papers/boards/:id/subjects", d.Boards.AdminCreateSubject)
		admin.PATCH("/board-papers/subjects/:id", d.Boards.AdminUpdateSubject)
		admin.DELETE("/board-papers/subjects/:id", d.Boards.AdminDeleteSubject)
		admin.POST("/board-papers/subjects/:id/papers", d.Boards.AdminAddPapers)
		admin.POST("/board-papers/move", d.Boards.AdminMove)
		admin.GET("/tags", d.Taxonomy.AdminListTags)
		admin.PATCH("/tags/:id", d.Taxonomy.RenameTag)
		admin.POST("/tags/:id/merge", d.Taxonomy.MergeTag)
		admin.DELETE("/tags/:id", d.Taxonomy.DeleteTag)
	}

	for _, extra := range d.Extra {
		extra(api, d)
	}
}
