package router_test

import (
	"testing"

	"codon-backend/internal/models"
)

func TestStructureImportMoveDeleteCascade(t *testing.T) {
	e := newEnv(t)
	a, s := &e.w.Admin, &e.w.Student
	if code, _ := e.do("POST", "/admin/structure/import", a, map[string]interface{}{"rows": []map[string]interface{}{
		{"course": "No such course", "subject": "x", "chapter": "y"}}}); code != 422 {
		t.Fatalf("unknown course: %d", code)
	}
	e.mustDo(200, "POST", "/admin/structure/import", a, map[string]interface{}{"rows": []map[string]interface{}{
		{"course": e.w.Course.Name, "subject": "Zoology", "chapter": "Animal Kingdom", "topic": "Porifera"},
		{"course": e.w.Course.Name, "subject": "Zoology", "chapter": "Animal Kingdom", "topic": "Cnidaria"},
	}})
	var zoo models.Subject
	e.db.First(&zoo, "name = ? AND course_id = ?", "Zoology", e.w.Course.ID)
	var ch models.Chapter
	e.db.First(&ch, "subject_id = ?", zoo.ID)
	var topics []models.Topic
	e.db.Where("chapter_id = ?", ch.ID).Order("order_index").Find(&topics)
	if len(topics) != 2 || topics[0].Name != "Porifera" {
		t.Fatalf("topics in file order: %+v", topics)
	}
	// Schema rows on both topics, then move Cnidaria up: Schema follows Course Structure.
	e.mustDo(200, "POST", "/admin/schema/import", a, map[string]interface{}{"course_id": e.w.Course.ID, "rows": []map[string]interface{}{
		{"subject": "Zoology", "chapter": "Animal Kingdom", "topic": "Porifera", "year": "2023", "subtopic": "Canal system", "questions": 1},
		{"subject": "Zoology", "chapter": "Animal Kingdom", "topic": "Porifera", "year": "2022", "subtopic": "Spicules", "questions": 2},
		{"subject": "Zoology", "chapter": "Animal Kingdom", "topic": "Porifera", "year": "2021", "subtopic": "Reproduction", "questions": 3},
		{"subject": "Zoology", "chapter": "Animal Kingdom", "topic": "Cnidaria", "year": "2023", "subtopic": "", "questions": 1},
	}})
	det := e.mustDo(200, "GET", "/schema/topics/"+topics[0].ID.String(), s, nil)
	if len(det["rows"].([]interface{})) != 3 {
		t.Fatalf("all three subtopics kept: %v", det)
	}
	e.mustDo(200, "POST", "/admin/structure/move", a, map[string]interface{}{"kind": "topic", "id": topics[1].ID, "direction": "up"})
	e.mustDo(200, "POST", "/admin/structure/move", a, map[string]interface{}{"kind": "subject", "id": zoo.ID, "direction": "up"})
	ov := e.mustDo(200, "GET", "/schema?course_id="+e.w.Course.ID.String(), s, nil)
	first := ov["subjects"].([]interface{})[0].(map[string]interface{})
	if str(first, "name") != "Zoology" {
		t.Fatalf("moved subject comes first: %v", ov)
	}
	ft := first["chapters"].([]interface{})[0].(map[string]interface{})["topics"].([]interface{})[0].(map[string]interface{})
	if str(ft, "name") != "Cnidaria" {
		t.Fatalf("moved topic comes first: %v", first)
	}
	// Bracket numbers: two digits at most.
	if code, _ := e.do("PUT", "/teacher/structure/subject/"+zoo.ID.String()+"/expected", a, map[string]interface{}{"expected": 120}); code != 422 {
		t.Fatalf("three digits refused: %d", code)
	}
	e.mustDo(200, "PUT", "/teacher/structure/subject/"+zoo.ID.String()+"/expected", a, map[string]interface{}{"expected": 12})
	e.mustDo(200, "PUT", "/teacher/structure/topic/"+topics[0].ID.String()+"/expected", a, map[string]interface{}{"expected": 5})
	ov = e.mustDo(200, "GET", "/schema?course_id="+e.w.Course.ID.String(), s, nil)
	if num(ov["subjects"].([]interface{})[0].(map[string]interface{}), "expected") != 12 {
		t.Fatalf("subject bracket: %v", ov)
	}
	// Delete: refused with counts, then forced.
	code, body := e.do("DELETE", "/admin/subjects/"+zoo.ID.String(), a, nil)
	if code != 409 {
		t.Fatalf("delete without force: %d %v", code, body)
	}
	e.mustDo(200, "DELETE", "/admin/subjects/"+zoo.ID.String()+"?force=true", a, nil)
	var left int64
	e.db.Model(&models.Topic{}).Where("chapter_id = ?", ch.ID).Count(&left)
	var years int64
	e.db.Model(&models.SchemaYear{}).Where("topic_id IN ?", []interface{}{topics[0].ID, topics[1].ID}).Count(&years)
	if left != 0 || years != 0 {
		t.Fatalf("cascade: %d topics, %d schema rows left", left, years)
	}
	// An empty chapter deletes without force.
	ch2 := e.mustDo(201, "POST", "/admin/subjects/"+e.w.Subject.ID.String()+"/chapters", a, map[string]interface{}{"name": "Empty"})
	e.mustDo(200, "DELETE", "/admin/chapters/"+str(ch2, "id"), a, nil)
	// A chapter with an attempted test archives the test rather than deleting it.
	test := e.w.Test(t, models.ModuleQBank, 2, true)
	e.db.Create(&models.StudentAttempt{UserID: e.w.Student.ID, TestID: test.ID, Status: models.AttemptSubmitted})
	e.mustDo(200, "DELETE", "/admin/chapters/"+e.w.Chapter.ID.String()+"?force=true", a, nil)
	var kept models.Test
	if e.db.First(&kept, "id = ?", test.ID).Error != nil || kept.ArchivedAt == nil || kept.ChapterID != nil {
		t.Fatalf("attempted test is archived and detached: %+v", kept)
	}
}

// CR-004 note: a teacher given one course works only there; All Courses picks freely.
func TestTeacherCourseAccess(t *testing.T) {
	e := newEnv(t)
	a, tc := &e.w.Admin, &e.w.Teacher
	var c10 models.Course
	e.db.First(&c10, "slug = ?", "10th-standard")
	e.mustDo(200, "PATCH", "/admin/users/"+tc.ID.String()+"/teacher-course", a, map[string]interface{}{"course_id": c10.ID})
	// cannot create in NEET UG
	if code, _ := e.do("POST", "/teacher/tests", tc, map[string]interface{}{"title": "x", "course_id": e.w.Course.ID, "module_type": "qbank"}); code != 403 {
		t.Fatalf("other course refused: %d", code)
	}
	if code, _ := e.do("PATCH", "/me", tc, map[string]interface{}{"selected_course_id": e.w.Course.ID.String()}); code != 403 {
		t.Fatalf("cannot switch to another course: %d", code)
	}
	me := e.mustDo(200, "GET", "/me", tc, nil)["user"].(map[string]interface{})
	if str(me, "teacher_course_id") != c10.ID.String() || str(me, "selected_course_id") != c10.ID.String() {
		t.Fatalf("working course follows access: %v", me)
	}
	// back to All Courses
	e.mustDo(200, "PATCH", "/admin/users/"+tc.ID.String()+"/teacher-course", a, map[string]interface{}{"course_id": nil})
	e.mustDo(200, "PATCH", "/me", tc, map[string]interface{}{"selected_course_id": e.w.Course.ID.String()})
}

// CR-004 section 27: the free trial starts once per student per course, and cannot be bought.
func TestFreeTrialStartsOnce(t *testing.T) {
	e := newEnv(t)
	s := &e.w.Student
	var trial models.SubscriptionPlan
	if e.db.Where("course_id = ? AND is_trial", e.w.Course.ID).First(&trial).Error != nil {
		trial = models.SubscriptionPlan{Name: "Free for 3 days", CourseID: e.w.Course.ID, DurationDays: 3, Currency: "INR", IsActive: true, IsTrial: true, CreatedBy: e.w.Admin.ID}
		e.db.Create(&trial)
	}
	e.mustDo(200, "PATCH", "/me", s, map[string]interface{}{"selected_course_id": e.w.Course.ID.String()})
	me := e.mustDo(200, "GET", "/me", s, nil)
	subs := me["active_subscriptions"].([]interface{})
	if len(subs) != 1 || str(me["user"].(map[string]interface{})["selected_course"].(map[string]interface{}), "id") != e.w.Course.ID.String() {
		t.Fatalf("trial active and course loaded: %v", me)
	}
	e.mustDo(200, "GET", "/me", s, nil)
	var n int64
	e.db.Model(&models.Subscription{}).Where("user_id = ?", s.ID).Count(&n)
	if n != 1 {
		t.Fatalf("one trial only: %d", n)
	}
	if code, _ := e.do("POST", "/subscriptions/checkout", s, map[string]interface{}{"plan_id": trial.ID}); code == 200 || code == 201 {
		t.Fatalf("the free plan cannot be bought: %d", code)
	}
	plans := e.mustDo(200, "GET", "/subscription-plans?course_id="+e.w.Course.ID.String(), s, nil)["plans"].([]interface{})
	if len(plans) == 0 || plans[0].(map[string]interface{})["is_trial"] != true {
		t.Fatalf("trial first: %v", plans)
	}
}

// CR-004 sections 12 and 13: boards, subjects, many PDFs at once; students see only subjects with papers.
func TestBoardPapers(t *testing.T) {
	e := newEnv(t)
	a, s := &e.w.Admin, &e.w.Student
	b := e.mustDo(201, "POST", "/admin/board-papers/boards", a, map[string]interface{}{"course_id": e.w.Course.ID, "name": "CBSE"})
	sub := e.mustDo(201, "POST", "/admin/board-papers/boards/"+str(b, "id")+"/subjects", a, map[string]interface{}{"name": "Physics"})
	e.mustDo(201, "POST", "/admin/board-papers/boards/"+str(b, "id")+"/subjects", a, map[string]interface{}{"name": "History"})
	papers := []map[string]interface{}{}
	for _, n := range []string{"Paper 1.pdf", "Paper 2.pdf", "Paper 3.pdf"} {
		papers = append(papers, map[string]interface{}{"file_key": "reference_pdf/x/" + n, "file_name": n})
	}
	e.mustDo(201, "POST", "/admin/board-papers/subjects/"+str(sub, "id")+"/papers", a, map[string]interface{}{"papers": papers})
	bs := e.mustDo(200, "GET", "/board-papers?course_id="+e.w.Course.ID.String(), s, nil)["boards"].([]interface{})
	if len(bs) != 1 || len(bs[0].(map[string]interface{})["subjects"].([]interface{})) != 1 {
		t.Fatalf("only subjects with papers: %v", bs)
	}
	ps := e.mustDo(200, "GET", "/board-papers/subjects/"+str(sub, "id"), s, nil)["papers"].([]interface{})
	if len(ps) != 3 || str(ps[0].(map[string]interface{}), "title") != "Paper 1" {
		t.Fatalf("papers in order: %v", ps)
	}
}

// CR-004 sections 4 and 5: Pulse and Flashcard CSV imports need Course Structure and keep every row.
func TestPulseAndFlashcardImports(t *testing.T) {
	e := newEnv(t)
	a, s := &e.w.Admin, &e.w.Student
	e.mustDo(201, "POST", "/teacher/chapters/"+e.w.Chapter.ID.String()+"/topics", a, map[string]interface{}{"name": "Laws"})
	long := make([]byte, 6001)
	for i := range long {
		long[i] = 'a'
	}
	bad := []map[string]interface{}{
		{"subject": e.w.Subject.Name, "chapter": e.w.Chapter.Name, "topic": "Laws", "subtopic": "Zeroth law", "explanation": string(long)},
		{"subject": e.w.Subject.Name, "chapter": "Nope", "topic": "", "subtopic": "x", "explanation": "y"},
	}
	code, body := e.do("POST", "/teacher/pulse/import", a, map[string]interface{}{"course_id": e.w.Course.ID, "rows": bad})
	if code != 422 || len(body["details"].([]interface{})) != 2 {
		t.Fatalf("both rows reported: %d %v", code, body)
	}
	good := []map[string]interface{}{
		{"subject": e.w.Subject.Name, "chapter": e.w.Chapter.Name, "topic": "Laws", "subtopic": "Zeroth law", "explanation": "**Heat** flows."},
		{"subject": e.w.Subject.Name, "chapter": e.w.Chapter.Name, "topic": "Laws", "subtopic": "First law", "explanation": "Energy is kept."},
	}
	e.mustDo(200, "POST", "/teacher/pulse/import", a, map[string]interface{}{"course_id": e.w.Course.ID, "rows": good})
	out := e.mustDo(200, "POST", "/teacher/pulse/import", a, map[string]interface{}{"course_id": e.w.Course.ID, "rows": good})
	if num(out, "updated") != 2 || num(out, "created") != 0 {
		t.Fatalf("re-upload updates: %v", out)
	}
	items := e.mustDo(200, "GET", "/pulse?course_id="+e.w.Course.ID.String(), s, nil)["items"].([]interface{})
	if len(items) != 2 || str(items[0].(map[string]interface{}), "topic_name") != "Laws" {
		t.Fatalf("pulse items: %v", items)
	}
	cards := []map[string]interface{}{
		{"subject": e.w.Subject.Name, "chapter": e.w.Chapter.Name, "topic": "Laws", "front": "Zeroth law?", "back": "Thermal equilibrium"},
		{"subject": e.w.Subject.Name, "chapter": e.w.Chapter.Name, "topic": "", "front": "Unit of heat?", "back": "Joule"},
	}
	res := e.mustDo(200, "POST", "/teacher/flashcards/import", a, map[string]interface{}{"course_id": e.w.Course.ID, "rows": cards})
	if num(res, "cards") != 2 || num(res, "decks") != 2 {
		t.Fatalf("one deck per chapter and topic: %v", res)
	}
	decks := e.mustDo(200, "GET", "/flashcards/decks?course_id="+e.w.Course.ID.String(), s, nil)["decks"].([]interface{})
	if len(decks) != 2 {
		t.Fatalf("admin import is published: %v", decks)
	}
}

// CR-004 section 22: timestamps typed or uploaded replace the old ones and reach the student.
func TestVideoTimestamps(t *testing.T) {
	e := newEnv(t)
	a, s := &e.w.Admin, &e.w.Student
	ready, hls := models.VideoReady, "https://example.com/v.m3u8"
	item := models.ContentItem{Title: "Lecture", CourseID: e.w.Course.ID, ContentType: models.ContentVideo, ChapterID: e.w.Chapter.ID,
		UploadedBy: e.w.Teacher.ID, FileKey: "stream:x", VideoStatus: &ready, HLSPlaylistURL: &hls, Status: models.StatusPublished}
	e.db.Create(&item)
	if code, _ := e.do("PUT", "/teacher/content/"+item.ID.String()+"/timestamps", a, map[string]interface{}{"timestamps": []map[string]string{{"time": "2:75", "label": "x"}}}); code != 422 {
		t.Fatalf("bad time refused: %d", code)
	}
	e.mustDo(200, "PUT", "/teacher/content/"+item.ID.String()+"/timestamps", a, map[string]interface{}{"timestamps": []map[string]string{
		{"time": "08:40", "label": "Blood supply"}, {"time": "00:00", "label": "Introduction"}, {"time": "1:02:15", "label": "Summary"}}})
	got := e.mustDo(200, "GET", "/content/"+item.ID.String(), s, nil)["timestamps"].([]interface{})
	if len(got) != 3 || num(got[0].(map[string]interface{}), "seconds") != 0 || num(got[2].(map[string]interface{}), "seconds") != 3735 {
		t.Fatalf("sorted marks: %v", got)
	}
}

// CR-004 section 25: a banner takes only YouTube links.
func TestBannerYouTubeLink(t *testing.T) {
	e := newEnv(t)
	a := &e.w.Admin
	if code, _ := e.do("POST", "/admin/home-updates", a, map[string]interface{}{"title": "Live", "youtube_url": "https://vimeo.com/1"}); code != 400 {
		t.Fatalf("non-YouTube refused: %d", code)
	}
	out := e.mustDo(201, "POST", "/admin/home-updates", a, map[string]interface{}{"title": "Live", "youtube_url": "https://youtu.be/aqz-KE-bpKQ", "live_at": "2026-12-02T19:00:00+05:30", "is_active": true})
	if str(out, "youtube_url") == "" || out["live_at"] == nil {
		t.Fatalf("saved: %v", out)
	}
}
