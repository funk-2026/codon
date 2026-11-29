package router_test

import (
	"encoding/json"
	"testing"

	"codon-backend/internal/media"
	"codon-backend/internal/models"
	"codon-backend/internal/services"
)

// CR6: one QBank CSV covers several chapters; each row lands in its chapter's module, rows outside the chosen scope
// or not in the course are skipped and listed.
func TestScopedQBankImport(t *testing.T) {
	e := newEnv(t)
	chemS, chemCh := e.w.Chemistry(t)
	head := "question_text,option_a,option_b,option_c,option_d,correct_option,explanation,subject,chapter,topic,difficulty,source_type,custom_eligible,question_id\n"
	row := func(stem, sub, ch, code string) string {
		return stem + ",a,b,c,d,A,why," + sub + "," + ch + ",,medium,qbank,true," + code + "\n"
	}
	csv := head +
		row("Bio one", e.w.Subject.Name, e.w.Chapter.Name, "S1") +
		row("Bio two", e.w.Subject.Name, e.w.Chapter.Name, "S2") +
		row("Chem one", chemS.Name, chemCh.Name, "S3") +
		row("Nowhere", e.w.Subject.Name, "No such chapter", "S4")
	k := e.key("csv", "scoped.csv")
	e.mem.Put(k, "text/csv", []byte(csv))
	body := map[string]interface{}{"course_id": e.w.Course.ID, "file_key": k, "scope": map[string]interface{}{"chapter_ids": []string{e.w.Chapter.ID.String()}}}
	if code, _ := e.do("POST", "/teacher/qbank/import", &e.w.Teacher, map[string]interface{}{"course_id": e.w.Course.ID, "file_key": k, "scope": map[string]interface{}{}}); code != 400 {
		t.Fatalf("a scope must be chosen: %d", code)
	}
	v := e.runImport(str(e.mustDo(202, "POST", "/teacher/qbank/import", &e.w.Teacher, body), "batch_id"))
	if v.SuccessRows != 2 || v.ErrorRows != 2 {
		t.Fatalf("validate: %+v", v)
	}
	var before int64
	e.db.Model(&models.Test{}).Where("chapter_id = ? AND module_type = 'qbank'", e.w.Chapter.ID).Count(&before)
	if before != 0 {
		t.Fatalf("validating creates nothing: %d modules", before)
	}
	det := e.mustDo(200, "GET", "/teacher/csv-imports/"+v.ID.String(), &e.w.Teacher, nil)
	codes := map[string]bool{}
	for _, x := range det["errors"].([]interface{}) {
		codes[str(x.(map[string]interface{}), "code")] = true
	}
	if !codes["OUT_OF_SCOPE"] || !codes["UNKNOWN_CHAPTER"] {
		t.Fatalf("skipped rows listed with reasons: %v", codes)
	}
	c := e.runImport(str(e.mustDo(202, "POST", "/teacher/csv-imports/"+v.ID.String()+"/commit", &e.w.Teacher, nil), "batch_id"))
	if c.SuccessRows != 2 {
		t.Fatalf("commit: %+v", c)
	}
	var mod models.Test
	e.db.Where("chapter_id = ? AND module_type = 'qbank'", e.w.Chapter.ID).First(&mod)
	if mod.Title != e.w.Chapter.Name || mod.Status != models.StatusDraft || mod.TotalQuestions != 2 {
		t.Fatalf("teacher's new module is a draft named after the chapter: %+v", mod)
	}
	var sum struct {
		Modules []map[string]interface{} `json:"modules"`
	}
	json.Unmarshal(c.Summary, &sum)
	if len(sum.Modules) != 1 || sum.Modules[0]["created"] != true {
		t.Fatalf("report lists the module: %+v", sum)
	}

	// Admin, every subject: the chapter's existing module gets the row, Chemistry gets a new live module.
	csv2 := head + row("Bio three", e.w.Subject.Name, e.w.Chapter.Name, "S5") + row("Chem two", chemS.Name, chemCh.Name, "S6")
	k2 := "csv/" + e.w.Admin.ID.String() + "/all.csv"
	e.mem.Put(k2, "text/csv", []byte(csv2))
	a := e.runImport(str(e.mustDo(202, "POST", "/teacher/qbank/import", &e.w.Admin, map[string]interface{}{"course_id": e.w.Course.ID, "file_key": k2, "mode": "commit", "scope": map[string]interface{}{"all": true}}), "batch_id"))
	if a.SuccessRows != 2 {
		t.Fatalf("admin import: %+v", a)
	}
	e.db.First(&mod, "id = ?", mod.ID)
	if mod.TotalQuestions != 3 {
		t.Fatalf("added to the chapter's module: %+v", mod)
	}
	var chem models.Test
	e.db.Where("chapter_id = ? AND module_type = 'qbank'", chemCh.ID).First(&chem)
	if chem.Status != models.StatusPublished || chem.TotalQuestions != 1 {
		t.Fatalf("admin's new module goes live: %+v", chem)
	}
}

// CR6: Pulse and Flashcards take images from a ZIP and a scope; the good rows go in, the rest are listed.
func TestPulseAndFlashcardZipScope(t *testing.T) {
	e := newEnv(t)
	a := &e.w.Admin
	chemS, chemCh := e.w.Chemistry(t)
	zipKey := "import_bundle/" + a.ID.String() + "/imgs.zip"
	e.mem.Put(zipKey, "application/zip", zipOf(map[string][]byte{"images/heat.png": pngBytes(40, 40, false), "images/q.png": pngBytes(20, 20, false)}))
	scope := map[string]interface{}{"subject_ids": []string{e.w.Subject.ID.String()}}
	out := e.mustDo(200, "POST", "/teacher/pulse/import", a, map[string]interface{}{"course_id": e.w.Course.ID, "bundle_key": zipKey, "scope": scope, "rows": []map[string]interface{}{
		{"subject": e.w.Subject.Name, "chapter": e.w.Chapter.Name, "subtopic": "Heat", "explanation": "Heat flows.", "image": "heat.png"},
		{"subject": e.w.Subject.Name, "chapter": e.w.Chapter.Name, "subtopic": "Ghost", "explanation": "x", "image": "missing.png"},
		{"subject": chemS.Name, "chapter": chemCh.Name, "subtopic": "Bonds", "explanation": "y"},
	}})
	if num(out, "created") != 1 || len(out["skipped"].([]interface{})) != 2 {
		t.Fatalf("pulse: %v", out)
	}
	var p models.PulseItem
	e.db.Where("title = ?", "Heat").First(&p)
	if p.MediaID == nil {
		t.Fatalf("image from the ZIP attached: %+v", p)
	}
	cards := e.mustDo(200, "POST", "/teacher/flashcards/import", a, map[string]interface{}{"course_id": e.w.Course.ID, "bundle_key": zipKey,
		"scope": map[string]interface{}{"chapter_ids": []string{e.w.Chapter.ID.String()}}, "rows": []map[string]interface{}{
			{"subject": e.w.Subject.Name, "chapter": e.w.Chapter.Name, "front": "", "front_image": "q.png", "back": "Answer", "back_image": "heat.png"},
			{"subject": chemS.Name, "chapter": chemCh.Name, "front": "Out", "back": "of scope"},
		}})
	if num(cards, "cards") != 1 || len(cards["skipped"].([]interface{})) != 1 {
		t.Fatalf("flashcards: %v", cards)
	}
	var fc models.Flashcard
	e.db.Order("created_at DESC").First(&fc)
	if !contains(fc.Front, "media:") || !contains(fc.Back, "media:") {
		t.Fatalf("front and back images: %+v", fc)
	}
	if code, _ := e.do("POST", "/teacher/pulse/import", a, map[string]interface{}{"course_id": e.w.Course.ID, "scope": scope, "rows": []map[string]interface{}{
		{"subject": chemS.Name, "chapter": chemCh.Name, "subtopic": "Only out", "explanation": "y"}}}); code != 422 {
		t.Fatalf("nothing to import is still refused: %d", code)
	}
}

// CR6: subject and chapter icons (PNG, JPG or a safe SVG) and the QBank tile's question counts.
func TestStructureIconsAndQBankCounts(t *testing.T) {
	e := newEnv(t)
	good := []byte(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect x="140" y="140" width="232" height="232" rx="24" fill="none" stroke="#3FA9D6" stroke-width="24"/></svg>`)
	if !media.SafeSVG(good) {
		t.Fatal("a plain line icon is safe")
	}
	for _, bad := range []string{
		`<svg><script>alert(1)</script></svg>`, `<svg onload="x()"></svg>`, `<svg><image href="https://evil/x.png"/></svg>`,
		`<!DOCTYPE svg [<!ENTITY x "y">]><svg></svg>`, `<svg><a href="javascript:x()"/></svg>`, `<svg><foreignObject/></svg>`,
	} {
		if media.SafeSVG([]byte(bad)) {
			t.Fatalf("unsafe SVG accepted: %s", bad)
		}
	}
	icon := models.MediaAsset{OwnerID: e.w.Teacher.ID, Purpose: "structure_icon", StorageKey: "media/structure_icon/x.svg", DisplayKey: "media/structure_icon/x.svg",
		ThumbKey: "media/structure_icon/x.svg", Mime: "image/svg+xml", Status: models.MediaReady, Width: 512, Height: 512}
	e.db.Create(&icon)
	other := models.MediaAsset{OwnerID: e.w.Teacher.ID, Purpose: "question_image", StorageKey: "k", Status: models.MediaReady}
	e.db.Create(&other)
	path := "/teacher/structure/subject/" + e.w.Subject.ID.String() + "/icon"
	if code, _ := e.do("PUT", path, &e.w.Teacher, map[string]interface{}{"media_id": other.ID}); code < 400 {
		t.Fatalf("only an icon upload can be an icon: %d", code)
	}
	e.mustDo(200, "PUT", path, &e.w.Teacher, map[string]interface{}{"media_id": icon.ID})
	cur := e.mustDo(200, "GET", "/courses/"+e.w.Course.ID.String()+"/curriculum", &e.w.Student, nil)
	m := cur["media"].(map[string]interface{})[icon.ID.String()].(map[string]interface{})
	if str(m, "mime") != "image/svg+xml" {
		t.Fatalf("icon resolved with its type: %v", m)
	}
	e.mustDo(200, "PUT", path, &e.w.Teacher, map[string]interface{}{"media_id": ""})
	var sub models.Subject
	e.db.First(&sub, "id = ?", e.w.Subject.ID)
	if sub.IconMediaID != nil {
		t.Fatal("empty media_id removes the icon")
	}

	// QBank tile: attempted / total questions.
	test := e.w.Test(t, models.ModuleQBank, 3, true)
	id, _ := startAttempt(e, test)
	var qs []models.Question
	e.db.Where("test_id = ?", test.ID).Order("order_index").Find(&qs)
	e.mustDo(200, "PUT", "/attempts/"+id+"/answers/"+qs[0].ID.String(), &e.w.Student, map[string]interface{}{"selected_option": "B"})
	ov := e.mustDo(200, "GET", "/qbank/overview?course_id="+e.w.Course.ID.String(), &e.w.Student, nil)
	for _, x := range ov["subjects"].([]interface{}) {
		s := x.(map[string]interface{})
		if str(s, "subject_id") == e.w.Subject.ID.String() && (num(s, "questions_total") != 3 || num(s, "questions_attempted") != 1) {
			t.Fatalf("question counts: %v", s)
		}
	}
	_ = services.OutOfScopeMsg
}

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
