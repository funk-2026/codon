package router_test

import (
	"testing"

	"codon-backend/internal/models"
)

// CR additions A1: a content type switched off for a chapter or a whole subject disappears from the student's
// lists; switching it back on brings it back. Nothing is deleted.
func TestContentSwitches(t *testing.T) {
	e := newEnv(t)
	a, s := &e.w.Admin, &e.w.Student
	e.w.Test(t, models.ModuleQBank, 2, true)
	e.mustDo(200, "POST", "/teacher/pulse/import", a, map[string]interface{}{"course_id": e.w.Course.ID, "rows": []map[string]interface{}{
		{"subject": e.w.Subject.Name, "chapter": e.w.Chapter.Name, "topic": "", "subtopic": "Zeroth law", "explanation": "Heat flows."}}})
	e.mustDo(200, "POST", "/teacher/flashcards/import", a, map[string]interface{}{"course_id": e.w.Course.ID, "rows": []map[string]interface{}{
		{"subject": e.w.Subject.Name, "chapter": e.w.Chapter.Name, "topic": "", "front": "Unit of heat?", "back": "Joule"}}})

	course := e.w.Course.ID.String()
	qbankModules := func() int {
		n := 0
		for _, sub := range e.mustDo(200, "GET", "/qbank/overview?course_id="+course, s, nil)["subjects"].([]interface{}) {
			n += len(sub.(map[string]interface{})["modules"].([]interface{}))
		}
		return n
	}
	pulse := func() int {
		return len(e.mustDo(200, "GET", "/pulse?course_id="+course, s, nil)["items"].([]interface{}))
	}
	decks := func() int {
		return len(e.mustDo(200, "GET", "/flashcards/decks?course_id="+course, s, nil)["decks"].([]interface{}))
	}
	if qbankModules() != 1 || pulse() != 1 || decks() != 1 {
		t.Fatalf("all on: qbank %d pulse %d decks %d", qbankModules(), pulse(), decks())
	}

	ch := "/admin/structure/chapter/" + e.w.Chapter.ID.String() + "/switches"
	if code, _ := e.do("PUT", ch, a, map[string]interface{}{"type": "notes", "on": false}); code != 400 {
		t.Fatalf("unknown type refused: %d", code)
	}
	if code, _ := e.do("PUT", ch, s, map[string]interface{}{"type": "qbank", "on": false}); code != 403 {
		t.Fatalf("students can't switch: %d", code)
	}
	out := e.mustDo(200, "PUT", ch, a, map[string]interface{}{"type": "qbank", "on": false})
	e.mustDo(200, "PUT", ch, a, map[string]interface{}{"type": "qbank", "on": false}) // twice is still one entry
	if hidden := out["hidden_types"].([]interface{}); len(hidden) != 1 || hidden[0] != "qbank" {
		t.Fatalf("hidden types: %v", out)
	}
	if qbankModules() != 0 || pulse() != 1 || decks() != 1 {
		t.Fatalf("chapter QBank off hides only QBank: qbank %d pulse %d decks %d", qbankModules(), pulse(), decks())
	}

	// Subject level hides the type in every chapter of the subject.
	sub := "/admin/structure/subject/" + e.w.Subject.ID.String() + "/switches"
	e.mustDo(200, "PUT", sub, a, map[string]interface{}{"type": "pulse", "on": false})
	e.mustDo(200, "PUT", sub, a, map[string]interface{}{"type": "flashcards", "on": false})
	if pulse() != 0 || decks() != 0 {
		t.Fatalf("subject switches: pulse %d decks %d", pulse(), decks())
	}
	cur := e.mustDo(200, "GET", "/courses/"+course+"/curriculum", s, nil)["course"].(map[string]interface{})
	var subject map[string]interface{}
	for _, x := range cur["subjects"].([]interface{}) {
		if str(x.(map[string]interface{}), "id") == e.w.Subject.ID.String() {
			subject = x.(map[string]interface{})
		}
	}
	if len(subject["hidden_types"].([]interface{})) != 2 {
		t.Fatalf("curriculum carries subject switches: %v", subject)
	}
	cc := e.mustDo(200, "GET", "/admin/chapters/"+e.w.Chapter.ID.String()+"/contents", a, nil)
	if len(cc["subject_hidden"].([]interface{})) != 2 || len(cc["chapter"].(map[string]interface{})["hidden_types"].([]interface{})) != 1 {
		t.Fatalf("chapter contents carry both levels: %v", cc)
	}

	// Back on: everything returns, nothing was deleted.
	e.mustDo(200, "PUT", ch, a, map[string]interface{}{"type": "qbank", "on": true})
	e.mustDo(200, "PUT", sub, a, map[string]interface{}{"type": "pulse", "on": true})
	e.mustDo(200, "PUT", sub, a, map[string]interface{}{"type": "flashcards", "on": true})
	if qbankModules() != 1 || pulse() != 1 || decks() != 1 {
		t.Fatalf("back on: qbank %d pulse %d decks %d", qbankModules(), pulse(), decks())
	}
}

// G1, G2, G4: the review filters by confidence, chapter and difficulty, and lists every subject of the attempt.
func TestReviewFiltersAndFacets(t *testing.T) {
	e := newEnv(t)
	s := &e.w.Student
	test := e.w.Test(t, models.ModuleQBank, 3, true)
	var qs []models.Question
	e.db.Where("test_id = ?", test.ID).Order("order_index").Find(&qs)
	id, _ := startAttempt(e, test)
	e.mustDo(200, "PUT", "/attempts/"+id+"/answers/"+qs[0].ID.String(), s, map[string]interface{}{"selected_option": "B", "confidence": "sure"})
	e.mustDo(200, "PUT", "/attempts/"+id+"/answers/"+qs[1].ID.String(), s, map[string]interface{}{"selected_option": "A", "confidence": "guess"})
	e.mustDo(200, "POST", "/attempts/"+id+"/submit", s, nil)

	rev := e.mustDo(200, "GET", "/attempts/"+id+"/review?confidence=guess", s, nil)
	if len(rev["review"].([]interface{})) != 1 {
		t.Fatalf("guess filter: %v", rev["review"])
	}
	f := rev["facets"].(map[string]interface{})
	conf := f["confidence"].(map[string]interface{})
	if conf["sure"].(float64) != 1 || conf["guess"].(float64) != 1 || conf["unsure"] != nil {
		t.Fatalf("confidence counts only what was picked: %v", conf)
	}
	if len(f["subjects"].([]interface{})) != 1 {
		t.Fatalf("subjects facet: %v", f)
	}
	if n := len(e.mustDo(200, "GET", "/attempts/"+id+"/review?confidence=sure,guess", s, nil)["review"].([]interface{})); n != 2 {
		t.Fatalf("two confidences: %d", n)
	}
	if code, _ := e.do("GET", "/attempts/"+id+"/review?confidence=clear", s, nil); code != 400 {
		t.Fatalf("unknown confidence refused: %d", code)
	}
	if n := len(e.mustDo(200, "GET", "/attempts/"+id+"/review?chapter_id="+e.w.Chapter.ID.String(), s, nil)["review"].([]interface{})); n != 3 {
		t.Fatalf("chapter tap-to-review: %d", n)
	}
	if n := len(e.mustDo(200, "GET", "/attempts/"+id+"/review?difficulty=MEDIUM", s, nil)["review"].([]interface{})); n != 3 {
		t.Fatalf("difficulty tap-to-review: %d", n)
	}
}

// G5: a question can be reported while it is on screen, before it is answered.
func TestReportBeforeAnswering(t *testing.T) {
	e := newEnv(t)
	s := &e.w.Student
	test := e.w.Test(t, models.ModuleTestSeries, 2, true)
	var q models.Question
	e.db.Where("test_id = ?", test.ID).Order("order_index").First(&q)
	body := map[string]interface{}{"item_type": "question", "item_id": q.ID, "reason": "wrong_answer", "context": "runtime"}
	if code, _ := e.do("POST", "/reports", s, body); code != 403 {
		t.Fatalf("not started yet: refused (%d)", code)
	}
	e.mustDo(200, "POST", "/tests/"+test.ID.String()+"/attempts", s, nil)
	e.mustDo(201, "POST", "/reports", s, body)
}
