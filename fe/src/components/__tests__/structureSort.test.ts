import { gridColumns, sortCards } from '../structureSort';

const items = [
  { name: 'Trauma', done: 0, total: 19 },
  { name: 'General', done: 7, total: 31 },
  { name: 'abdomen', done: 0, total: 0 },
  { name: 'Breast', done: 18, total: 36 },
];

describe('sortCards', () => {
  it('keeps Course Structure order by default', () => {
    expect(sortCards(items, 'default').map((x) => x.name)).toEqual(['Trauma', 'General', 'abdomen', 'Breast']);
  });
  it('sorts by name, ignoring case', () => {
    expect(sortCards(items, 'name').map((x) => x.name)).toEqual(['abdomen', 'Breast', 'General', 'Trauma']);
  });
  it('sorts by share completed, ties in original order', () => {
    expect(sortCards(items, 'most').map((x) => x.name)).toEqual(['Breast', 'General', 'Trauma', 'abdomen']);
    expect(sortCards(items, 'least').map((x) => x.name)).toEqual(['Trauma', 'abdomen', 'General', 'Breast']);
  });
});

describe('gridColumns', () => {
  it('two on a phone, three or four on a tablet', () => {
    expect(gridColumns(390)).toBe(2);
    expect(gridColumns(820)).toBe(3);
    expect(gridColumns(1180)).toBe(4);
  });
});
