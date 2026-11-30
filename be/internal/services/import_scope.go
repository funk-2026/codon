package services

import (
	"encoding/json"

	"github.com/google/uuid"
)

// ImportScope is what the upload screen chose (CR6): every subject, some subjects, or some chapters of one subject.
// One CSV then covers the whole scope; each row is filed by its own Subject and Chapter, and rows outside the scope
// are skipped and listed.
type ImportScope struct {
	All        bool        `json:"all"`
	SubjectIDs []uuid.UUID `json:"subject_ids,omitempty"`
	ChapterIDs []uuid.UUID `json:"chapter_ids,omitempty"`
}

// Valid: exactly one way of choosing.
func (s ImportScope) Valid() bool {
	n := 0
	if s.All {
		n++
	}
	if len(s.SubjectIDs) > 0 {
		n++
	}
	if len(s.ChapterIDs) > 0 {
		n++
	}
	return n == 1
}

// Contains reports whether a row filed under this subject and chapter is inside the scope.
func (s ImportScope) Contains(subjectID, chapterID uuid.UUID) bool {
	switch {
	case s.All:
		return true
	case len(s.ChapterIDs) > 0:
		for _, id := range s.ChapterIDs {
			if id == chapterID {
				return true
			}
		}
	default:
		for _, id := range s.SubjectIDs {
			if id == subjectID {
				return true
			}
		}
	}
	return false
}

// ParseScope reads a stored scope; an empty one means every subject.
func ParseScope(raw []byte) ImportScope {
	var s ImportScope
	if len(raw) == 0 || json.Unmarshal(raw, &s) != nil || !s.Valid() {
		return ImportScope{All: true}
	}
	return s
}

// OutOfScopeMsg is the reason listed for a skipped row.
const OutOfScopeMsg = "outside the subjects or chapters chosen for this upload"
