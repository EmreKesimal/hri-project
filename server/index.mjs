// Lightweight study backend (proposal 5.2): stores pseudonymous sessions,
// event logs and questionnaire answers in a local SQLite file.
//
// Two ways to run it:
//   Lab    (default)          binds to 127.0.0.1, no login, data stays on this machine.
//   Online (ADMIN_PASSWORD)   researcher pages, exports and presets need the password;
//                             participants only reach /s/<preset> and can only write to
//                             a session the server created for them.
//
//   node server/index.mjs                       (API on :5174, used by `npm run dev`)
//   NODE_ENV=production node server/index.mjs   (also serves ./dist)
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join, extname, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { SEED_PRESETS, normalizeConfig, slugify } from './presets.mjs'

process.removeAllListeners('warning') // hide node:sqlite experimental warning

const ROOT = fileURLToPath(new URL('..', import.meta.url))
// STUDY_DATA_DIR keeps test runs out of the real study database
const DATA_DIR = process.env.STUDY_DATA_DIR || join(ROOT, 'data')
const DIST = join(ROOT, 'dist')
const PORT = Number(process.env.STUDY_PORT || 5174)
const HOST = process.env.HOST || '127.0.0.1'
const PROD = process.env.NODE_ENV === 'production'
const PASSWORD = process.env.ADMIN_PASSWORD || ''
const ONLINE = PASSWORD !== ''
/** Writes are refused above this size, so the study can never fill a shared disk. */
const MAX_DB_BYTES = Number(process.env.STUDY_MAX_DB_MB || 300) * 1024 * 1024
const MAX_BODY = 1_000_000
const MAX_SEQ = 20_000

if (!ONLINE && !['127.0.0.1', 'localhost', '::1'].includes(HOST)) {
  console.error('Refusing to listen on a public address without ADMIN_PASSWORD.')
  process.exit(1)
}

// ---- database -------------------------------------------------------------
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
  CREATE TABLE IF NOT EXISTS presets (
    slug        TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    note        TEXT NOT NULL DEFAULT '',
    config_json TEXT NOT NULL,
    active      INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );
`)
const now = () => new Date().toISOString()

// 0.2.0 databases have no preset column
if (!db.prepare(`SELECT 1 FROM pragma_table_info('sessions') WHERE name = 'preset'`).get()) db.exec(`ALTER TABLE sessions ADD COLUMN preset TEXT`)

const insertPreset = db.prepare(`INSERT INTO presets (slug, name, note, config_json, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
if (!db.prepare('SELECT 1 FROM presets').get()) {
  for (const p of SEED_PRESETS) insertPreset.run(p.slug, p.name, p.note, JSON.stringify(normalizeConfig(p.config)), 1, now(), now())
}

const upsertSession = db.prepare(`
  INSERT INTO sessions (session_id, participant_id, bystander, language, cb_index, config_json, created_at, status, updated_at, preset)
  VALUES (?, ?, ?, ?, ?, ?, ?, 'started', ?, ?)
  ON CONFLICT(session_id) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at`)
const getSession = db.prepare(`SELECT session_id, status, preset FROM sessions WHERE session_id = ?`)
const setConfig = db.prepare(`UPDATE sessions SET config_json = ?, language = ?, updated_at = ? WHERE session_id = ?`)
const setStatus = db.prepare(`UPDATE sessions SET status = ?, updated_at = ? WHERE session_id = ?`)
const insertEvent = db.prepare(`
  INSERT OR IGNORE INTO events (session_id, seq, t_ms, wall_time, type, batch, robot, policy, payload)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
const upsertResponse = db.prepare(`
  INSERT INTO responses (session_id, kind, batch, robot, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT(session_id, kind, batch, robot) DO UPDATE SET payload = excluded.payload, created_at = excluded.created_at`)
const getPreset = db.prepare('SELECT * FROM presets WHERE slug = ?')

function dbFull() {
  const { page_count } = db.prepare('PRAGMA page_count').get()
  const { page_size } = db.prepare('PRAGMA page_size').get()
  return page_count * page_size > MAX_DB_BYTES
}

/** Daily copy in DATA_DIR/backups, the last 14 are kept (online only). */
function backup() {
  try {
    const dir = join(DATA_DIR, 'backups')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `study-${now().slice(0, 10)}.sqlite`)
    if (!existsSync(file)) db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`)
    const old = readdirSync(dir).filter((f) => /^study-.*\.sqlite$/.test(f)).sort().slice(0, -14)
    for (const f of old) rmSync(join(dir, f))
  } catch (err) {
    console.error('backup failed:', err.message)
  }
}
if (ONLINE) {
  backup()
  setInterval(backup, 6 * 3600_000).unref()
}

// ---- helpers --------------------------------------------------------------
class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow',
}

function send(res, status, body, type = 'application/json', headers = {}) {
  res.writeHead(status, { ...BASE_HEADERS, 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', ...headers })
  res.end(type === 'application/json' ? JSON.stringify(body) : body)
}

async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw new HttpError(413, 'payload too large')
    chunks.push(chunk)
  }
  let value
  try {
    value = size ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
  } catch {
    throw new HttpError(400, 'invalid JSON')
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'object expected')
  return value
}

const text = (v, max = 200) => {
  if (typeof v !== 'string' || !v || v.length > max) throw new HttpError(400, 'invalid text field')
  return v
}
const int = (v, lo, hi) => {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new HttpError(400, 'invalid number')
  return v
}

// ---- login ----------------------------------------------------------------
const KEY = createHash('sha256').update(`hri-study|${PASSWORD}`).digest()
const COOKIE = 'hri_admin'
const SESSION_DAYS = 7

const sign = (value) => createHmac('sha256', KEY).update(value).digest('base64url')
const same = (a, b) => {
  const x = createHash('sha256').update(a).digest()
  const y = createHash('sha256').update(b).digest()
  return timingSafeEqual(x, y)
}
function isAdmin(req) {
  if (!ONLINE) return true
  const token = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
  if (!token) return false
  const [expires, mac] = token.split('.')
  return !!mac && same(mac, sign(expires)) && Number(expires) > Date.now()
}
function requireAdmin(req) {
  if (!isAdmin(req)) throw new HttpError(401, 'login required')
}
function cookie(req, value, maxAge) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`
}

/** Small in-memory limiter: at most `max` hits per `windowMs` and client. */
const hits = new Map()
function limit(req, name, max, windowMs) {
  if (!ONLINE) return
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim()
  const key = `${name}|${ip}`
  const t = Date.now()
  const list = (hits.get(key) || []).filter((x) => t - x < windowMs)
  if (list.length >= max) throw new HttpError(429, 'too many attempts, try again later')
  list.push(t)
  hits.set(key, list)
  if (hits.size > 5000) hits.clear()
}

// ---- preset links ---------------------------------------------------------
const publicPreset = (p) => ({ slug: p.slug, name: p.name, config: JSON.parse(p.config_json) })

/** Next link participant ID (L01, L02, ...). Researcher-run sessions keep P01, P02, ... */
function nextLinkId() {
  const rows = db.prepare(`SELECT participant_id AS id FROM sessions WHERE participant_id GLOB 'L[0-9]*'`).all()
  const max = rows.reduce((m, r) => Math.max(m, parseInt(r.id.slice(1), 10) || 0), 0)
  return `L${String(max + 1).padStart(2, '0')}`
}

/**
 * Least-used counterbalance index (0-35) among the completed and the currently
 * running sessions of a preset, so that dropouts do not unbalance the orders.
 */
function nextCbIndex(slug) {
  const since = new Date(Date.now() - 2 * 3600_000).toISOString()
  const used = new Array(36).fill(0)
  for (const r of db
    .prepare(`SELECT cb_index AS i, COUNT(*) AS n FROM sessions WHERE preset = ? AND (status = 'completed' OR (status = 'started' AND created_at > ?)) GROUP BY cb_index`)
    .all(slug, since))
    used[((r.i % 36) + 36) % 36] += r.n
  return used.indexOf(Math.min(...used))
}

// ---- exports --------------------------------------------------------------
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
/** One row per session with every setting it ran with (cfg_* columns). */
function flattenSession({ config_json, ...row }) {
  const out = { ...row }
  const walk = (obj, prefix) => {
    for (const [k, v] of Object.entries(obj)) {
      if (['sessionId', 'participantId', 'bystander', 'language', 'cbIndex'].includes(k) && prefix === 'cfg') continue
      if (Array.isArray(v)) out[`${prefix}_${k}`] = v.join(' ')
      else if (v && typeof v === 'object') walk(v, `${prefix}_${k}`)
      else out[`${prefix}_${k}`] = v
    }
  }
  walk(JSON.parse(config_json), 'cfg')
  return out
}

// ---- API ------------------------------------------------------------------
async function api(req, res, url) {
  const path = url.pathname
  const is = (method, p) => req.method === method && path === p

  if (is('GET', '/api/health')) return send(res, 200, { ok: true, time: now() })
  if (is('GET', '/api/me')) return send(res, 200, { loginRequired: ONLINE, admin: isAdmin(req) })
  if (is('POST', '/api/login')) {
    limit(req, 'login', 10, 10 * 60_000)
    const { password } = await readJson(req)
    if (!ONLINE || typeof password !== 'string' || !same(password, PASSWORD)) throw new HttpError(401, 'wrong password')
    const expires = String(Date.now() + SESSION_DAYS * 86400_000)
    return send(res, 200, { ok: true }, 'application/json', { 'Set-Cookie': cookie(req, `${expires}.${sign(expires)}`, SESSION_DAYS * 86400) })
  }
  if (is('POST', '/api/logout')) return send(res, 200, { ok: true }, 'application/json', { 'Set-Cookie': cookie(req, '', 0) })

  // -- participant: preset links
  const link = path.match(/^\/api\/link\/([a-z0-9-]{1,40})(\/start)?$/)
  if (link) {
    const p = getPreset.get(link[1])
    if (!p || !p.active) throw new HttpError(404, 'link not active')
    if (req.method === 'GET' && !link[2]) return send(res, 200, publicPreset(p))
    if (req.method === 'POST' && link[2]) {
      limit(req, 'start', 60, 3600_000)
      if (dbFull()) throw new HttpError(507, 'storage limit reached')
      const { language } = await readJson(req)
      if (language !== 'en' && language !== 'tr') throw new HttpError(400, 'invalid language')
      const cfg = JSON.parse(p.config_json)
      const participantId = nextLinkId()
      const sessionId = `${participantId}-${Date.now().toString(36)}-${randomBytes(9).toString('base64url')}`
      const cbIndex = cfg.cbIndex ?? nextCbIndex(p.slug)
      upsertSession.run(sessionId, participantId, cfg.bystander, language, cbIndex, JSON.stringify({ preset: p.slug, settings: cfg }), now(), now(), p.slug)
      return send(res, 200, { sessionId, participantId, cbIndex, bystander: cfg.bystander })
    }
    throw new HttpError(405, 'method not allowed')
  }

  // -- session data (online: only for sessions that exist and are not finished long ago)
  const known = (id) => {
    const s = getSession.get(text(id, 120))
    if (!s && !isAdmin(req)) throw new HttpError(403, 'unknown session')
    return s
  }
  if (is('POST', '/api/sessions')) {
    if (dbFull()) throw new HttpError(507, 'storage limit reached')
    const s = await readJson(req)
    const existing = known(s.sessionId)
    const json = JSON.stringify(s)
    if (json.length > 20_000) throw new HttpError(413, 'session config too large')
    // a link session keeps the assignment the server made; only its settings are filled in
    if (existing) setConfig.run(json, s.language === 'tr' ? 'tr' : 'en', now(), s.sessionId)
    else upsertSession.run(s.sessionId, text(s.participantId, 40), text(s.bystander, 20), text(s.language, 5), int(s.cbIndex, -1e6, 1e6), json, now(), now(), s.preset ?? null)
    return send(res, 200, { ok: true })
  }
  if (is('POST', '/api/sessions/status')) {
    const { sessionId, status } = await readJson(req)
    if (!['started', 'completed', 'stopped'].includes(status)) throw new HttpError(400, 'invalid status')
    known(sessionId)
    setStatus.run(status, now(), sessionId)
    return send(res, 200, { ok: true })
  }
  if (is('POST', '/api/events')) {
    if (dbFull()) throw new HttpError(507, 'storage limit reached')
    const { events = [] } = await readJson(req)
    if (!Array.isArray(events)) throw new HttpError(400, 'events expected')
    for (const id of new Set(events.map((e) => e?.sessionId))) known(id)
    db.exec('BEGIN')
    try {
      for (const e of events) {
        const { sessionId, seq, t, wallTime, type, batch, robot, policy, ...payload } = e
        if (typeof t !== 'number') throw new HttpError(400, 'invalid time')
        insertEvent.run(sessionId, int(seq, 0, MAX_SEQ), t, text(wallTime, 40), text(type, 60), batch ?? null, robot ?? null, policy ?? null, JSON.stringify(payload))
      }
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
    return send(res, 200, { ok: true, stored: events.length })
  }
  if (is('POST', '/api/responses')) {
    if (dbFull()) throw new HttpError(507, 'storage limit reached')
    const r = await readJson(req)
    known(r.sessionId)
    const payload = JSON.stringify(r.answers ?? {})
    if (payload.length > 20_000) throw new HttpError(413, 'answer too large')
    upsertResponse.run(r.sessionId, text(r.kind, 40), int(r.batch ?? -1, -1, 100), String(r.robot ?? '').slice(0, 5), payload, now())
    return send(res, 200, { ok: true })
  }

  // -- everything below is for researchers
  requireAdmin(req)

  if (is('GET', '/api/sessions')) {
    const rows = db.prepare(`
      SELECT s.session_id, s.participant_id, s.bystander, s.language, s.cb_index, s.status, s.created_at, s.updated_at, s.preset, s.config_json,
             (SELECT COUNT(*) FROM events e WHERE e.session_id = s.session_id) AS n_events,
             (SELECT COUNT(*) FROM responses r WHERE r.session_id = s.session_id) AS n_responses
      FROM sessions s ORDER BY s.created_at DESC`).all()
    return send(res, 200, rows.map(({ config_json, ...r }) => {
      const c = JSON.parse(config_json)
      return { ...r, variant: c.variant ?? null, supervision: c.supervision ?? null, separate_outputs: c.separateOutputs ?? null }
    }))
  }

  if (is('GET', '/api/presets')) {
    const rows = db.prepare(`
      SELECT p.*, (SELECT COUNT(*) FROM sessions s WHERE s.preset = p.slug) AS started,
                  (SELECT COUNT(*) FROM sessions s WHERE s.preset = p.slug AND s.status = 'completed') AS completed
      FROM presets p ORDER BY p.rowid`).all()
    return send(res, 200, rows.map(({ config_json, ...p }) => ({ ...p, active: !!p.active, config: JSON.parse(config_json) })))
  }
  if (is('POST', '/api/presets')) {
    const b = await readJson(req)
    const name = text(String(b.name ?? '').trim(), 80)
    const slug = slugify(b.slug || name)
    if (!slug) throw new HttpError(400, 'the link name needs letters or numbers')
    if (getPreset.get(slug)) throw new HttpError(409, `the link name "${slug}" already exists`)
    insertPreset.run(slug, name, String(b.note ?? '').slice(0, 300), JSON.stringify(normalizeConfig(b.config)), b.active === false ? 0 : 1, now(), now())
    return send(res, 200, { slug })
  }
  const pm = path.match(/^\/api\/presets\/([a-z0-9-]{1,40})$/)
  if (pm && req.method === 'PUT') {
    if (!getPreset.get(pm[1])) throw new HttpError(404, 'not found')
    const b = await readJson(req)
    db.prepare('UPDATE presets SET name = ?, note = ?, config_json = ?, active = ?, updated_at = ? WHERE slug = ?')
      .run(text(String(b.name ?? '').trim(), 80), String(b.note ?? '').slice(0, 300), JSON.stringify(normalizeConfig(b.config)), b.active === false ? 0 : 1, now(), pm[1])
    return send(res, 200, { slug: pm[1] })
  }
  if (pm && req.method === 'DELETE') {
    const used = db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE preset = ?').get(pm[1]).n
    if (used) throw new HttpError(409, 'this preset already has sessions; switch it off instead')
    db.prepare('DELETE FROM presets WHERE slug = ?').run(pm[1])
    return send(res, 200, { ok: true })
  }

  // GET /api/export/events.csv | responses.csv | sessions.csv | all.json   (?session=<id> optional)
  const m = path.match(/^\/api\/export\/(events|responses|sessions)\.csv$/)
  if (m && req.method === 'GET') {
    const sid = url.searchParams.get('session')
    const table = m[1]
    const rows = sid
      ? db.prepare(`SELECT * FROM ${table} WHERE session_id = ?`).all(sid)
      : db.prepare(`SELECT * FROM ${table}`).all()
    const name = `${table}${sid ? '-' + sid.replace(/[^\w-]/g, '') : ''}.csv`
    return send(res, 200, toCsv(table === 'sessions' ? rows.map(flattenSession) : flatten(rows)), 'text/csv', { 'Content-Disposition': `attachment; filename="${name}"` })
  }
  if (is('GET', '/api/export/all.json')) {
    const out = {
      exportedAt: now(),
      presets: db.prepare('SELECT * FROM presets').all().map((p) => ({ ...p, config_json: JSON.parse(p.config_json) })),
      sessions: db.prepare('SELECT * FROM sessions').all().map((s) => ({ ...s, config_json: JSON.parse(s.config_json) })),
      events: flatten(db.prepare('SELECT * FROM events ORDER BY session_id, seq').all()),
      responses: flatten(db.prepare('SELECT * FROM responses').all()),
    }
    return send(res, 200, out, 'application/json', { 'Content-Disposition': 'attachment; filename="study-export.json"' })
  }
  throw new HttpError(404, 'not found')
}

// ---- static files (production build) --------------------------------------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wav': 'audio/wav',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json' }

/** Compressed here (once per file), so the shared proxy does not have to do it. */
const gzipped = new Map()
function gzip(path, body) {
  if (!gzipped.has(path)) gzipped.set(path, gzipSync(body, { level: 9 }))
  return gzipped.get(path)
}

function serveFile(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method not allowed')
  let path
  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    throw new HttpError(400, 'bad path')
  }
  if (path.includes('\0')) throw new HttpError(400, 'bad path')
  let p = normalize(join(DIST, path))
  if (p !== DIST && !p.startsWith(DIST + sep)) throw new HttpError(403, 'forbidden')
  if (!existsSync(p) || statSync(p).isDirectory()) {
    // pages (/, /admin, /s/<preset>) get the app; a missing asset is a real 404
    if (extname(p)) throw new HttpError(404, 'not found')
    p = join(DIST, 'index.html')
  }
  let body = readFileSync(p)
  const compress = ['.js', '.css', '.html'].includes(extname(p)) && /\bgzip\b/.test(String(req.headers['accept-encoding']))
  if (compress) body = gzip(p, body)
  const hashed = p.startsWith(join(DIST, 'assets') + sep)
  res.writeHead(200, {
    ...BASE_HEADERS,
    'Content-Type': MIME[extname(p)] || 'application/octet-stream',
    'Content-Length': body.length,
    Vary: 'Accept-Encoding',
    ...(compress ? { 'Content-Encoding': 'gzip' } : {}),
    'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  res.end(req.method === 'HEAD' ? undefined : body)
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost') // throws on malformed requests, so it stays inside the try
    if (url.pathname.startsWith('/api/')) return await api(req, res, url)
    if (PROD) return serveFile(req, res, url)
    send(res, 404, 'Run the web app with `npm run dev` (Vite on :5173).', 'text/plain')
  } catch (err) {
    const status = err instanceof HttpError ? err.status : err.code === 'ERR_INVALID_URL' ? 400 : 500
    if (status === 500) console.error(now(), req.method, req.url?.slice(0, 200), err)
    if (res.headersSent) return res.end()
    send(res, status, { error: status === 500 ? 'server error' : err.message })
  }
})
server.headersTimeout = 15_000
server.requestTimeout = 30_000

for (const sig of ['SIGTERM', 'SIGINT'])
  process.on(sig, () => {
    server.close(() => {
      db.close()
      process.exit(0)
    })
    server.closeIdleConnections()
    setTimeout(() => process.exit(0), 3000).unref()
  })

server.listen(PORT, HOST, () => {
  console.log(`Study server on http://${HOST}:${PORT}  (data: ${join(DATA_DIR, 'study.sqlite')})${PROD ? '  serving dist/' : ''}${ONLINE ? '  login required' : ''}`)
})
