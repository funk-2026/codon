-- 0020 - CR-004 (27 Nov 2026). Idempotent.

-- Teacher course access: NULL means All Courses, otherwise the one course the teacher works in.
ALTER TABLE users ADD COLUMN IF NOT EXISTS teacher_course_id uuid;

-- Schema: the number of questions expected in the exam, typed by the PM, at subject, chapter and topic level.
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS expected_questions integer;
ALTER TABLE chapters ADD COLUMN IF NOT EXISTS expected_questions integer;
ALTER TABLE topics ADD COLUMN IF NOT EXISTS expected_questions integer;

-- One topic list: Schema topics become the Course Structure topics. A Schema topic whose chapter already has a
-- topic of the same name merges into it; the rest are copied with their own id. Year rows and student statuses
-- follow the topic. Schema topics whose chapter no longer exists are dropped (they could never be shown).
DO $$
BEGIN
  IF to_regclass('schema_topics') IS NOT NULL THEN
    INSERT INTO topics (id, chapter_id, name, order_index, created_at)
    SELECT st.id, st.chapter_id, st.name, st.order_index, COALESCE(st.created_at, now())
    FROM schema_topics st
    WHERE EXISTS (SELECT 1 FROM chapters c WHERE c.id = st.chapter_id)
      AND NOT EXISTS (SELECT 1 FROM topics t WHERE t.chapter_id = st.chapter_id AND lower(t.name) = lower(st.name))
      AND NOT EXISTS (SELECT 1 FROM topics t WHERE t.id = st.id);

    UPDATE schema_years y SET topic_id = t.id
    FROM schema_topics st JOIN topics t ON t.chapter_id = st.chapter_id AND lower(t.name) = lower(st.name)
    WHERE y.topic_id = st.id AND t.id <> st.id;

    INSERT INTO schema_statuses (user_id, topic_id, status, confident_at, updated_at)
    SELECT s.user_id, t.id, s.status, s.confident_at, s.updated_at
    FROM schema_statuses s JOIN schema_topics st ON st.id = s.topic_id
    JOIN topics t ON t.chapter_id = st.chapter_id AND lower(t.name) = lower(st.name)
    WHERE t.id <> st.id
    ON CONFLICT DO NOTHING;
    DELETE FROM schema_statuses s USING schema_topics st, topics t
    WHERE s.topic_id = st.id AND t.chapter_id = st.chapter_id AND lower(t.name) = lower(st.name) AND t.id <> st.id;

    ALTER TABLE schema_topics RENAME TO schema_topics_legacy;
  END IF;
END $$;
DELETE FROM schema_years WHERE topic_id NOT IN (SELECT id FROM topics);
DELETE FROM schema_statuses WHERE topic_id NOT IN (SELECT id FROM topics);

-- Pulse: a topic, and an explanation image beside the text.
ALTER TABLE pulse_items ADD COLUMN IF NOT EXISTS topic_id uuid;
ALTER TABLE pulse_items ADD COLUMN IF NOT EXISTS media_id uuid;

-- Flashcards: a deck may belong to one topic (the CSV makes one deck per chapter and topic).
ALTER TABLE flashcard_decks ADD COLUMN IF NOT EXISTS topic_id uuid;

-- QBank: the PM's own question code (question_id in the CSV), unique inside a course.
ALTER TABLE questions ADD COLUMN IF NOT EXISTS external_id text;
CREATE INDEX IF NOT EXISTS idx_questions_external_id ON questions (lower(external_id)) WHERE external_id IS NOT NULL;

-- Video timestamps: typed by hand or uploaded as one CSV per video.
CREATE TABLE IF NOT EXISTS video_timestamps (
    id              uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    content_item_id uuid NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
    seconds         integer NOT NULL,
    label           text NOT NULL,
    position        integer NOT NULL DEFAULT 0,
    created_at      timestamptz
);
CREATE INDEX IF NOT EXISTS idx_video_timestamps_item ON video_timestamps (content_item_id);

-- Brain Hack: per course, the article template fields, and uploaded videos played in the lecture player.
ALTER TABLE brain_hacks ADD COLUMN IF NOT EXISTS course_id uuid;
ALTER TABLE brain_hacks ADD COLUMN IF NOT EXISTS intro text NOT NULL DEFAULT '';
ALTER TABLE brain_hacks ADD COLUMN IF NOT EXISTS takeaway text NOT NULL DEFAULT '';
ALTER TABLE brain_hacks ADD COLUMN IF NOT EXISTS author_line text NOT NULL DEFAULT '';
ALTER TABLE brain_hacks ADD COLUMN IF NOT EXISTS video_file_key text NOT NULL DEFAULT '';
ALTER TABLE brain_hacks ADD COLUMN IF NOT EXISTS order_index integer NOT NULL DEFAULT 0;
UPDATE brain_hacks SET course_id = (SELECT id FROM courses WHERE slug = 'neet-ug') WHERE course_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_brain_hacks_course ON brain_hacks (course_id);

-- Home banner: a YouTube link and a "Live on" time.
ALTER TABLE home_updates ADD COLUMN IF NOT EXISTS youtube_url text NOT NULL DEFAULT '';
ALTER TABLE home_updates ADD COLUMN IF NOT EXISTS live_at timestamptz;

-- Board papers: Board > Subject > PDFs, created by the admin per course.
CREATE TABLE IF NOT EXISTS board_paper_boards (
    id          uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    course_id   uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    name        text NOT NULL,
    order_index integer NOT NULL DEFAULT 0,
    created_at  timestamptz,
    updated_at  timestamptz
);
CREATE INDEX IF NOT EXISTS idx_board_paper_boards_course ON board_paper_boards (course_id);
CREATE TABLE IF NOT EXISTS board_paper_subjects (
    id          uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    board_id    uuid NOT NULL REFERENCES board_paper_boards(id) ON DELETE CASCADE,
    name        text NOT NULL,
    order_index integer NOT NULL DEFAULT 0,
    created_at  timestamptz,
    updated_at  timestamptz
);
CREATE INDEX IF NOT EXISTS idx_board_paper_subjects_board ON board_paper_subjects (board_id);
ALTER TABLE reference_docs ADD COLUMN IF NOT EXISTS board_subject_id uuid;
ALTER TABLE reference_docs ADD COLUMN IF NOT EXISTS order_index integer NOT NULL DEFAULT 0;

-- Existing Class 10 board PDFs move under their board and subject in the 10th Standard course.
DO $$
DECLARE
  c10 uuid := (SELECT id FROM courses WHERE slug = '10th-standard');
BEGIN
  IF c10 IS NOT NULL THEN
    INSERT INTO board_paper_boards (course_id, name, order_index, created_at, updated_at)
    SELECT DISTINCT c10, COALESCE(NULLIF(trim(d.board), ''), 'Other'), 0, now(), now()
    FROM reference_docs d
    WHERE d.kind IN ('pattern', 'past_paper', 'practice_paper', 'weightage')
      AND NOT EXISTS (SELECT 1 FROM board_paper_boards b WHERE b.course_id = c10 AND lower(b.name) = lower(COALESCE(NULLIF(trim(d.board), ''), 'Other')));
    INSERT INTO board_paper_subjects (board_id, name, order_index, created_at, updated_at)
    SELECT DISTINCT b.id, COALESCE(NULLIF(trim(d.subject), ''), 'General'), 0, now(), now()
    FROM reference_docs d JOIN board_paper_boards b ON b.course_id = c10 AND lower(b.name) = lower(COALESCE(NULLIF(trim(d.board), ''), 'Other'))
    WHERE d.kind IN ('pattern', 'past_paper', 'practice_paper', 'weightage')
      AND NOT EXISTS (SELECT 1 FROM board_paper_subjects s WHERE s.board_id = b.id AND lower(s.name) = lower(COALESCE(NULLIF(trim(d.subject), ''), 'General')));
    UPDATE reference_docs d SET board_subject_id = s.id, kind = 'board_paper'
    FROM board_paper_boards b JOIN board_paper_subjects s ON s.board_id = b.id
    WHERE b.course_id = c10 AND d.kind IN ('pattern', 'past_paper', 'practice_paper', 'weightage')
      AND lower(b.name) = lower(COALESCE(NULLIF(trim(d.board), ''), 'Other'))
      AND lower(s.name) = lower(COALESCE(NULLIF(trim(d.subject), ''), 'General'));
  END IF;
END $$;

-- Plans: a free trial plan per course (first card, active by default) and an admin-set order for Plan A, B, C.
ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS is_trial boolean NOT NULL DEFAULT false;
ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS order_index integer NOT NULL DEFAULT 0;
INSERT INTO subscription_plans (id, name, course_id, duration_days, price_paise, currency, benefits, is_active, is_trial, order_index, created_by, created_at, updated_at)
SELECT gen_random_uuid(), 'Free for 3 days', c.id, 3, 0, 'INR', ARRAY['Full access to this course for 3 days'], true, true, 0,
       u.id, now(), now()
FROM courses c
CROSS JOIN LATERAL (SELECT id FROM users ORDER BY (role = 'admin') DESC, created_at LIMIT 1) u
WHERE c.is_active AND NOT EXISTS (SELECT 1 FROM subscription_plans p WHERE p.course_id = c.id AND p.is_trial);
