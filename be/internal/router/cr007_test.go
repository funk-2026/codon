package router_test

import (
	"testing"
	"time"

	"codon-backend/internal/models"
)

// CR7: a teacher deletes a live deck (any status); its cards and students' progress go with it.
func TestTeacherDeletesLiveDeck(t *testing.T) {
	e := newEnv(t)
	deck := e.mustDo(201, "POST", "/teacher/flashcard-decks", &e.w.Teacher, map[string]interface{}{
		"title": "Live deck", "course_id": e.w.Course.ID.String(), "requires_subscription": false})
	did := str(deck, "id")
	e.mustDo(201, "POST", "/teacher/flashcard-decks/"+did+"/cards/bulk", &e.w.Teacher, map[string]interface{}{"cards": []map[string]string{
		{"front": "Powerhouse of the cell", "back": "Mitochondria"},
	}})
	e.mustDo(200, "PATCH", "/teacher/flashcard-decks/"+did, &e.w.Teacher, map[string]interface{}{"subject_id": e.w.Subject.ID.String(), "chapter_id": e.w.Chapter.ID.String()})
	e.mustDo(200, "POST", "/teacher/flashcard-decks/"+did+"/submit-for-review", &e.w.Teacher, nil)
	e.mustDo(200, "POST", "/admin/flashcard-decks/"+did+"/approve", &e.w.Admin, nil)
	e.mustDo(200, "POST", "/teacher/flashcard-decks/"+did+"/publish", &e.w.Teacher, nil)

	// Another teacher can't delete it.
	other := e.w.User(t, models.RoleTeacher)
	if code, _ := e.do("DELETE", "/teacher/flashcard-decks/"+did, &other, nil); code != 404 {
		t.Fatalf("only the author deletes: %d", code)
	}
	e.mustDo(200, "DELETE", "/teacher/flashcard-decks/"+did, &e.w.Teacher, nil)
	var decks, cards int64
	e.db.Model(&models.FlashcardDeck{}).Where("id = ?", did).Count(&decks)
	e.db.Model(&models.Flashcard{}).Where("deck_id = ?", did).Count(&cards)
	if decks != 0 || cards != 0 {
		t.Fatalf("deck and cards removed: %d decks, %d cards", decks, cards)
	}

	// Admins can delete any teacher's deck and Pulse item too.
	d2 := str(e.mustDo(201, "POST", "/teacher/flashcard-decks", &e.w.Teacher, map[string]interface{}{
		"title": "Second deck", "course_id": e.w.Course.ID.String(), "requires_subscription": false}), "id")
	e.mustDo(200, "DELETE", "/teacher/flashcard-decks/"+d2, &e.w.Admin, nil)
	p := e.mustDo(201, "POST", "/teacher/pulse", &e.w.Teacher, map[string]interface{}{
		"course_id": e.w.Course.ID.String(), "subject_id": e.w.Subject.ID.String(), "chapter_id": e.w.Chapter.ID.String(),
		"title": "Mitochondria", "body": "Powerhouse of the cell, makes ATP."})
	e.mustDo(200, "DELETE", "/teacher/pulse/"+str(p, "id"), &e.w.Admin, nil)
}

// CR7: the admin Test Series list filters by course, edits name/type/series, and deletes one test (even a live one
// with attempts) without touching its series.
func TestAdminSeriesTests(t *testing.T) {
	e := newEnv(t)
	a := &e.w.Admin
	series := e.mustDo(201, "POST", "/teacher/series", a, map[string]interface{}{"course_id": e.w.Course.ID.String(), "title": "NEET 2027 Mock Series"})
	sid := str(series, "id")

	grand := e.liveTest(t, -5*time.Minute, 2)
	mini := e.w.Test(t, models.ModuleTestSeries, 1, true)
	e.db.Model(&mini).Updates(map[string]interface{}{"kind": "chapter", "exam_style": "neet", "series_id": sid})
	qbank := e.w.Test(t, models.ModuleQBank, 1, true) // not a Test Series test

	list := func() []interface{} {
		return e.mustDo(200, "GET", "/admin/series-tests?course_id="+e.w.Course.ID.String(), a, nil)["tests"].([]interface{})
	}
	got := map[string]map[string]interface{}{}
	for _, x := range list() {
		m := x.(map[string]interface{})
		got[str(m, "id")] = m
	}
	if len(got) != 2 || got[qbank.ID.String()] != nil {
		t.Fatalf("only Test Series tests are listed: %v", got)
	}
	if str(got[mini.ID.String()], "series_title") != "NEET 2027 Mock Series" || str(got[grand.ID.String()], "kind") != "full" {
		t.Fatalf("rows carry type and series: %v", got)
	}
	if code, _ := e.do("GET", "/admin/series-tests?course_id="+e.w.Course.ID.String(), &e.w.Teacher, nil); code != 403 {
		t.Fatalf("admin only: %d", code)
	}

	// Edit: rename, make it Subject-wise, put it in the series.
	row := e.mustDo(200, "PATCH", "/admin/series-tests/"+grand.ID.String(), a, map[string]interface{}{"title": "Grand Test 1", "kind": "subject", "series_id": sid})
	if str(row, "title") != "Grand Test 1" || str(row, "kind") != "subject" || str(row, "series_id") != sid {
		t.Fatalf("edited: %v", row)
	}
	if code, out := e.do("PATCH", "/admin/series-tests/"+grand.ID.String(), a, map[string]interface{}{"title": "  "}); code != 400 {
		t.Fatalf("a blank name is refused: %d %v", code, out)
	}
	if code, _ := e.do("PATCH", "/admin/series-tests/"+grand.ID.String(), a, map[string]interface{}{"kind": "nonsense"}); code != 400 {
		t.Fatalf("an unknown type is refused: %d", code)
	}
	row = e.mustDo(200, "PATCH", "/admin/series-tests/"+grand.ID.String(), a, map[string]interface{}{"series_id": ""})
	if row["series_id"] != nil {
		t.Fatalf("taken out of the series: %v", row)
	}

	// Delete a live test someone attempted: only that test goes, the series stays.
	e.mustDo(200, "POST", "/tests/"+grand.ID.String()+"/attempts", &e.w.Student, nil)
	e.mustDo(200, "DELETE", "/admin/series-tests/"+grand.ID.String(), a, nil)
	var n int64
	e.db.Model(&models.Test{}).Where("id = ?", grand.ID).Count(&n)
	if n != 0 {
		t.Fatal("test deleted")
	}
	e.db.Model(&models.StudentAttempt{}).Where("test_id = ?", grand.ID).Count(&n)
	if n != 0 {
		t.Fatal("its attempts deleted")
	}
	e.db.Model(&models.TestSeries{}).Where("id = ?", sid).Count(&n)
	if n != 1 {
		t.Fatal("the series stays")
	}
	if l := list(); len(l) != 1 {
		t.Fatalf("one test left: %v", l)
	}
	if code, _ := e.do("DELETE", "/admin/series-tests/"+qbank.ID.String(), a, nil); code != 404 {
		t.Fatalf("a QBank module isn't deleted from here: %d", code)
	}
}
