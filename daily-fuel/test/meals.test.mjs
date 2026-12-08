import assert from 'node:assert/strict';
import test from 'node:test';
import { dateKey, normalizeMeal, parseDate, parseImport, readBackup, encodeBackup, mergeMeals, countConflictingAdds, shiftDay, summarize } from '../meals.mjs';

const date = '2024-03-10';
const meal = (name, nutrients = {}, day = date) => normalizeMeal({ name, date: day, ...nutrients });

test('local dates, daylight saving transitions, and strict dates', () => {
  assert.equal(dateKey(new Date(2024, 2, 10, 0, 30)), date);
  assert.equal(shiftDay(date, -1), '2024-03-09');
  assert.equal(shiftDay(date, 1), '2024-03-11');
  assert.equal(parseDate('March 10, 2024'), date);
  assert.equal(parseDate('3/10/2024'), date);
  assert.equal(parseDate('2024-03-10T01:30:00-05:00'), date);
  assert.throws(() => parseDate('2024-02-30'));
});

test('unknown, zero, partial and estimated values stay distinct per day and nutrient', () => {
  const entries = [
    meal('A', { calories: 420, protein: 26, estimated: { calories: true } }),
    meal('B', { calories: 0 }),
    meal('C'),
    meal('D', { calories: 300, protein: 30 }, '2024-03-11'),
  ];
  const { meals, totals } = summarize(entries, date);
  assert.equal(meals.length, 3);
  assert.deepEqual(totals, {
    calories: { value: 420, missing: 1, estimated: true },
    protein: { value: 26, missing: 2, estimated: false },
  });
  assert.deepEqual(summarize([meal('A')], date).totals.protein, { value: null, missing: 1, estimated: false });
  assert.deepEqual(summarize([meal('A', { protein: 0 })], date).totals.protein, { value: 0, missing: 0, estimated: false });
  assert.deepEqual(summarize([], date).totals.calories, { value: null, missing: 0, estimated: false });
  assert.throws(() => meal('A', { protein: -5 }));
  assert.throws(() => meal('A', { calories: Infinity }));
});

test('CSV handles Notion-style headers, quoting, multiline names, estimates and missing fields', async () => {
  const imported = await parseImport('\uFEFFDate,Meal Name,Calories (kcal),Protein (g),Estimated\r\n'
    + '"March 10, 2024","Oats, ""yogurt""\n and fruit","~1,000",,\r\n'
    + '2024-03-11,Soup,0,20 g,true\r\n');
  assert.deepEqual(imported.meals.map(({ id, ...entry }) => entry), [
    meal('Oats, "yogurt"\n and fruit', { calories: 1000, estimated: { calories: true } }),
    meal('Soup', { calories: 0, protein: 20, estimated: { calories: true, protein: true } }, '2024-03-11'),
  ]);
  await assert.rejects(parseImport('Date,Name,Protein\n2024-02-30,A,12'), /CSV row 2/);
  await assert.rejects(parseImport('Date,Name,Protein\n2024-03-10,A,-12'), /CSV row 2/);
  await assert.rejects(parseImport('Date,Name,Protein\n2024-03-10,"open'), /unclosed/);
});

test('reimport keeps separate duplicate rows and never re-adds edited imports', async () => {
  const csv = 'Date,Name,Protein\n2024-03-10,Soup,\n2024-03-10,Soup,';
  const firstImport = mergeMeals([], await parseImport(csv));
  assert.equal(firstImport.length, 2);
  const edited = [{ ...firstImport[0], protein: 12 }, firstImport[1]];
  assert.deepEqual(mergeMeals(edited, await parseImport(csv)), edited);
  const backup = encodeBackup(edited);
  assert.deepEqual(readBackup(backup), edited);
  assert.deepEqual(mergeMeals(edited, await parseImport(backup)), edited);
});

test('a browser backup larger than the former 2 MB import limit can be restored', async () => {
  const entries = Array.from({ length: 8_000 }, (_, i) => ({
    id: String(i), ...meal('A'.repeat(180), { calories: 20, protein: 4 }),
  }));
  const backup = encodeBackup(entries);
  assert.ok(new Blob([backup]).size > 2_000_000);
  assert.deepEqual((await parseImport(backup)).meals, entries);
});

test('a backup with corrected values can update a matching meal ID', async () => {
  const original = [{ id: 'a', ...meal('Soup', { calories: 100 }) }];
  const backup = encodeBackup([{ id: 'a', ...meal('Soup', { calories: 100, protein: 12 }) }]);
  const merged = mergeMeals(original, await parseImport(backup));
  assert.equal(merged.length, 1);
  assert.equal(merged[0].protein, 12);
  assert.equal(original[0].protein, null);
});

test('flag a changed amount for an existing same-day meal, not an exact repeat or a different day', async () => {
  const original = mergeMeals([], await parseImport('Date,Name,Protein\n2024-03-10,Soup,28.5'));
  const incoming = await parseImport('Date,Name,Protein\n2024-03-10,Soup,28.5\n2024-03-10,soup,~20\n2024-03-11,Soup,20');
  const additions = mergeMeals(original, incoming).slice(original.length);
  assert.equal(additions.length, 2);
  assert.equal(countConflictingAdds(original, additions), 1);
  assert.equal(countConflictingAdds(original, original), 0);
});

test('warn when an added CSV row matches one portion but differs from another', async () => {
  const csv = rows => parseImport('Date,Name,Calories\n' + rows.map(value => `2024-03-10,Soup,${value}`).join('\n'));
  const existing = mergeMeals([], await csv([100, 120]));
  const additions = mergeMeals(existing, await csv([120, 120])).slice(existing.length);
  assert.equal(additions.length, 1);
  assert.equal(countConflictingAdds(existing, additions), 1);
});
