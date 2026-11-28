/** Home banner rules (CR-004 section 25). Banner images are 16:9 (1280 × 720); keep text and faces in the middle 80%. */
export const BANNER_ASPECT = 16 / 9;
export const BANNER_SIZE_TEXT = '1280 × 720 (16:9). Keep text and faces in the middle.';

const YT = /^https?:\/\/(www\.|m\.)?(youtube\.com\/(watch\?v=|live\/|shorts\/|embed\/)[A-Za-z0-9_-]{6,}|youtu\.be\/[A-Za-z0-9_-]{6,})/;
/** Accepts a YouTube video, live or youtu.be link (same rule as the server). */
export const isYouTubeUrl = (s: string) => s.length <= 300 && YT.test(s.trim());

/** "Live on 2 Dec, 7:00 PM" in the phone's time zone. */
export function liveOnLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?(am|pm)$/i, (m) => ` ${m.trim().toUpperCase()}`);
  return `Live on ${day}, ${time}`;
}

/** "19:00" or "7:00 PM" → [hours, minutes]; null when unreadable. */
export function parseTime(s: string): [number, number] | null {
  const m = /^\s*(\d{1,2}):(\d{2})\s*(am|pm)?\s*$/i.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ap = m[3]?.toLowerCase();
  if (min > 59 || h > 23 || (ap && (h < 1 || h > 12))) return null;
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return [h, min];
}
