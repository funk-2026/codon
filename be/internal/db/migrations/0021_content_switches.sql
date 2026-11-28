-- Course Structure on/off switches per content type (CR additions A1). A type listed here is hidden from students
-- for that subject (every chapter) or that chapter. Nothing is deleted; switching it back on shows it again.
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS hidden_types text[] NOT NULL DEFAULT '{}';
ALTER TABLE chapters ADD COLUMN IF NOT EXISTS hidden_types text[] NOT NULL DEFAULT '{}';
