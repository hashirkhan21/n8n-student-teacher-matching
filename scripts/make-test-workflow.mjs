// Copies the workflow for a local test run: every Google Sheets node is pointed at
// scripts/mock-server.mjs. Everything else, the webhook secret check included, is left as it is.
import { readFileSync, writeFileSync } from 'node:fs';

const [src, dest, port = '5899'] = process.argv.slice(2);
const wf = JSON.parse(readFileSync(src, 'utf8'));
const base = `http://127.0.0.1:${port}`;

wf.id = 'matchingTest01';
wf.name += ' (local test)';
wf.active = false;
wf.nodes = wf.nodes.map((node) => {
  if (node.type !== 'n8n-nodes-base.googleSheets') return node;
  const p = node.parameters;
  const tab = encodeURIComponent(p.sheetName.value);
  const key = p.columns?.matchingColumns?.[0];
  const parameters =
    p.operation === 'read'
      ? { method: 'GET', url: `${base}/sheets/${tab}`, options: {} }
      : {
          method: 'POST',
          url: `${base}/sheets/${tab}${key ? `?key=${encodeURIComponent(key)}` : ''}`,
          sendBody: true,
          specifyBody: 'json',
          jsonBody: '={{ JSON.stringify($json) }}',
          options: {},
        };
  const { retryOnFail, maxTries, executeOnce, alwaysOutputData } = node;
  return {
    id: node.id, name: node.name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: node.position, parameters,
    retryOnFail, maxTries, waitBetweenTries: 1000, executeOnce, alwaysOutputData,
  };
});
writeFileSync(dest, JSON.stringify(wf, null, 2));
console.log(`wrote ${dest}`);
