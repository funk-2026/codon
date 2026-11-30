package models

import (
	"time"

	"github.com/google/uuid"
	"github.com/lib/pq"
)

// Content types an admin can switch off in Course Structure (hidden from students, never deleted).
const (
	SwitchQBank      = "qbank"
	SwitchVideos     = "videos"
	SwitchPulse      = "pulse"
	SwitchFlashcards = "flashcards"
)

var SwitchTypes = []string{SwitchQBank, SwitchVideos, SwitchPulse, SwitchFlashcards}

type Course struct {
	ID          uuid.UUID `gorm:"type:uuid;default:gen_random_uuid();primaryKey" json:"id"`
	Name        string    `gorm:"type:text;not null" json:"name"`
	Slug        string    `gorm:"type:text;uniqueIndex;not null" json:"slug"`
	Description *string   `gorm:"type:text" json:"description,omitempty"`
	IsActive    bool      `gorm:"not null" json:"is_active"`
	// Content created in this course is paid unless the author says otherwise.
	DefaultRequiresSubscription bool      `gorm:"not null;default:false" json:"-"`
	CreatedAt                   time.Time `json:"created_at"`
	UpdatedAt                   time.Time `json:"updated_at"`
}

type Subject struct {
	ID          uuid.UUID `gorm:"type:uuid;default:gen_random_uuid();primaryKey" json:"id"`
	CourseID    uuid.UUID `gorm:"type:uuid;not null;index" json:"course_id"`
	Course      Course    `gorm:"foreignKey:CourseID" json:"-"`
	Name        string    `gorm:"type:text;not null" json:"name"`
	Description string    `gorm:"type:text" json:"description,omitempty"`
	OrderIndex  int       `gorm:"not null;default:0" json:"order_index"`
	// ExpectedQuestions is the PM's own count of exam questions expected (shown in brackets in Schema).
	ExpectedQuestions *int `json:"expected_questions"`
	// HiddenTypes are the content types switched off for the whole subject.
	HiddenTypes pq.StringArray `gorm:"type:text[];not null;default:'{}'" json:"hidden_types"`
	// IconMediaID is the round icon on the Video and QBank tabs (a structure_icon upload).
	IconMediaID *uuid.UUID `gorm:"type:uuid" json:"icon_media_id,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at"`
}

type Chapter struct {
	ID          uuid.UUID `gorm:"type:uuid;default:gen_random_uuid();primaryKey" json:"id"`
	SubjectID   uuid.UUID `gorm:"type:uuid;not null;index" json:"subject_id"`
	Subject     Subject   `gorm:"foreignKey:SubjectID" json:"-"`
	Name        string    `gorm:"type:text;not null" json:"name"`
	Description string    `gorm:"type:text" json:"description,omitempty"`
	OrderIndex  int       `gorm:"not null;default:0" json:"order_index"`
	// CoverMediaID is the image shown as the thumbnail of the chapter's lectures and as the poster of their players.
	CoverMediaID      *uuid.UUID `gorm:"type:uuid" json:"cover_media_id,omitempty"`
	ExpectedQuestions *int       `json:"expected_questions"`
	// HiddenTypes are the content types switched off for this chapter only.
	HiddenTypes pq.StringArray `gorm:"type:text[];not null;default:'{}'" json:"hidden_types"`
	// IconMediaID is the chapter's round icon (a structure_icon upload).
	IconMediaID *uuid.UUID `gorm:"type:uuid" json:"icon_media_id,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at"`
}

type Topic struct {
	ID         uuid.UUID `gorm:"type:uuid;default:gen_random_uuid();primaryKey" json:"id"`
	ChapterID  uuid.UUID `gorm:"type:uuid;not null;index" json:"chapter_id"`
	Name       string    `gorm:"type:text;not null" json:"name"`
	OrderIndex int       `gorm:"not null;default:0" json:"order_index"`
	// ExpectedQuestions: see Subject.
	ExpectedQuestions *int      `json:"expected_questions"`
	CreatedAt         time.Time `json:"created_at"`
}

type Tag struct {
	ID        uuid.UUID  `gorm:"type:uuid;default:gen_random_uuid();primaryKey" json:"id"`
	Slug      string     `gorm:"type:text;uniqueIndex;not null" json:"slug"`
	Label     string     `gorm:"type:text;not null" json:"label"`
	AliasOf   *uuid.UUID `gorm:"type:uuid" json:"alias_of,omitempty"`
	CreatedAt time.Time  `json:"created_at"`
}
