// Local stand-in for Google Sheets, used only by scripts/run-in-n8n.sh.
// Keeps each tab in memory so later runs read what earlier runs wrote.
//   GET  /sheets/<tab>            -> rows (like the Sheets "Get rows" operation)
//   POST /sheets/<tab>            -> append a row
//   POST /sheets/<tab>?key=<col>  -> append or update by that column
//   POST /fail-next/<tab>         -> the next write to that tab answers 500 (to test retries)
//   GET  /recorded                -> everything, for the checks
import http from 'node:http';

const port = Number(process.env.MOCK_PORT || 5899);
const tabs = {};
const writes = [];
const failNext = new Set();

const reply = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

http.createServer((req, res) => {
  let data = '';
  req.on('data', (c) => (data += c));
  req.on('end', () => {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/recorded') return reply(res, 200, { tabs, writes });
    const fail = url.pathname.match(/^\/fail-next\/(.+)$/);
    if (req.method === 'POST' && fail) {
      failNext.add(decodeURIComponent(fail[1]));
      return reply(res, 200, { ok: true });
    }
    const m = url.pathname.match(/^\/sheets\/(.+)$/);
    if (!m) return reply(res, 404, { error: 'not found' });
    const tab = decodeURIComponent(m[1]);
    const rows = (tabs[tab] ??= []);
    if (req.method === 'GET') return reply(res, 200, rows.map((r, i) => ({ row_number: i + 2, ...r })));

    let body = {};
    try { body = JSON.parse(data || '{}'); } catch { return reply(res, 400, { error: 'bad json' }); }
    if (failNext.has(tab)) {
      failNext.delete(tab);
      writes.push({ tab, failed: true });
      return reply(res, 500, { error: { code: 500, message: 'mock Sheets outage' } });
    }
    const key = url.searchParams.get('key');
    const at = key ? rows.findIndex((r) => r[key] === body[key]) : -1;
    if (at >= 0) rows[at] = { ...rows[at], ...body };
    else rows.push(body);
    writes.push({ tab, updated: at >= 0 });
    return reply(res, 200, { ok: true });
  });
}).listen(port, '127.0.0.1', () => console.log(`mock Sheets listening on ${port}`));
