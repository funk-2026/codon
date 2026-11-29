-- CR6: a round icon per subject and chapter, shown on the Video and QBank tabs (PNG, JPG or a checked SVG).
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS icon_media_id uuid;
ALTER TABLE chapters ADD COLUMN IF NOT EXISTS icon_media_id uuid;

-- CR6: one QBank CSV can cover many chapters. Such an import is not tied to one test: it records the course and the
-- scope chosen in the upload screen, and files each row into its chapter's QBank module.
ALTER TABLE csv_import_batches ALTER COLUMN test_id DROP NOT NULL;
ALTER TABLE csv_import_batches ADD COLUMN IF NOT EXISTS course_id uuid;
ALTER TABLE csv_import_batches ADD COLUMN IF NOT EXISTS scope jsonb;

-- The same picture can now be uploaded once per purpose (a Pulse image and a flashcard image from one ZIP), since
-- content checks that an image's purpose matches where it is used.
DROP INDEX IF EXISTS uq_media_owner_sha;
CREATE UNIQUE INDEX IF NOT EXISTS uq_media_owner_purpose_sha ON media_assets (owner_id, purpose, sha256)
  WHERE sha256 <> '' AND status <> 'rejected';
