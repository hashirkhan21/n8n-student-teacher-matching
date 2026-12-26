// Builds workflow/student-teacher-matching.json from the Code node scripts in nodes/.
// Run: node scripts/build-workflow.mjs   (the test suite checks the file is up to date)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = (name) => readFileSync(join(root, 'nodes', name), 'utf8');

const SHEET_URL = 'PASTE_YOUR_GOOGLE_SHEET_URL_HERE';
const SECRET_CREDENTIAL = { httpHeaderAuth: { id: 'matchingWebhookSecret', name: 'Matching webhook secret' } };

const sheet = (id, name, tab, position, operation, extra = {}) => ({
  id,
  name,
  type: 'n8n-nodes-base.googleSheets',
  typeVersion: 4.5,
  position,
  parameters: {
    operation,
    documentId: { __rl: true, mode: 'url', value: SHEET_URL },
    sheetName: { __rl: true, mode: 'name', value: tab },
    ...(operation === 'read'
      ? {}
      : {
          columns: {
            mappingMode: 'autoMapInputData',
            value: {},
            matchingColumns: extra.matchOn ? [extra.matchOn] : [],
            schema: [],
          },
        }),
    options: {},
  },
  retryOnFail: true,
  maxTries: 3,
  waitBetweenTries: 3000,
  ...(operation === 'read' ? { executeOnce: true, alwaysOutputData: true } : {}),
});

const codeNode = (id, name, file, position, eachItem) => ({
  id,
  name,
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position,
  parameters: eachItem ? { mode: 'runOnceForEachItem', jsCode: code(file) } : { jsCode: code(file) },
});

// Small "pick this part of the item" nodes, so each Sheets node gets exactly its row.
const pick = (id, name, field, position) => ({
  id,
  name,
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position,
  parameters: { mode: 'runOnceForEachItem', jsCode: `return { json: $json.${field} };\n` },
});

const ifNode = (id, name, field, position) => ({
  id,
  name,
  type: 'n8n-nodes-base.if',
  typeVersion: 2.2,
  position,
  parameters: {
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
      conditions: [
        {
          id: `${id}-cond`,
          leftValue: `={{ $json.${field} }}`,
          rightValue: true,
          operator: { type: 'boolean', operation: 'true', singleValue: true },
        },
      ],
      combinator: 'and',
    },
    options: {},
  },
});

const webhook = (id, name, path, webhookId, position) => ({
  id,
  name,
  type: 'n8n-nodes-base.webhook',
  typeVersion: 2,
  position,
  webhookId,
  parameters: { httpMethod: 'POST', path, authentication: 'headerAuth', responseMode: 'responseNode', options: {} },
  credentials: SECRET_CREDENTIAL,
});

// Always answer 200 so KoBoToolbox and Apps Script don't retry a rejected entry forever;
// the reason is in the reply and in the Needs review tab.
const respond = (id, name, position) => ({
  id,
  name,
  type: 'n8n-nodes-base.respondToWebhook',
  typeVersion: 1.1,
  position,
  parameters: {
    respondWith: 'json',
    responseBody:
      '={{ JSON.stringify({ received: true, id: $json.record_id, accepted: $json.valid, reason: $json.reason || undefined }) }}',
    options: { responseCode: 200 },
  },
});

const nodes = [
  // Teacher sign-ups (Google Forms)
  webhook('wh-teacher', 'Teacher sign-up (Google Forms)', 'teacher-signup', '3c1e7a52-9d84-4b0f-a6e2-71f0c4d2b901', [0, 0]),
  codeNode('norm-teacher', 'Normalize teacher sign-up', 'normalize-teacher.js', [220, 0], false),
  respond('resp-teacher', 'Reply to form', [440, -160]),
  ifNode('if-teacher', 'Teacher valid?', 'valid', [440, 0]),
  pick('row-teacher', 'Teacher row', 'teacher_row', [660, -80]),
  sheet('sheet-teachers', 'Save to Teachers', 'Teachers', [880, -80], 'appendOrUpdate', { matchOn: 'Teacher ID' }),

  // Student requests (KoBoToolbox)
  webhook('wh-student', 'Student request (KoBoToolbox)', 'student-request', '7b2f9d41-0c6a-4e35-8f17-5a9c3e2d6b48', [0, 420]),
  codeNode('norm-student', 'Normalize student request', 'normalize-student.js', [220, 420], false),
  respond('resp-student', 'Reply to KoBoToolbox', [440, 260]),
  ifNode('if-student', 'Request valid?', 'valid', [440, 420]),
  pick('row-request', 'Request row', 'request_row', [660, 340]),
  sheet('sheet-requests', 'Save to Requests', 'Requests', [880, 340], 'appendOrUpdate', { matchOn: 'Request ID' }),
  sheet('read-teachers', 'Read Teachers', 'Teachers', [1100, 340], 'read'),
  sheet('read-matches', 'Read Matches', 'Matches', [1320, 340], 'read'),
  codeNode('match', 'Match request', 'match-request.js', [1540, 340], false),
  ifNode('if-matched', 'Matched?', 'matched', [1760, 340]),
  pick('row-match', 'Match row', 'match_row', [1980, 260]),
  sheet('sheet-matches', 'Propose in Matches', 'Matches', [2200, 260], 'append'),

  // Everything that needs a person
  pick('row-review', 'Review row', 'review_row', [1980, 620]),
  sheet('sheet-review', 'Add to Needs review', 'Needs review', [2200, 620], 'append'),

  {
    id: 'note',
    name: 'How this works',
    type: 'n8n-nodes-base.stickyNote',
    typeVersion: 1,
    position: [-20, 700],
    parameters: {
      width: 700,
      height: 300,
      content:
        '## Student-teacher matching\n' +
        '1. **Teachers** sign up with a Google Form; Apps Script posts each answer here. Same email = same row.\n' +
        '2. **Students** are registered in KoBoToolbox; its REST Service posts each submission here.\n' +
        '3. **Match request** needs the same subject and level, a shared language, a shared time slot, a free place and a workable lesson mode. Then it ranks by shared slots, needs covered and free places.\n' +
        '4. It only **proposes**: a coordinator sets Status to Confirmed in the Matches tab. Anything that does not fit goes to **Needs review** with the reason.\n\n' +
        'Privacy: the matcher never sees names or contact details; entries without consent are not stored. Setup: docs/setup.md',
    },
  },
];

const main = (...targets) => targets.map((list) => list.map((node) => ({ node, type: 'main', index: 0 })));
const connections = {
  'Teacher sign-up (Google Forms)': { main: main(['Normalize teacher sign-up']) },
  'Normalize teacher sign-up': { main: main(['Reply to form', 'Teacher valid?']) },
  'Teacher valid?': { main: main(['Teacher row'], ['Review row']) },
  'Teacher row': { main: main(['Save to Teachers']) },

  'Student request (KoBoToolbox)': { main: main(['Normalize student request']) },
  'Normalize student request': { main: main(['Reply to KoBoToolbox', 'Request valid?']) },
  'Request valid?': { main: main(['Request row'], ['Review row']) },
  'Request row': { main: main(['Save to Requests']) },
  'Save to Requests': { main: main(['Read Teachers']) },
  'Read Teachers': { main: main(['Read Matches']) },
  'Read Matches': { main: main(['Match request']) },
  'Match request': { main: main(['Matched?']) },
  'Matched?': { main: main(['Match row'], ['Review row']) },
  'Match row': { main: main(['Propose in Matches']) },
  'Review row': { main: main(['Add to Needs review']) },
};

const workflow = {
  name: 'Student-teacher matching (KoBoToolbox + Google Forms)',
  nodes,
  connections,
  // Keep personal data out of n8n's execution log: successful runs are not saved.
  settings: { executionOrder: 'v1', saveDataSuccessExecution: 'none', saveManualExecutions: false },
  pinData: {},
  meta: { templateCredsSetupCompleted: false },
};

writeFileSync(join(root, 'workflow', 'student-teacher-matching.json'), JSON.stringify(workflow, null, 2) + '\n');
console.log('wrote workflow/student-teacher-matching.json');
