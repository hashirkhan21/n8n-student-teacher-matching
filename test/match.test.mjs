import test from 'node:test';
import assert from 'node:assert/strict';
import { runAll, sample } from './harness.mjs';

// Teachers tab rows as the Sheets node returns them (strings, like the sheet).
const teacherRows = sample('teachers.json')
  .map((c) => runAll('normalize-teacher.js', [{ body: c.body }])[0])
  .filter((r) => r.valid)
  .reduce((rows, r) => {
    const i = rows.findIndex((x) => x['Teacher ID'] === r.teacher_row['Teacher ID']);
    if (i >= 0) rows[i] = r.teacher_row; else rows.push(r.teacher_row);
    return rows;
  }, [])
  .map((r) => ({ ...r, 'Max students': String(r['Max students']) }));
const idOf = (name) => teacherRows.find((t) => t['First name'] === name)['Teacher ID'];
const requestFor = (i) => runAll('normalize-student.js', [{ body: sample('students.json')[i].body }])[0];

function match(i, matchRows = [], teachers = teacherRows) {
  const norm = requestFor(i);
  return runAll('match-request.js', [{}], {
    'Normalize student request': [norm],
    'Read Teachers': teachers.length ? teachers : [{}],
    'Read Matches': matchRows.length ? matchRows : [{}],
  })[0];
}

test('picks the teacher with more shared slots and the covered need', () => {
  const r = match(0);
  assert.equal(r.matched, true);
  assert.equal(r.match_row['Teacher ID'], idOf('Lina'));
  assert.match(r.match_row.Reasons, /2 shared slots: Mon evening, Sat morning/);
  assert.match(r.match_row.Alternatives, new RegExp(idOf('Omar')));
  assert.equal(r.match_row.Status, 'Proposed');
});

test('in person: same city required, online-only teachers excluded', () => {
  assert.equal(match(1).match_row['Teacher ID'], idOf('Omar'));
  assert.equal(match(4).match_row['Teacher ID'], idOf('Yusuf'));
  const r = match(5);
  assert.equal(r.matched, false);
  assert.match(r.reason, /different city/);
});

test('a full teacher is skipped; only proposed and confirmed matches take a place', () => {
  const claire = idOf('Claire');
  const taken = [{ 'Match ID': 'M-1', 'Request ID': 'R-x', 'Teacher ID': claire, Status: 'Confirmed' }];
  const r = match(3, taken);
  assert.equal(r.matched, false);
  assert.match(r.reason, /no free places \(1 of 1 taken\)/);
  const cancelled = [{ ...taken[0], Status: 'Cancelled' }];
  assert.equal(match(3, cancelled).match_row['Teacher ID'], claire);
});

test('a request that already has a proposed match is not matched twice', () => {
  const first = match(0);
  const r = match(8, [first.match_row]);
  assert.equal(r.matched, false);
  assert.equal(r.stage, 'duplicate');
  assert.equal(r.review_row['Record ID'], first.match_row['Request ID']);
});

test('paused teachers are never proposed', () => {
  const r = match(9);
  assert.equal(r.match_row['Teacher ID'], idOf('Lina'));
  assert.ok(!r.match_row.Alternatives.includes(idOf('Sami')));
});

test('a need no teacher covers is flagged for the coordinator, not hidden', () => {
  const norm = requestFor(0);
  norm.request.needs = ['exam_prep'];
  const r = runAll('match-request.js', [{}], { 'Normalize student request': [norm], 'Read Teachers': teacherRows, 'Read Matches': [{}] })[0];
  assert.equal(r.match_row['Teacher ID'], idOf('Omar'));
  const lina = runAll('match-request.js', [{}], {
    'Normalize student request': [norm],
    'Read Teachers': teacherRows.filter((t) => t['First name'] === 'Lina'),
    'Read Matches': [{}],
  })[0];
  assert.match(lina.match_row.Reasons, /CHECK: no experience listed with exam prep/);
});

test('empty Teachers tab goes to Needs review', () => {
  const r = match(0, [], []);
  assert.equal(r.matched, false);
  assert.match(r.reason, /Teachers tab is empty/);
});

test('match rows carry ids and reasons only', () => {
  const text = JSON.stringify(match(0).match_row);
  assert.ok(!/Adam|Lina|example\.org/.test(text));
});
