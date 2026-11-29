package services

import (
	"fmt"
	"strings"

	"codon-backend/internal/models"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// scopedModule is one line of a scoped QBank import's report: which module a chapter's rows went into.
type scopedModule struct {
	TestID   uuid.UUID `json:"test_id"`
	Title    string    `json:"title"`
	Subject  string    `json:"subject"`
	Chapter  string    `json:"chapter"`
	Rows     int       `json:"rows"`
	Created  bool      `json:"created"`            // a new module was (or, when validating, will be) made
	Status   string    `json:"status"`             // draft or published after the import
	Existing string    `json:"existing,omitempty"` // why a new draft was made next to a live module
}

// route files a row: Subject and Chapter must exist in the course and fall inside the chosen scope, otherwise the row
// is skipped and listed. On success e.test is the chapter's module.
func (e *importEnv) route(rowNum int, row []string) bool {
	subName, chName := strings.TrimSpace(e.get(row, "subject")), strings.TrimSpace(e.get(row, "chapter"))
	if subName == "" || chName == "" {
		e.fail(rowNum, "chapter", CodeMissingField, "subject and chapter are needed to file the row", row)
		return false
	}
	sub, ok := e.subjects[strings.ToLower(subName)]
	if !ok {
		e.fail(rowNum, "subject", CodeUnknownSubject, "subject not found in this course: "+subName, row)
		return false
	}
	ch, ok := e.chapters[strings.ToLower(chName)+"|"+sub.ID.String()]
	if !ok {
		e.fail(rowNum, "chapter", CodeUnknownChapter, fmt.Sprintf("chapter not found in %s: %s", sub.Name, chName), row)
		return false
	}
	if !e.scope.Contains(sub.ID, ch.ID) {
		e.fail(rowNum, "chapter", CodeOutOfScope, fmt.Sprintf("%s › %s is %s", sub.Name, ch.Name, OutOfScopeMsg), row)
		return false
	}
	t, err := e.targetFor(sub, ch)
	if err != nil {
		e.fail(rowNum, "chapter", CodeDBError, err.Error(), row)
		return false
	}
	e.test = t
	return true
}

// targetFor picks the chapter's QBank module once per import:
//   - an admin adds to the chapter's newest module, live or not;
//   - a teacher adds to their own draft (or rejected) module; next to a live one they get a new draft;
//   - with no module yet, one is made (an admin's goes live when the import finishes).
//
// Validating never creates anything: a module that would be made is a placeholder.
func (e *importEnv) targetFor(sub models.Subject, ch models.Chapter) (*models.Test, error) {
	if t, ok := e.targets[ch.ID]; ok {
		return t, nil
	}
	db := e.s.DB.WithContext(e.ctx)
	admin := e.teacher.Role == models.RoleAdmin
	base := db.Where("chapter_id = ? AND module_type = ? AND origin = ? AND archived_at IS NULL", ch.ID, models.ModuleQBank, models.OriginAuthored)
	var found models.Test
	var err error
	if admin {
		err = base.Order("created_at DESC").First(&found).Error
	} else {
		err = base.Where("created_by = ? AND status IN ?", e.teacher.ID, []models.ContentStatus{models.StatusDraft, models.StatusRejected}).Order("created_at DESC").First(&found).Error
	}
	line := &scopedModule{Subject: sub.Name, Chapter: ch.Name}
	if err == nil {
		line.TestID, line.Title, line.Status = found.ID, found.Title, string(found.Status)
		e.targets[ch.ID], e.touched[found.ID] = &found, line
		e.sum.Modules = append(e.sum.Modules, line)
		return &found, nil
	}
	title := ch.Name
	if !admin {
		var live int64
		db.Model(&models.Test{}).Where("chapter_id = ? AND module_type = ? AND origin = ? AND archived_at IS NULL AND status NOT IN ?",
			ch.ID, models.ModuleQBank, models.OriginAuthored, []models.ContentStatus{models.StatusDraft, models.StatusRejected}).Count(&live)
		if live > 0 {
			title = ch.Name + " · new questions"
			line.Existing = "This chapter's QBank is live, so the new questions are in a separate draft for review."
		}
	}
	subID, chID := sub.ID, ch.ID
	t := models.Test{
		Title: title, CourseID: e.base.CourseID, ModuleType: models.ModuleQBank, SubjectID: &subID, ChapterID: &chID,
		MarksPerCorrect: 4, MarksPerWrong: -1, CreatedBy: e.teacher.ID, Status: models.StatusDraft, Origin: models.OriginAuthored,
	}
	if e.batch.Mode == ImportModeValidate {
		t.ID = uuid.New() // placeholder; nothing is created while validating
	} else {
		var course models.Course
		if db.First(&course, "id = ?", t.CourseID).Error == nil {
			t.RequiresSubscription = course.DefaultRequiresSubscription
		}
		if err := db.Create(&t).Error; err != nil {
			return nil, fmt.Errorf("couldn't create the QBank module for %s", ch.Name)
		}
	}
	line.TestID, line.Title, line.Created, line.Status = t.ID, t.Title, true, string(models.StatusDraft)
	e.targets[ch.ID], e.touched[t.ID] = &t, line
	e.sum.Modules = append(e.sum.Modules, line)
	return &t, nil
}

// finishScoped recounts every module that received questions and, for an admin, puts newly made modules live.
func (e *importEnv) finishScoped() {
	if e.batch.Mode != ImportModeCommit {
		return
	}
	db := e.s.DB.WithContext(e.ctx)
	for id, line := range e.touched {
		if line.Rows == 0 {
			if line.Created {
				db.Where("id = ? AND total_questions = 0", id).Delete(&models.Test{}) // nothing landed in it
			}
			continue
		}
		db.Model(&models.Test{}).Where("id = ?", id).
			UpdateColumn("total_questions", gorm.Expr("(SELECT count(*) FROM test_questions WHERE test_id = ?)", id))
		if line.Created && e.teacher.Role == models.RoleAdmin {
			db.Model(&models.Test{}).Where("id = ?", id).Update("status", models.StatusPublished)
			line.Status = string(models.StatusPublished)
		}
	}
}
