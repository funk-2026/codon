package main

import (
	"context"
	"fmt"

	"codon-backend/internal/models"
	"codon-backend/internal/services"

	"gorm.io/gorm"
)

// seedCR005 gives the Grand Test checks something to look at: twelve students and the main student have taken
// "Grand Test 1" through the real attempt flow (start, answer, Sure / Unsure / Guess, mark for review, submit), so the
// result page has a leaderboard with more than five names, sorted breakdowns and the confidence card.
func seedCR005(g *gorm.DB, neet models.Course, student models.User) {
	var test models.Test
	if g.Where("course_id = ? AND title = ? AND module_type = ?", neet.ID, "Grand Test 1", models.ModuleTestSeries).First(&test).Error != nil {
		fmt.Println("cr005: Grand Test 1 not found, skipped")
		return
	}
	var done int64
	g.Model(&models.StudentAttempt{}).Where("test_id = ? AND status = ?", test.ID, models.AttemptSubmitted).Count(&done)
	if done > 0 {
		return // already seeded
	}
	ctx := context.Background()
	svc := services.NewScoringService(g)
	qs, err := services.LoadTestQuestions(ctx, g, test.ID)
	must(err)
	names := []string{"Aarav Sharma", "Diya Patel", "Kabir Reddy", "Ananya Iyer", "Vihaan Gupta", "Meera Nair", "Arjun Singh", "Saanvi Joshi", "Rohan Das", "Ishita Rao", "Aditya Kulkarni", "Tara Menon"}
	takers := []models.User{}
	for i, n := range names {
		u := user(g, fmt.Sprintf("+9190000001%02d", i+1), n, models.RoleStudent)
		g.Model(&u).Update("selected_course_id", neet.ID)
		takers = append(takers, u)
	}
	takers = append(takers[:5], append([]models.User{student}, takers[5:]...)...) // the main student lands mid-table
	wrong := map[models.CorrectOption]string{models.OptionA: "B", models.OptionB: "C", models.OptionC: "D", models.OptionD: "A"}
	conf := []string{"sure", "unsure", "guess", ""}
	for i, u := range takers {
		res, err := svc.StartAttempt(ctx, u.ID, &test)
		must(err)
		aid := res.Attempt.ID
		for j, q := range qs {
			if (i+j)%5 == 0 {
				continue // left unanswered
			}
			pick := string(q.CorrectOption)
			if (i*7+j*3)%10 >= 8-i%6 {
				pick = wrong[q.CorrectOption]
			}
			in := services.AnswerInput{SelectedSet: true, Selected: &pick}
			if c := conf[(i+j)%4]; c != "" {
				cc := c
				in.Confidence = &cc
			}
			if j%6 == 0 {
				m := true
				in.Marked = &m
			}
			spent := 30 + (i*11+j*17)%90
			in.TimeSpent = &spent
			must(svc.UpsertAnswer(ctx, u.ID, aid, q.ID, in))
		}
		took := 600 + i*45
		_, err = svc.SubmitAttempt(ctx, aid, u.ID, &took)
		must(err)
	}
	fmt.Printf("cr005: %d students took %s\n", len(takers), test.Title)
}
