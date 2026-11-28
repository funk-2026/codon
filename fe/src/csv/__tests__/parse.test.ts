import { clockToSeconds, parseCsv, parseFlashcardFile, parsePulseFile, parseSchemaFile, parseStructureFile, parseTimestampFile, secondsToClock } from '../parse';

describe('parseCsv', () => {
  it('keeps commas, quotes and line breaks inside quotes', () => {
    expect(parseCsv('a,"b, c","say ""hi""","two\nlines"\r\n1,2,3,4\n\n')).toEqual([['a', 'b, c', 'say "hi"', 'two\nlines'], ['1', '2', '3', '4']]);
  });
});

describe('Schema file (CR-004 section 3)', () => {
  const head = 'Course,Subject,Chapter,Topic,Year,Subtopic,Number of questions,Year,Subtopic,Number of questions,Year,Subtopic,Number of questions\n';
  it('keeps every subtopic group, not only the first', () => {
    const r = parseSchemaFile(head + 'NEET UG,Biology,Cell,Organelles,2023,Mitochondria,2,2022,Ribosome,1,2021,Golgi,3\n', 'NEET UG');
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => x.subtopic)).toEqual(['Mitochondria', 'Ribosome', 'Golgi']);
  });
  it('allows short rows and reports bad years and another course', () => {
    const r = parseSchemaFile(head + 'NEET UG,Biology,Cell,Organelles,2023,,4\nClass 10,Bio,Cell,X,20x3,,1\n', 'NEET UG');
    expect(r.rows).toHaveLength(1);
    expect(r.errors).toHaveLength(2);
  });
});

describe('Pulse file (section 4)', () => {
  it('reads text and image and refuses over 6000 characters', () => {
    const long = 'a'.repeat(6001);
    const r = parsePulseFile(`Course,Subject,Chapter,Topic,Subtopic name,Explanation (text),Explanation image\nNEET UG,Biology,Cell,Organelles,Mitochondria,"Power, house",mito.png\nNEET UG,Biology,Cell,Organelles,Long,${long},\n`);
    expect(r.rows).toEqual([{ subject: 'Biology', chapter: 'Cell', topic: 'Organelles', subtopic: 'Mitochondria', explanation: 'Power, house', image: 'mito.png' }]);
    expect(r.errors[0]).toMatch(/6000/);
  });
});

describe('Flashcard and structure files (sections 5, 15)', () => {
  it('reads cards with an image on the back', () => {
    const r = parseFlashcardFile('Course,Subject,Chapter,Topic,Front,Back,Back image\nNEET UG,Biology,Cell,,Q?,A,a.png\n');
    expect(r.rows[0]).toMatchObject({ front: 'Q?', back: 'A', image: 'a.png', topic: '' });
  });
  it('reads structure rows in any column order', () => {
    const r = parseStructureFile('Topic name,Chapter,Subject,Course\nReflection,Light,Science,Class 10\n');
    expect(r.rows).toEqual([{ course: 'Class 10', subject: 'Science', chapter: 'Light', topic: 'Reflection' }]);
  });
});

describe('Timestamps (section 22)', () => {
  it('reads one video file and converts clocks', () => {
    const r = parseTimestampFile('Subject,Chapter,Topic,Timestamp\nAnatomy,Heart,Introduction,00:00\nAnatomy,Heart,Blood supply,08:40\nAnatomy,Heart,Bad,8:4\n');
    expect(r.rows).toEqual([{ time: '00:00', label: 'Introduction' }, { time: '08:40', label: 'Blood supply' }]);
    expect(r.errors).toHaveLength(1);
    expect(clockToSeconds('1:02:15')).toBe(3735);
    expect(secondsToClock(135)).toBe('02:15');
    expect(secondsToClock(3735)).toBe('1:02:15');
  });
});
