import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { nodeCode } from './harness.mjs';

const path = new URL('../workflow/student-teacher-matching.json', import.meta.url);
const wf = JSON.parse(readFileSync(path, 'utf8'));
const byName = Object.fromEntries(wf.nodes.map((n) => [n.name, n]));

test('workflow file is up to date with nodes/*.js', () => {
  const before = readFileSync(path, 'utf8');
  execFileSync(process.execPath, [new URL('../scripts/build-workflow.mjs', import.meta.url).pathname]);
  assert.equal(readFileSync(path, 'utf8'), before, 'run: node scripts/build-workflow.mjs');
});

test('every Code node runs the script from nodes/', () => {
  const files = { 'Normalize teacher sign-up': 'normalize-teacher.js', 'Normalize student request': 'normalize-student.js', 'Match request': 'match-request.js' };
  for (const [name, file] of Object.entries(files)) assert.equal(byName[name].parameters.jsCode, nodeCode(file), name);
});

test('every node is reachable from one of the two webhooks', () => {
  const starts = ['Teacher sign-up (Google Forms)', 'Student request (KoBoToolbox)'];
  const seen = new Set(starts);
  const queue = [...starts];
  while (queue.length) {
    const from = queue.shift();
    for (const out of wf.connections[from]?.main ?? []) {
      for (const c of out) {
        assert.ok(byName[c.node], `missing node ${c.node}`);
        if (!seen.has(c.node)) { seen.add(c.node); queue.push(c.node); }
      }
    }
  }
  const expected = wf.nodes.filter((n) => n.type !== 'n8n-nodes-base.stickyNote').map((n) => n.name);
  assert.deepEqual([...seen].sort(), expected.sort());
});

test('every "no" branch ends in Needs review', () => {
  for (const ifNode of ['Teacher valid?', 'Request valid?', 'Matched?']) assert.equal(wf.connections[ifNode].main[1][0].node, 'Review row');
  assert.equal(wf.connections['Review row'].main[0][0].node, 'Add to Needs review');
});

test('both webhooks check a secret header and always answer', () => {
  for (const n of ['Teacher sign-up (Google Forms)', 'Student request (KoBoToolbox)']) {
    assert.equal(byName[n].parameters.authentication, 'headerAuth');
    assert.equal(byName[n].parameters.responseMode, 'responseNode');
  }
});

test('reads run once and still output when a tab is empty; writes retry', () => {
  for (const n of ['Read Teachers', 'Read Matches']) {
    assert.equal(byName[n].executeOnce, true);
    assert.equal(byName[n].alwaysOutputData, true);
  }
  for (const n of wf.nodes.filter((x) => x.type === 'n8n-nodes-base.googleSheets')) assert.equal(n.retryOnFail, true, n.name);
  assert.deepEqual(byName['Save to Teachers'].parameters.columns.matchingColumns, ['Teacher ID']);
  assert.deepEqual(byName['Save to Requests'].parameters.columns.matchingColumns, ['Request ID']);
});

test('no secrets or real sheet ids; successful runs are not kept in n8n', () => {
  const text = JSON.stringify(wf);
  assert.ok(!/docs\.google\.com\/spreadsheets\/d\//.test(text));
  for (const n of wf.nodes.filter((x) => x.type === 'n8n-nodes-base.googleSheets')) {
    assert.equal(n.parameters.documentId.value, 'PASTE_YOUR_GOOGLE_SHEET_URL_HERE');
    assert.ok(!('credentials' in n));
  }
  assert.equal(wf.settings.saveDataSuccessExecution, 'none');
});
