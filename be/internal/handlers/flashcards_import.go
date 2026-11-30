package handlers

import (
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"codon-backend/internal/media"
	"codon-backend/internal/middleware"
	"codon-backend/internal/models"
	"codon-backend/internal/services"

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
	// FrontImage / BackImage are file names in the uploaded ZIP (CR6).
	FrontImage string `json:"front_image"`
	BackImage  string `json:"back_image"`
}

// ImportCards godoc
//
//	@Summary		Import flashcards from the CSV (Subject, Chapter, Topic, Front, Back, Front image, Back image)
//	@Description	One format for admin and teacher, columns matched by header. Cards are grouped into one deck per chapter and topic (named after the topic, or the chapter when there is no topic). Subject, chapter and topic must be in Course Structure. Images come from a ZIP (bundle_key) like a QBank upload. Rows outside the chosen scope, or with a problem, are skipped and listed; the good rows are saved. An admin's import is published at once; a teacher's stays a draft to send for review.
//	@Tags			Flashcards
//	@Security		BearerAuth
//	@Router			/api/v1/teacher/flashcards/import [post]
func (h *FlashcardHandler) ImportCards(c *gin.Context) {
	user := middleware.GetUser(c)
	var r struct {
		CourseID string          `json:"course_id"`
		Rows     []cardImportRow `json:"rows"`
		bulkOptions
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
	imgs, bad := newBundleImages(c, h.DB, user, r.BundleKey, "flashcard_image")
	if bad != "" {
		respondErr(c, http.StatusUnprocessableEntity, "bad_zip", bad)
		return
	}
	withImage := func(text, name string) (string, string) {
		if strings.TrimSpace(name) == "" {
			return text, ""
		}
		id, why := imgs.id(name)
		if why != "" {
			return text, why
		}
		if text != "" {
			text += "\n\n"
		}
		return text + "![](media:" + id.String() + ")", ""
	}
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
		hasFront, hasBack := strings.TrimSpace(row.FrontImage) != "", strings.TrimSpace(row.BackImage) != ""
		switch {
		case msg != "":
			problems = append(problems, rowProblem(i, msg))
		case !r.inScope(s.ID, ch.ID):
			problems = append(problems, rowProblem(i, s.Name+" › "+ch.Name+" is "+services.OutOfScopeMsg))
		case (front == "" && !hasFront) || (back == "" && mid == nil && !hasBack):
			problems = append(problems, rowProblem(i, "Front and Back are needed"))
		case hasFront && !imgs.has(row.FrontImage):
			problems = append(problems, rowProblem(i, "image "+row.FrontImage+" is not in the ZIP"))
		case hasBack && !imgs.has(row.BackImage):
			problems = append(problems, rowProblem(i, "image "+row.BackImage+" is not in the ZIP"))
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
			var why string
			if front, why = withImage(front, row.FrontImage); why != "" {
				problems = append(problems, rowProblem(i, why))
				break
			}
			if back, why = withImage(back, row.BackImage); why != "" {
				problems = append(problems, rowProblem(i, why))
				break
			}
			rows = append(rows, ready{s, ch, t, front, back})
		}
	}
	if len(rows) == 0 {
		respondErr(c, http.StatusUnprocessableEntity, "invalid_rows", "no row could be imported; fix these rows and upload again", problems)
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
	c.JSON(http.StatusOK, gin.H{"cards": cards, "decks": len(decksTouched), "published": isAdmin, "skipped": problems})
}
