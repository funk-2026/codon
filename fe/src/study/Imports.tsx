import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CsvImportScreen } from '@/src/csv/CsvImportScreen';
import { parseFlashcardFile, parsePulseFile, parseSchemaFile, parseStructureFile, type CardCsvRow, type PulseCsvRow, type SchemaCsvRow, type StructureCsvRow } from '@/src/csv/parse';
import { importFlashcards, importPulse, importSchema } from '@/src/api/study';
import { importStructure } from '@/src/api/structure';
import { useWorkingCourse } from '@/src/course/useWorkingCourse';

/** Schema CSV (CR-004 section 3): Course, Subject, Chapter, Topic, then Year | Subtopic | Number of questions repeated. */
export function SchemaImport() {
  const { courseId, course } = useWorkingCourse();
  const qc = useQueryClient();
  const parse = useCallback((t: string) => parseSchemaFile(t, course?.name), [course?.name]);
  return (
    <CsvImportScreen<SchemaCsvRow>
      title="Schema: upload CSV"
      intro="One row per topic. After Course, Subject, Chapter and Topic, repeat Year, Subtopic and Number of questions for each subtopic; add as many groups as you need. Subject, chapter and topic must already be in Course Structure. Uploading again replaces that topic's rows. Write a re-exam year as 2022 Re."
      columns={['Course', 'Subject', 'Chapter', 'Topic', 'Year', 'Subtopic', 'Number of questions', 'Year', 'Subtopic', 'Number of questions', '…']}
      example={'NEET UG,Biology,Cell,Organelles,2023,Mitochondria,2,2022,Ribosome,1'}
      parse={parse}
      submit={async (rows) => {
        const r = await importSchema(courseId!, rows);
        void qc.invalidateQueries({ queryKey: ['schema'] });
        void qc.invalidateQueries({ queryKey: ['managed-topics'] });
        return `Saved ${r.rows} rows for ${r.topics} topics`;
      }}
    />
  );
}

/** Pulse CSV (CR-004 section 4, CR6): text up to 6000 characters and an image from the ZIP, over a chosen scope. */
export function PulseImport() {
  const { courseId, course } = useWorkingCourse();
  const qc = useQueryClient();
  const parse = useCallback((t: string) => parsePulseFile(t, course?.name), [course?.name]);
  return (
    <CsvImportScreen<PulseCsvRow>
      title="Pulse: upload CSV"
      intro="One row per Pulse item. The explanation can be up to 6000 characters; use **bold**, __underline__ and # Heading for formatting. Put the image's file name in Explanation image and add the images as a ZIP. Subject, chapter and topic must already be in Course Structure; the same subtopic uploaded again is updated."
      columns={['Subject', 'Chapter', 'Topic', 'Subtopic name', 'Explanation (text)', 'Explanation image']}
      example={'Biology,Cell,Organelles,Mitochondria,"**Powerhouse** of the cell",mito.png'}
      parse={parse}
      scoped
      imagesOf={(r) => [r.image]}
      submit={async (rows, { scope, bundleKey }) => {
        const r = await importPulse(courseId!, rows.map((x) => ({ subject: x.subject, chapter: x.chapter, topic: x.topic, subtopic: x.subtopic, explanation: x.explanation, image: x.image || undefined })), { scope, bundle_key: bundleKey });
        void qc.invalidateQueries({ queryKey: ['pulse'] });
        void qc.invalidateQueries({ queryKey: ['teacher-pulse'] });
        return { message: `${r.created} added, ${r.updated} updated`, skipped: r.skipped };
      }}
    />
  );
}

/**
 * Flashcard CSV (CR6): one format for admin and teacher, columns matched by heading. One deck per chapter and topic;
 * pictures on the front and back come from the ZIP.
 */
export function FlashcardImport() {
  const { courseId, course } = useWorkingCourse();
  const qc = useQueryClient();
  const parse = useCallback((t: string) => parseFlashcardFile(t, course?.name), [course?.name]);
  return (
    <CsvImportScreen<CardCsvRow>
      title="Flashcards: upload CSV"
      intro="One row per card. Cards are grouped into one deck per chapter and topic. Front and back can each have a picture: put its file name in Front image or Back image and add the images as a ZIP. Use **bold**, __underline__ and # Heading for formatting."
      columns={['Subject', 'Chapter', 'Topic', 'Front', 'Back', 'Front image', 'Back image']}
      example={'Biology,Cell,Organelles,Powerhouse of the cell?,Mitochondria,,mito.png'}
      parse={parse}
      scoped
      imagesOf={(r) => [r.frontImage, r.image]}
      submit={async (rows, { scope, bundleKey }) => {
        const r = await importFlashcards(courseId!, rows.map((x) => ({ subject: x.subject, chapter: x.chapter, topic: x.topic, front: x.front, back: x.back, front_image: x.frontImage || undefined, back_image: x.image || undefined })), { scope, bundle_key: bundleKey });
        void qc.invalidateQueries({ queryKey: ['decks'] });
        return { message: `${r.cards} cards in ${r.decks} deck${r.decks === 1 ? '' : 's'}${r.published ? ', live now' : ', saved as drafts to send for review'}`, skipped: r.skipped };
      }}
    />
  );
}

/** Course Structure CSV (section 15): creates what is missing, in file order; nothing is deleted. */
export function StructureImport() {
  const qc = useQueryClient();
  return (
    <CsvImportScreen<StructureCsvRow>
      title="Course Structure: upload CSV"
      intro="One row per topic. Subjects, chapters and topics that are not there yet are added at the end, in the order of the file; what is already there is left as it is. Edit, move or delete everything afterwards in Course Structure."
      columns={['Course', 'Subject', 'Chapter', 'Topic name']}
      example={'10th Standard,Science,Light,Reflection'}
      parse={parseStructureFile}
      noCourse
      submit={async (rows) => {
        const r = await importStructure(rows);
        void qc.invalidateQueries();
        return `Added ${r.created.subjects} subjects, ${r.created.chapters} chapters and ${r.created.topics} topics`;
      }}
    />
  );
}
