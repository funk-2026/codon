/**
 * CSV for the PM's uploads (CR-004 sections 3, 4, 5, 15, 22). RFC 4180: quoted cells may hold commas, quotes ("") and
 * real line breaks. Columns are found by their heading (case and spacing ignored), so the column order in the file
 * does not matter, except for Schema's repeating Year | Subtopic | Number of questions groups.
 */

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export type CsvResult<T> = { rows: T[]; errors: string[] };

/** Finds each wanted column by any of its names; reports missing compulsory headings. */
function columns(header: string[], wanted: Record<string, { names: string[]; required: boolean }>) {
  const idx: Record<string, number> = {};
  const missing: string[] = [];
  const keys = header.map(key);
  for (const [field, spec] of Object.entries(wanted)) {
    const i = keys.findIndex((k) => spec.names.map(key).includes(k));
    if (i >= 0) idx[field] = i;
    else if (spec.required) missing.push(spec.names[0]);
  }
  return { idx, missing };
}

const cellOf = (r: string[], i: number | undefined) => (i === undefined ? '' : (r[i] ?? '').trim());
const lineNo = (i: number) => `Row ${i + 1}`; // the header is row 1

function checkCourse(course: string, expected: string | undefined, errors: string[], i: number) {
  if (expected && course && key(course) !== key(expected)) errors.push(`${lineNo(i)}: Course is "${course}" but you are working in ${expected}`);
}

// ── Schema: Course | Subject | Chapter | Topic | (Year | Subtopic | Number of questions) repeated ─────────────
export type SchemaCsvRow = { subject: string; chapter: string; topic: string; year: string; subtopic: string; questions: number };

export function parseSchemaFile(text: string, course?: string): CsvResult<SchemaCsvRow> {
  const all = parseCsv(text);
  const errors: string[] = [];
  const rows: SchemaCsvRow[] = [];
  if (all.length < 2) return { rows, errors: ['The file needs a heading row and at least one row.'] };
  const header = all[0].map(key);
  const at = (n: string) => header.indexOf(key(n));
  const ci = at('course'), si = at('subject'), chi = at('chapter'), ti = at('topic');
  if (si < 0 || chi < 0 || ti < 0) return { rows, errors: ['Headings must include Course, Subject, Chapter and Topic.'] };
  // every Year column starts a group: Year, Subtopic, Number of questions
  const groups: [number, number, number][] = [];
  header.forEach((h, i) => {
    if (h === 'year' || /^year \d+$/.test(h)) groups.push([i, i + 1, i + 2]);
  });
  if (groups.length === 0) return { rows, errors: ['Add at least one Year | Subtopic | Number of questions group.'] };
  all.slice(1).forEach((r, n) => {
    const i = n + 1;
    checkCourse(cellOf(r, ci < 0 ? undefined : ci), course, errors, i);
    const subject = cellOf(r, si), chapter = cellOf(r, chi), topic = cellOf(r, ti);
    if (!subject || !chapter || !topic) {
      errors.push(`${lineNo(i)}: Subject, Chapter and Topic are needed`);
      return;
    }
    let any = false;
    groups.forEach(([y, s, q], g) => {
      const year = cellOf(r, y), subtopic = cellOf(r, s), qs = cellOf(r, q);
      if (!year && !subtopic && !qs) return; // an empty group at the end of a short row
      any = true;
      const num = Number(qs || '0');
      if (!/^\d{4}( re)?$/i.test(year)) errors.push(`${lineNo(i)}, group ${g + 1}: Year must look like 2022 or 2022 Re`);
      else if (!Number.isInteger(num) || num < 0) errors.push(`${lineNo(i)}, group ${g + 1}: Number of questions must be a whole number`);
      else rows.push({ subject, chapter, topic, year, subtopic, questions: num });
    });
    if (!any) errors.push(`${lineNo(i)}: no Year | Subtopic | Number of questions filled`);
  });
  return { rows, errors };
}

// ── Pulse: Course | Subject | Chapter | Topic | Subtopic name | Explanation | Explanation image ───────────────
export type PulseCsvRow = { subject: string; chapter: string; topic: string; subtopic: string; explanation: string; image: string };
export const PULSE_MAX = 6000;

export function parsePulseFile(text: string, course?: string): CsvResult<PulseCsvRow> {
  const all = parseCsv(text);
  if (all.length < 2) return { rows: [], errors: ['The file needs a heading row and at least one row.'] };
  const { idx, missing } = columns(all[0], {
    course: { names: ['Course'], required: false }, subject: { names: ['Subject'], required: true }, chapter: { names: ['Chapter'], required: true },
    topic: { names: ['Topic'], required: false }, subtopic: { names: ['Subtopic name', 'Subtopic'], required: true },
    explanation: { names: ['Explanation (text)', 'Explanation', 'Explanation text', 'Text'], required: true }, image: { names: ['Explanation image', 'Image', 'Picture'], required: false },
  });
  if (missing.length) return { rows: [], errors: [`Missing headings: ${missing.join(', ')}`] };
  const rows: PulseCsvRow[] = [];
  const errors: string[] = [];
  all.slice(1).forEach((r, n) => {
    const i = n + 1;
    checkCourse(cellOf(r, idx.course), course, errors, i);
    const row = { subject: cellOf(r, idx.subject), chapter: cellOf(r, idx.chapter), topic: cellOf(r, idx.topic), subtopic: cellOf(r, idx.subtopic), explanation: cellOf(r, idx.explanation), image: cellOf(r, idx.image) };
    if (!row.subject || !row.chapter || !row.subtopic) errors.push(`${lineNo(i)}: Subject, Chapter and Subtopic name are needed`);
    else if (row.explanation.length > PULSE_MAX) errors.push(`${lineNo(i)}: Explanation is ${row.explanation.length} characters; the limit is 6000`);
    else if (!row.explanation && !row.image) errors.push(`${lineNo(i)}: add an Explanation or an Explanation image`);
    else rows.push(row);
  });
  return { rows, errors };
}

// ── Flashcards: Course | Subject | Chapter | Topic | Front | Back | Back image ─────────────────────────────────
export type CardCsvRow = { subject: string; chapter: string; topic: string; front: string; back: string; image: string; frontImage: string };

export function parseFlashcardFile(text: string, course?: string): CsvResult<CardCsvRow> {
  const all = parseCsv(text);
  if (all.length < 2) return { rows: [], errors: ['The file needs a heading row and at least one row.'] };
  const { idx, missing } = columns(all[0], {
    course: { names: ['Course'], required: false }, subject: { names: ['Subject'], required: true }, chapter: { names: ['Chapter'], required: true },
    topic: { names: ['Topic'], required: false }, front: { names: ['Front', 'Question', 'Front text'], required: true }, back: { names: ['Back', 'Answer', 'Back text'], required: true },
    image: { names: ['Back image', 'Image', 'Explanation image'], required: false }, frontImage: { names: ['Front image', 'Question image'], required: false },
  });
  if (missing.length) return { rows: [], errors: [`Missing headings: ${missing.join(', ')}`] };
  const rows: CardCsvRow[] = [];
  const errors: string[] = [];
  all.slice(1).forEach((r, n) => {
    const i = n + 1;
    checkCourse(cellOf(r, idx.course), course, errors, i);
    const row = { subject: cellOf(r, idx.subject), chapter: cellOf(r, idx.chapter), topic: cellOf(r, idx.topic), front: cellOf(r, idx.front), back: cellOf(r, idx.back), image: cellOf(r, idx.image), frontImage: cellOf(r, idx.frontImage) };
    if (!row.subject || !row.chapter) errors.push(`${lineNo(i)}: Subject and Chapter are needed`);
    else if ((!row.front && !row.frontImage) || (!row.back && !row.image)) errors.push(`${lineNo(i)}: Front and Back are needed`);
    else rows.push(row);
  });
  return { rows, errors };
}

// ── Course Structure: Course | Subject | Chapter | Topic name ────────────────────────────────────────────────
export type StructureCsvRow = { course: string; subject: string; chapter: string; topic: string };

export function parseStructureFile(text: string): CsvResult<StructureCsvRow> {
  const all = parseCsv(text);
  if (all.length < 2) return { rows: [], errors: ['The file needs a heading row and at least one row.'] };
  const { idx, missing } = columns(all[0], {
    course: { names: ['Course'], required: true }, subject: { names: ['Subject'], required: true },
    chapter: { names: ['Chapter'], required: true }, topic: { names: ['Topic name', 'Topic'], required: false },
  });
  if (missing.length) return { rows: [], errors: [`Missing headings: ${missing.join(', ')}`] };
  const rows: StructureCsvRow[] = [];
  const errors: string[] = [];
  all.slice(1).forEach((r, n) => {
    const row = { course: cellOf(r, idx.course), subject: cellOf(r, idx.subject), chapter: cellOf(r, idx.chapter), topic: cellOf(r, idx.topic) };
    if (!row.course || !row.subject || !row.chapter) errors.push(`${lineNo(n + 1)}: Course, Subject and Chapter are needed`);
    else rows.push(row);
  });
  return { rows, errors };
}

// ── Video timestamps: Subject | Chapter | Topic | Timestamp (one file per video) ─────────────────────────────
export type TimestampRow = { time: string; label: string };
export const CLOCK_RE = /^(\d{1,2}:)?\d{1,2}:[0-5]\d$/;

export function parseTimestampFile(text: string): CsvResult<TimestampRow> {
  const all = parseCsv(text);
  if (all.length < 2) return { rows: [], errors: ['The file needs a heading row and at least one row.'] };
  const { idx, missing } = columns(all[0], {
    subject: { names: ['Subject'], required: false }, chapter: { names: ['Chapter'], required: false },
    topic: { names: ['Topic', 'Label'], required: true }, time: { names: ['Timestamp', 'Time'], required: true },
  });
  if (missing.length) return { rows: [], errors: [`Missing headings: ${missing.join(', ')}`] };
  const rows: TimestampRow[] = [];
  const errors: string[] = [];
  all.slice(1).forEach((r, n) => {
    const time = cellOf(r, idx.time), label = cellOf(r, idx.topic);
    if (!CLOCK_RE.test(time)) errors.push(`${lineNo(n + 1)}: Timestamp must look like 02:15 or 1:02:15`);
    else if (!label) errors.push(`${lineNo(n + 1)}: Topic is needed`);
    else rows.push({ time, label });
  });
  return { rows, errors };
}

/** "02:15" → 135; "1:02:15" → 3735; null when unreadable. */
export function clockToSeconds(s: string): number | null {
  if (!CLOCK_RE.test(s.trim())) return null;
  return s.trim().split(':').reduce((t, p) => t * 60 + Number(p), 0);
}

/** 135 → "02:15"; 3735 → "1:02:15". */
export function secondsToClock(n: number): string {
  const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), s = n % 60;
  const two = (x: number) => String(x).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}
