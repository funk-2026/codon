package main

import (
	"fmt"
	"time"

	"codon-backend/internal/models"

	"github.com/lib/pq"
	"gorm.io/gorm"
)

// seedCR004 adds what the CR-004 checks need: Class 9 and Class 10 structure, a one-course teacher, a Class 10 student,
// board papers, Schema bracket numbers, Plan A/B/C, a YouTube banner, a playable lecture with timestamps and a Brain Hack
// written in the article template.
func seedCR004(g *gorm.DB, neet models.Course, teacher models.User) {
	var c9, c10 models.Course
	must(g.Where("slug = ?", "9th-standard").First(&c9).Error)
	must(g.Where("slug = ?", "10th-standard").First(&c10).Error)

	t10 := user(g, "+919000000003", "Ms. Kavya (Class 10 teacher)", models.RoleTeacher)
	g.Model(&t10).Updates(map[string]interface{}{"teacher_course_id": c10.ID, "selected_course_id": c10.ID})
	s10 := user(g, "+919000000004", "Riya (Class 10 student)", models.RoleStudent)
	g.Model(&s10).Updates(map[string]interface{}{"selected_course_id": c10.ID})

	// Class 10 and Class 9 structure, with Schema rows in Class 10.
	tree := []struct {
		course   models.Course
		subject  string
		chapters map[string][]string
		order    []string
	}{
		{c10, "Science", map[string][]string{"Light": {"Reflection", "Refraction"}, "Electricity": {"Ohm's law", "Resistance"}}, []string{"Light", "Electricity"}},
		{c10, "Mathematics", map[string][]string{"Real Numbers": {"Euclid's lemma"}, "Polynomials": {"Zeroes"}}, []string{"Real Numbers", "Polynomials"}},
		{c9, "Science", map[string][]string{"Matter": {"States of matter"}}, []string{"Matter"}},
	}
	for si, sd := range tree {
		var s models.Subject
		if g.Where("course_id = ? AND name = ?", sd.course.ID, sd.subject).First(&s).Error != nil {
			s = models.Subject{CourseID: sd.course.ID, Name: sd.subject, OrderIndex: si + 1}
			must(g.Create(&s).Error)
		}
		for ci, cname := range sd.order {
			var ch models.Chapter
			if g.Where("subject_id = ? AND name = ?", s.ID, cname).First(&ch).Error != nil {
				ch = models.Chapter{SubjectID: s.ID, Name: cname, OrderIndex: ci + 1}
				must(g.Create(&ch).Error)
			}
			for ti, tname := range sd.chapters[cname] {
				var tp models.Topic
				if g.Where("chapter_id = ? AND name = ?", ch.ID, tname).First(&tp).Error == nil {
					continue
				}
				tp = models.Topic{ChapterID: ch.ID, Name: tname, OrderIndex: ti + 1}
				must(g.Create(&tp).Error)
				if sd.course.ID == c10.ID {
					// three subtopic groups on the first topic of each chapter (the §3 check)
					for k, sub := range []string{"Laws", "Mirrors", "Uses"} {
						if ti > 0 && k > 0 {
							break
						}
						must(g.Create(&models.SchemaYear{TopicID: tp.ID, Year: 2023 - k, Subtopic: sub, Questions: 2 + k}).Error)
					}
					must(g.Create(&models.PulseItem{CourseID: c10.ID, SubjectID: s.ID, ChapterID: ch.ID, TopicID: &tp.ID, Title: tname + ": key idea",
						Body: "# " + tname + "\n__Remember__ this one **key** point.", AuthorID: &t10.ID, OrderIndex: ti + 1, IsActive: true}).Error)
				}
			}
		}
	}

	// Schema bracket numbers on NEET UG: Biology (12), its first chapter (4), that chapter's first topic (2).
	var bio models.Subject
	if g.Where("course_id = ? AND name = ?", neet.ID, "Biology").First(&bio).Error == nil && bio.ExpectedQuestions == nil {
		g.Model(&bio).Update("expected_questions", 12)
		var ch models.Chapter
		if g.Where("subject_id = ?", bio.ID).Order("order_index").First(&ch).Error == nil {
			g.Model(&ch).Update("expected_questions", 4)
			g.Model(&models.Topic{}).Where("id = (SELECT id FROM topics WHERE chapter_id = ? ORDER BY order_index LIMIT 1)", ch.ID).Update("expected_questions", 2)
		}
	}

	// Board papers: CBSE, ICSE, Maharashtra Board in Class 10, with several PDFs under CBSE Science. The PDFs point at
	// placeholder keys, so they open only where storage holds them.
	for bi, bname := range []string{"CBSE", "ICSE", "Maharashtra Board"} {
		var b models.BoardPaperBoard
		if g.Where("course_id = ? AND name = ?", c10.ID, bname).First(&b).Error != nil {
			b = models.BoardPaperBoard{CourseID: c10.ID, Name: bname, OrderIndex: bi + 1}
			must(g.Create(&b).Error)
		}
		for si, sname := range []string{"Physics", "Chemistry", "Biology", "Mathematics"} {
			var s models.BoardPaperSubject
			if g.Where("board_id = ? AND name = ?", b.ID, sname).First(&s).Error != nil {
				s = models.BoardPaperSubject{BoardID: b.ID, Name: sname, OrderIndex: si + 1}
				must(g.Create(&s).Error)
				for p := 1; p <= 5 && bi == 0; p++ {
					must(g.Create(&models.ReferenceDoc{Kind: models.RefBoardPaper, Title: fmt.Sprintf("Paper %d", p), Board: bname, Subject: sname,
						FileKey: fmt.Sprintf("reference_pdf/seed/%s-%s-%d.pdf", bname, sname, p), FileName: fmt.Sprintf("Paper %d.pdf", p), IsActive: true, BoardSubjectID: &s.ID, OrderIndex: p}).Error)
				}
			}
		}
	}

	// Faculty for the Home tile.
	var fn int64
	g.Model(&models.FacultyMember{}).Count(&fn)
	if fn == 0 {
		must(g.Create(&models.FacultyMember{Name: "Dr. Meera Rao", Title: "Biology", Summary: "12 years teaching NEET Biology", OrderIndex: 1, IsActive: true}).Error)
		must(g.Create(&models.FacultyMember{Name: "Mr. Arjun Nair", Title: "Physics", Summary: "Former JEE and NEET faculty", OrderIndex: 2, IsActive: true}).Error)
	}

	// Plan A, B, C on NEET UG and Class 10 (the free trial plan comes from migration 0020).
	for _, co := range []models.Course{neet, c10} {
		for i, p := range []struct {
			name  string
			days  int
			price int64
		}{{"Plan A", 30, 49900}, {"Plan B", 90, 129900}, {"Plan C", 365, 399900}} {
			var n int64
			g.Model(&models.SubscriptionPlan{}).Where("course_id = ? AND name = ?", co.ID, p.name).Count(&n)
			if n == 0 {
				must(g.Create(&models.SubscriptionPlan{Name: p.name, CourseID: co.ID, DurationDays: p.days, PricePaise: p.price, Currency: "INR", IsActive: true,
					OrderIndex: i + 1, CreatedBy: teacher.ID, Benefits: pq.StringArray{"QBank, Test Series and Video Classes", fmt.Sprintf("%d days of access", p.days)}}).Error)
			}
		}
	}

	// A banner with a YouTube link and a "Live on" time.
	var yb int64
	g.Model(&models.HomeUpdate{}).Where("youtube_url <> ''").Count(&yb)
	if yb == 0 {
		live := time.Now().Add(72 * time.Hour).Truncate(time.Hour)
		must(g.Create(&models.HomeUpdate{Title: "Live class: Neuro revision", Body: "Join on YouTube", YouTubeURL: "https://www.youtube.com/watch?v=aqz-KE-bpKQ", LiveAt: &live, OrderIndex: 1, IsActive: true}).Error)
	}

	// A playable lecture (public test stream) with timestamps, in NEET UG Biology chapter 1.
	var ch1 models.Chapter
	if g.Where("subject_id = ?", bio.ID).Order("order_index").First(&ch1).Error == nil {
		var lec models.ContentItem
		if g.Where("title = ?", "Sample lecture with timestamps").First(&lec).Error != nil {
			hls, ready := "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8", models.VideoReady
			lec = models.ContentItem{Title: "Sample lecture with timestamps", CourseID: neet.ID, ContentType: models.ContentVideo, RequiresSubscription: false,
				ChapterID: ch1.ID, UploadedBy: teacher.ID, FileKey: "stream:sample", VideoStatus: &ready, HLSPlaylistURL: &hls, Status: models.StatusPublished}
			must(g.Create(&lec).Error)
			for i, m := range []struct {
				s int
				l string
			}{{0, "Introduction"}, {135, "Chambers of the heart"}, {520, "Blood supply"}} {
				must(g.Create(&models.VideoTimestamp{ContentItemID: lec.ID, Seconds: m.s, Label: m.l, Position: i, CreatedAt: time.Now()}).Error)
			}
		}
	}

	// A Brain Hack article written in the template.
	var bh models.BrainHack
	if g.Where("title = ?", "Sleep before exams").First(&bh).Error != nil {
		must(g.Create(&models.BrainHack{Title: "Sleep before exams", Category: "Sleep", Kind: "article", ContentFormat: models.ContentFormatRichV1,
			Intro: "Why 7 hours beats a night shift", Body: "Sleep helps the brain keep what you studied. Go to bed at the same time each day.\n\n## Before a mock\nNo new chapters after **9 PM**.",
			Takeaway: "Sleep is revision.", AuthorLine: "Dr. Yogesh Desarda", ReadMinutes: 1, AuthorID: teacher.ID, Status: models.StatusPublished, CourseID: &neet.ID}).Error)
	}
}
