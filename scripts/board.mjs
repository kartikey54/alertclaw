#!/usr/bin/env node
// Tiny read-only incident board for the demo: http://127.0.0.1:8771
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { INCIDENTS, NOTES, ROOT, isFiringCopy } from '../tools/lib.mjs';

const list = () => {
  if (!fs.existsSync(INCIDENTS)) return [];
  return fs.readdirSync(INCIDENTS).filter((f) => f.endsWith('.alert.json') && !isFiringCopy(f)).map((f) => {
    const id = f.replace('.alert.json', '');
    const read = (ext, dir = INCIDENTS) => { const p = path.join(dir, id + ext); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; };
    const alert = JSON.parse(read('.alert.json'));
    const steps = (read('.log.jsonl') || '').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    return { id, received: fs.statSync(path.join(INCIDENTS, f)).mtimeMs, alert: alert.alerts?.[0]?.labels, note: read('.md', NOTES), steps };
  }).sort((a, b) => b.received - a.received);
};

http.createServer((req, res) => {
  if (req.url === '/api/incidents') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(list())); }
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(fs.readFileSync(path.join(ROOT, 'scripts', 'board.html')));
}).listen(Number(process.env.BOARD_PORT || 8771), '127.0.0.1', () => console.log('board on http://127.0.0.1:' + (process.env.BOARD_PORT || 8771)));
