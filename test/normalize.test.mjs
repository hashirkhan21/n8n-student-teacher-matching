import test from 'node:test';
import assert from 'node:assert/strict';
import { runAll, sample } from './harness.mjs';

const students = sample('students.json');
const teachers = sample('teachers.json');
const student = (body) => runAll('normalize-student.js', [{ headers: {}, body }])[0];
const teacher = (body) => runAll('normalize-teacher.js', [{ headers: {}, body }])[0];

test('KoBoToolbox submission: group prefixes dropped, select_multiple split', () => {
  const r = student(students[0].body);
  assert.equal(r.valid, true);
  assert.deepEqual(r.request, {
    request_id: r.request_id ?? r.record_id,
    subject: 'maths', level: 'intermediate', languages: ['arabic', 'english'],
    availability: ['mon_evening', 'sat_morning'], mode: 'online', city: '', needs: ['reading_support'],
  });
  assert.equal(r.request_row['First name'], 'Adam');
  assert.equal(r.request_row['KoBo submission'], '101');
});

test('the matcher input never carries a name or contact', () => {
  const r = student(students[0].body);
  assert.ok(!/Adam|family101/.test(JSON.stringify(r.request)));
});

test('same family, child and subject -> same request id, even from a new KoBo submission', () => {
  assert.equal(student(students[0].body).record_id, student(students[8].body).record_id);
  assert.notEqual(student(students[0].body).record_id, student(students[1].body).record_id);
});

test('no consent: rejected, nothing personal in the result', () => {
  const r = student(students[6].body);
  assert.equal(r.valid, false);
  assert.equal(r.review_row.Stage, 'consent');
  assert.equal(r.review_row['Record ID'], '107');
  assert.ok(!/Leila|family107/.test(JSON.stringify(r)));
});

test('unknown subject and missing level are both reported', () => {
  const r = student(students[7].body);
  assert.equal(r.valid, false);
  assert.match(r.reason, /unknown subject "history"/);
  assert.match(r.reason, /level missing/);
});

test('in-person request needs a city; unknown slots are dropped with a note', () => {
  const body = { ...students[4].body, 'lesson/city': '' };
  assert.match(student(body).reason, /city missing/);
  const r = student({ ...students[0].body, 'lesson/availability': 'mon_evening someday' });
  assert.deepEqual(r.request.availability, ['mon_evening']);
  assert.match(r.request_row.Notes, /ignored unknown time slot: someday/);
});

test('formula-looking text is stored as plain text', () => {
  const r = student(students[10].body);
  assert.ok(r.request_row['First name'].startsWith("'="));
});

test('Google Forms answer: labels become codes, same email -> same teacher id', () => {
  const a = teacher(teachers[0].body);
  const b = teacher(teachers[5].body);
  assert.equal(a.valid, true);
  assert.equal(a.teacher_row.Availability, 'mon_evening, sat_morning');
  assert.equal(a.teacher_row.Support, 'reading_support, learning_difficulty');
  assert.equal(a.record_id, b.record_id);
  assert.equal(teacher(teachers[3].body).teacher_row.Mode, 'in_person');
});

test('teacher: paused status, place limit, missing email and no consent', () => {
  assert.equal(teacher(teachers[4].body).teacher_row.Status, 'paused');
  const many = teacher({ ...teachers[1].body, answers: { ...teachers[1].body.answers, 'How many students can you take?': ['50'] } });
  assert.equal(many.teacher_row['Max students'], 10);
  assert.match(teacher(teachers[6].body).reason, /email missing/);
  const r = teacher(teachers[7].body);
  assert.equal(r.review_row.Stage, 'consent');
  assert.ok(!/Karim|karim/.test(JSON.stringify(r)));
});
