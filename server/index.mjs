// Lightweight study backend (proposal 5.2): stores pseudonymous sessions,
// event logs and questionnaire answers in a local SQLite file.
// Binds to 127.0.0.1 only, so data never leaves the lab machine.
//
//   node server/index.mjs            (API on :5174, used by `npm run dev`)
//   NODE_ENV=production node server/index.mjs   (also serves ./dist)
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync, existsSync, statSync } from 'node:fs'
import { join, extname, normalize } from 'node:path'

process.removeAllListeners('warning') // hide node:sqlite experimental warning

const ROOT = new URL('..', import.meta.url).pathname
const DATA_DIR = join(ROOT, 'data')
const DIST = join(ROOT, 'dist')
const PORT = Number(process.env.STUDY_PORT || 5174)
const HOST = process.env.HOST || '127.0.0.1'
const PROD = process.env.NODE_ENV === 'production'

mkdirSync(DATA_DIR, { recursive: true })
const db = new DatabaseSync(join(DATA_DIR, 'study.sqlite'))
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS sessions (
    session_id     TEXT PRIMARY KEY,
    participant_id TEXT NOT NULL,
    bystander      TEXT NOT NULL,
    language       TEXT NOT NULL,
    cb_index       INTEGER NOT NULL,
    config_json    TEXT NOT NULL,
    created_at     TEXT NOT NULL,
    status         TEXT NOT NULL DEFAULT 'started',
    updated_at     TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS events (
    session_id TEXT NOT NULL,
    seq        INTEGER NOT NULL,
    t_ms       REAL NOT NULL,
    wall_time  TEXT NOT NULL,
    type       TEXT NOT NULL,
    batch      INTEGER,
    robot      TEXT,
    policy     TEXT,
    payload    TEXT NOT NULL,
    PRIMARY KEY (session_id, seq)
  );
  CREATE TABLE IF NOT EXISTS responses (
    session_id TEXT NOT NULL,
    kind       TEXT NOT NULL,
    batch      INTEGER NOT NULL DEFAULT -1,
    robot      TEXT NOT NULL DEFAULT '',
    payload    TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (session_id, kind, batch, robot)
  );
`)

const upsertSession = db.prepare(`
  INSERT INTO sessions (session_id, participant_id, bystander, language, cb_index, config_json, created_at, status, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, 'started', ?)
  ON CONFLICT(session_id) DO UPDATE SET updated_at = excluded.updated_at`)
const setStatus = db.prepare(`UPDATE sessions SET status = ?, updated_at = ? WHERE session_id = ?`)
const insertEvent = db.prepare(`
  INSERT OR IGNORE INTO events (session_id, seq, t_ms, wall_time, type, batch, robot, policy, payload)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
const upsertResponse = db.prepare(`
  INSERT INTO responses (session_id, kind, batch, robot, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT(session_id, kind, batch, robot) DO UPDATE SET payload = excluded.payload, created_at = excluded.created_at`)

const now = () => new Date().toISOString()

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' })
  res.end(type === 'application/json' ? JSON.stringify(body) : body)
}

async function readJson(req) {
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > 5_000_000) throw new Error('payload too large')
  }
  return raw ? JSON.parse(raw) : {}
}

function csvEscape(v) {
  if (v === null || v === undefined) return ''
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
function toCsv(rows) {
  if (!rows.length) return ''
  const cols = [...rows.reduce((set, r) => { Object.keys(r).forEach((k) => set.add(k)); return set }, new Set())]
  return [cols.join(','), ...rows.map((r) => cols.map((c) => csvEscape(r[c])).join(','))].join('\n')
}
// Flattens payload JSON into columns so analysis in Python/R is a one-liner.
function flatten(rows) {
  return rows.map(({ payload, ...rest }) => ({ ...rest, ...JSON.parse(payload) }))
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wav': 'audio/wav',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json' }

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`)
  try {
    if (url.pathname === '/api/health') return send(res, 200, { ok: true, time: now() })

    if (url.pathname === '/api/sessions' && req.method === 'POST') {
      const s = await readJson(req)
      upsertSession.run(s.sessionId, s.participantId, s.bystander, s.language, s.cbIndex, JSON.stringify(s), now(), now())
      return send(res, 200, { ok: true })
    }
    if (url.pathname === '/api/sessions/status' && req.method === 'POST') {
      const { sessionId, status } = await readJson(req)
      setStatus.run(status, now(), sessionId)
      return send(res, 200, { ok: true })
    }
    if (url.pathname === '/api/events' && req.method === 'POST') {
      const { events = [] } = await readJson(req)
      db.exec('BEGIN')
      for (const e of events) {
        const { sessionId, seq, t, wallTime, type, batch, robot, policy, ...payload } = e
        insertEvent.run(sessionId, seq, t, wallTime, type, batch ?? null, robot ?? null, policy ?? null, JSON.stringify(payload))
      }
      db.exec('COMMIT')
      return send(res, 200, { ok: true, stored: events.length })
    }
    if (url.pathname === '/api/responses' && req.method === 'POST') {
      const r = await readJson(req)
      upsertResponse.run(r.sessionId, r.kind, r.batch ?? -1, r.robot ?? '', JSON.stringify(r.answers), now())
      return send(res, 200, { ok: true })
    }
    if (url.pathname === '/api/sessions' && req.method === 'GET') {
      const rows = db.prepare(`
        SELECT s.session_id, s.participant_id, s.bystander, s.language, s.cb_index, s.status, s.created_at,
               (SELECT COUNT(*) FROM events e WHERE e.session_id = s.session_id) AS n_events
        FROM sessions s ORDER BY s.created_at DESC`).all()
      return send(res, 200, rows)
    }
    // GET /api/export/events.csv | responses.csv | sessions.csv | all.json   (?session=<id> optional)
    const m = url.pathname.match(/^\/api\/export\/(events|responses|sessions)\.csv$/)
    if (m) {
      const sid = url.searchParams.get('session')
      const table = m[1]
      let rows = sid
        ? db.prepare(`SELECT * FROM ${table} WHERE session_id = ?`).all(sid)
        : db.prepare(`SELECT * FROM ${table}`).all()
      if (table === 'sessions') rows = rows.map(({ config_json, ...r }) => r)
      else rows = flatten(rows)
      res.setHeader('Content-Disposition', `attachment; filename="${table}${sid ? '-' + sid : ''}.csv"`)
      return send(res, 200, toCsv(rows), 'text/csv')
    }
    if (url.pathname === '/api/export/all.json') {
      const out = {
        exportedAt: now(),
        sessions: db.prepare('SELECT * FROM sessions').all().map((s) => ({ ...s, config_json: JSON.parse(s.config_json) })),
        events: flatten(db.prepare('SELECT * FROM events ORDER BY session_id, seq').all()),
        responses: flatten(db.prepare('SELECT * FROM responses').all()),
      }
      res.setHeader('Content-Disposition', 'attachment; filename="study-export.json"')
      return send(res, 200, out)
    }
    if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not found' })

    // Static files (production build)
    if (PROD) {
      let p = normalize(join(DIST, decodeURIComponent(url.pathname)))
      if (!p.startsWith(DIST)) return send(res, 403, 'forbidden', 'text/plain')
      if (!existsSync(p) || statSync(p).isDirectory()) p = join(DIST, 'index.html')
      res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' })
      return res.end(readFileSync(p))
    }
    send(res, 404, 'Run the web app with `npm run dev` (Vite on :5173).', 'text/plain')
  } catch (err) {
    try { db.exec('ROLLBACK') } catch {}
    console.error(err)
    send(res, 500, { error: String(err.message || err) })
  }
})

server.listen(PORT, HOST, () => {
  console.log(`Study server on http://${HOST}:${PORT}  (data: data/study.sqlite)${PROD ? '  serving dist/' : ''}`)
})
