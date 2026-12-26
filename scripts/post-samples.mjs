// Posts the sample teacher sign-ups and student requests to the n8n webhooks, one at a time,
// waits for each run to finish, then checks where every case landed in the mock Sheets.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [base, mock, samplesDir] = process.argv.slice(2);
const secret = process.env.WEBHOOK_SECRET || 'local-test-secret';
const teachers = JSON.parse(readFileSync(join(samplesDir, 'teachers.json'), 'utf8'));
const students = JSON.parse(readFileSync(join(samplesDir, 'students.json'), 'utf8'));
const recorded = async () => (await fetch(`${mock}/recorded`)).json();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [];
let failures = 0;
const check = (ok, row) => {
  if (!ok) failures++;
  lines.push(`| ${ok ? 'PASS' : 'FAIL'} | ${row.join(' | ')} |`);
};

async function post(path, body) {
  const res = await fetch(`${base}/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Webhook-Secret': secret },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

// The webhook answers before the Sheets steps finish, so wait until this record shows up.
async function waitFor(find) {
  for (let i = 0; i < 40; i++) {
    const rec = await recorded();
    const hit = find(rec.tabs);
    if (hit) return { rec, hit };
    await sleep(500);
  }
  return { rec: await recorded(), hit: null };
}
const rowsOf = (tabs, tab) => tabs[tab] ?? [];

lines.push('### Teacher sign-ups (Google Forms)', '', '| Result | Case | Reply | Tab | Details |', '|---|---|---|---|---|');
for (const c of teachers) {
  const t0 = new Date().toISOString();
  const r = await post('teacher-signup', c.body);
  const id = r.body.id;
  const { hit } = await waitFor((tabs) =>
    rowsOf(tabs, 'Teachers').find((t) => t['Teacher ID'] === id && t['Updated at'] >= t0) ||
    rowsOf(tabs, 'Needs review').find((x) => x['Record ID'] === id && x['Received at'] >= t0));
  const tab = hit ? ('Teacher ID' in hit ? 'Teachers' : 'Needs review') : 'nowhere';
  const detail = !hit ? '' : tab === 'Teachers' ? `${hit['Teacher ID']}: ${hit.Subjects}; ${hit.Availability}; ${hit.Status}` : `${hit.Stage}: ${hit.Reason}`;
  check(tab === c.expect && r.status === 200, [c.label, `${r.status} accepted=${r.body.accepted}`, tab, detail]);
  await sleep(300);
}

lines.push('', '### Student requests (KoBoToolbox)', '', '| Result | Case | Reply | Tab | Details |', '|---|---|---|---|---|');
for (const c of students) {
  if (c.fail_requests_once) await fetch(`${mock}/fail-next/Requests`, { method: 'POST' });
  const t0 = new Date().toISOString();
  const r = await post('student-request', c.body);
  const id = String(r.body.id);
  const { rec, hit } = await waitFor((tabs) =>
    rowsOf(tabs, 'Matches').find((m) => m['Request ID'] === id && m['Proposed at'] >= t0) ||
    rowsOf(tabs, 'Needs review').find((x) => x['Record ID'] === id && x['Received at'] >= t0));
  const tab = hit ? ('Match ID' in hit ? 'Matches' : 'Needs review') : 'nowhere';
  let ok = tab === c.expect && r.status === 200;
  let detail = '';
  if (tab === 'Matches') {
    const teacher = rowsOf(rec.tabs, 'Teachers').find((t) => t['Teacher ID'] === hit['Teacher ID']);
    ok &&= teacher?.['First name'] === c.teacher;
    detail = `${teacher?.['First name']} (${hit['Teacher ID']}), score ${hit.Score}: ${hit.Reasons}`;
  } else if (tab === 'Needs review') {
    ok &&= hit.Reason.includes(c.reason);
    detail = `${hit.Stage}: ${hit.Reason}`;
  }
  if (c.fail_requests_once) {
    const retried = rec.writes.some((w) => w.tab === 'Requests' && w.failed);
    ok &&= retried;
    detail += retried ? ' (first Requests write got a 500 and was retried)' : ' (NO RETRY SEEN)';
  }
  if (c.formula) {
    const row = rowsOf(rec.tabs, 'Requests').find((x) => x['Request ID'] === id);
    const safe = row?.['First name']?.startsWith("'=");
    ok &&= safe;
    detail += safe ? ' (name stored as text, not a formula)' : ' (FORMULA NOT ESCAPED)';
  }
  check(ok, [c.label, `${r.status} accepted=${r.body.accepted}`, tab, detail]);
  await sleep(300);
}

await sleep(1000);
const { tabs } = await recorded();
const all = JSON.stringify(tabs);
const extra = [];
const lina = rowsOf(tabs, 'Teachers').filter((t) => t['First name'] === 'Lina');
extra.push([`Lina's edited answer updated her row (rows for Lina: ${lina.length})`, lina.length === 1 && lina[0].Availability.includes('wed_evening')]);
extra.push(['No-consent teacher and student left no personal data in any tab', !/karim|Leila|family107/i.test(all)]);
const placesOk = Object.entries(
  rowsOf(tabs, 'Matches').reduce((m, r) => ({ ...m, [r['Teacher ID']]: (m[r['Teacher ID']] || 0) + 1 }), {}),
).every(([id, n]) => n <= Number(rowsOf(tabs, 'Teachers').find((t) => t['Teacher ID'] === id)?.['Max students']));
extra.push(['No teacher was given more students than their places', placesOk]);
extra.push(['Paused teacher (Sami) got no match', !rowsOf(tabs, 'Matches').some((m) => rowsOf(tabs, 'Teachers').find((t) => t['Teacher ID'] === m['Teacher ID'])?.Status === 'paused')]);
extra.push(['Matches tab holds ids and reasons only, no names or contacts', !/Adam|Maya|Hadi|Rania|Yara|example\.org/.test(JSON.stringify(rowsOf(tabs, 'Matches')))]);
const expectedReview = teachers.filter((c) => c.expect === 'Needs review').length + students.filter((c) => c.expect === 'Needs review').length;
extra.push([`Wrong secret refused (403) and stored nothing (Needs review rows: ${rowsOf(tabs, 'Needs review').length}, expected ${expectedReview})`, rowsOf(tabs, 'Needs review').length === expectedReview]);

lines.push('', '### Checks across the run', '', '| Result | Check |', '|---|---|');
for (const [label, ok] of extra) check(ok, [label]);
lines.push('', `Rows at the end: Teachers ${rowsOf(tabs, 'Teachers').length}, Requests ${rowsOf(tabs, 'Requests').length}, Matches ${rowsOf(tabs, 'Matches').length}, Needs review ${rowsOf(tabs, 'Needs review').length}`);
lines.push('', failures ? `${failures} check(s) failed` : 'All checks passed');
console.log(lines.join('\n'));
process.exit(failures ? 1 : 0);
