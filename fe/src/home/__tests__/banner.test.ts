import { isYouTubeUrl, parseTime } from '../banner';

describe('banner rules', () => {
  it('accepts YouTube links only', () => {
    expect(isYouTubeUrl('https://youtu.be/aqz-KE-bpKQ')).toBe(true);
    expect(isYouTubeUrl('https://www.youtube.com/live/aqz-KE-bpKQ')).toBe(true);
    expect(isYouTubeUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ')).toBe(true);
    expect(isYouTubeUrl('https://vimeo.com/123')).toBe(false);
  });
  it('reads 24-hour and AM/PM times', () => {
    expect(parseTime('19:00')).toEqual([19, 0]);
    expect(parseTime('7:30 PM')).toEqual([19, 30]);
    expect(parseTime('12:05 am')).toEqual([0, 5]);
    expect(parseTime('25:00')).toBeNull();
  });
});
