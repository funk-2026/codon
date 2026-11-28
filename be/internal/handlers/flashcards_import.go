package handlers

import (
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"codon-backend/internal/media"
	"codon-backend/internal/middleware"
	"codon-backend/internal/models"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

type cardImportRow struct {
	Subject string  `json:"subject"`
	Chapter string  `json:"chapter"`
	Topic   string  `json:"topic"`
	Front   string  `json:"front"`
	Back    string  `json:"back"`
	MediaID *string `json:"media_id"` // a flashcard_image shown under the back text
}

// ImportCards godoc
//
//	@Summary		Import flashcards from the CSV (Course, Subject, Chapter, Topic, Front, Back, Back image)
//	@Description	Cards are grouped into one deck per chapter and topic (named after the topic, or the chapter when there is no topic). Subject, chapter and topic must be in Course Structure. An admin's import is published at once; a teacher's stays a draft to send for review. Nothing is saved when a row is wrong.
//	@Tags			Flashcards
//	@Security		BearerAuth
//	@Router			/api/v1/teacher/flashcards/import [post]
func (h *FlashcardHandler) ImportCards(c *gin.Context) {
	user := middleware.GetUser(c)
	var r struct {
		CourseID string          `json:"course_id"`
		Rows     []cardImportRow `json:"rows"`
	}
	if c.ShouldBindJSON(&r) != nil {
		respondErr(c, http.StatusBadRequest, "bad_request", "bad body")
		return
	}
	course, err := uuid.Parse(r.CourseID)
	if err != nil || len(r.Rows) == 0 || len(r.Rows) > 5000 {
		respondErr(c, http.StatusBadRequest, "bad_request", "choose a course and send between 1 and 5000 rows")
		return
	}
	if !requireCourse(c, course) {
		return
	}
	var co models.Course
	if h.DB.First(&co, "id = ?", course).Error != nil {
		respondErr(c, http.StatusNotFound, "course_not_found", "course not found")
		return
	}
	st := loadStructure(h.DB, course)
	type ready struct {
		subject models.Subject
		chapter models.Chapter
		topic   *models.Topic
		front   string
		back    string
	}
	var rows []ready
	problems := []string{}
	for i, row := range r.Rows {
		s, ch, t, msg := st.find(row.Subject, row.Chapter, row.Topic)
		front, back := strings.TrimSpace(row.Front), strings.TrimSpace(row.Back)
		mid, _, idOK := optUUID(row.MediaID)
		switch {
		case msg != "":
			problems = append(problems, rowProblem(i, msg))
		case front == "" || (back == "" && mid == nil):
			problems = append(problems, rowProblem(i, "Front and Back are needed"))
		case utf8.RuneCountInString(front) > 2000 || utf8.RuneCountInString(back) > 6000:
			problems = append(problems, rowProblem(i, "Front (2000) or Back (6000 characters) is too long"))
		case !idOK:
			problems = append(problems, rowProblem(i, "Back image could not be read"))
		default:
			if mid != nil {
				if err := media.CheckOwned(c.Request.Context(), h.DB, user, *mid, "flashcard_image"); err != nil {
					problems = append(problems, rowProblem(i, "Back image is not ready"))
					break
				}
				if back != "" {
					back += "\n\n"
				}
				back += "![](media:" + mid.String() + ")"
			}
			rows = append(rows, ready{s, ch, t, front, back})
		}
		if len(problems) >= 50 {
			break
		}
	}
	if len(problems) > 0 {
		respondErr(c, http.StatusUnprocessableEntity, "invalid_rows", "fix these rows and upload again", problems)
		return
	}
	isAdmin := user.Role == models.RoleAdmin
	decksTouched := map[uuid.UUID]bool{}
	cards := 0
	err = h.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		decks := map[string]*models.FlashcardDeck{}
		for _, rd := range rows {
			key := rd.chapter.ID.String() + "|"
			title := rd.chapter.Name
			if rd.topic != nil {
				key += rd.topic.ID.String()
				title = rd.topic.Name
			}
			d, ok := decks[key]
			if !ok {
				var ex models.FlashcardDeck
				q := tx.Where("course_id = ? AND chapter_id = ? AND status <> ?", course, rd.chapter.ID, models.StatusRejected)
				if rd.topic != nil {
					q = q.Where("topic_id = ?", rd.topic.ID)
				} else {
					q = q.Where("topic_id IS NULL AND lower(title) = ?", strings.ToLower(title))
				}
				if !isAdmin {
					q = q.Where("author_id = ? AND status = ?", user.ID, models.StatusDraft)
				}
				if q.Order("created_at").First(&ex).Error == nil {
					d = &ex
				} else {
					sid, cid := rd.subject.ID, rd.chapter.ID
					nd := models.FlashcardDeck{Title: title, CourseID: course, SubjectID: &sid, ChapterID: &cid, AuthorID: user.ID,
						Status: models.StatusDraft, RequiresSubscription: co.DefaultRequiresSubscription}
					if rd.topic != nil {
						tid := rd.topic.ID
						nd.TopicID = &tid
					}
					if isAdmin {
						now := time.Now()
						nd.Status, nd.ReviewedBy, nd.ReviewedAt = models.StatusPublished, &user.ID, &now
					}
					if err := tx.Create(&nd).Error; err != nil {
						return err
					}
					d = &nd
				}
				decks[key] = d
			}
			var pos struct{ Max int }
			tx.Model(&models.Flashcard{}).Select("COALESCE(MAX(position), 0) AS max").Where("deck_id = ?", d.ID).Scan(&pos)
			card := models.Flashcard{ID: uuid.New(), DeckID: d.ID, ContentFormat: models.ContentFormatRichV1, Position: pos.Max + 1}
			if err := h.saveCard(c, tx, user, &card, cardRequest{Front: &rd.front, Back: &rd.back}); err != nil {
				return err
			}
			if err := tx.Create(&card).Error; err != nil {
				return err
			}
			if err := tx.Model(&models.FlashcardDeck{}).Where("id = ?", d.ID).UpdateColumn("card_count", gorm.Expr("card_count + 1")).Error; err != nil {
				return err
			}
			decksTouched[d.ID] = true
			cards++
		}
		return nil
	})
	if err != nil {
		respondService(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"cards": cards, "decks": len(decksTouched), "published": isAdmin})
}
