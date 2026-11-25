/**
 * Event logger (proposal 5.6): pseudonymous, timestamped, event-level logs.
 * Every event is written to localStorage first (local backup, section 8) and
 * then flushed to the local SQLite server in small batches.
 */
export interface SessionMeta {
  sessionId: string
  participantId: string
  bystander: string
  language: string
  cbIndex: number
  [k: string]: unknown
}

export interface LogEvent {
  sessionId: string
  seq: number
  /** ms since session start (performance.now based, monotonic). */
  t: number
  wallTime: string
  type: string
  batch?: number | null
  robot?: string | null
  policy?: string | null
  [k: string]: unknown
}

type Listener = (s: { online: boolean; pending: number; total: number }) => void

const LS_PREFIX = 'hri-study:'

class Logger {
  private meta: SessionMeta | null = null
  private seq = 0
  private t0 = 0
  private queue: LogEvent[] = []
  private flushing = false
  private timer: number | null = null
  private listeners = new Set<Listener>()
  online = true
  /** Current context added to every event. */
  context: { batch: number | null; robot: string | null; policy: string | null } = { batch: null, robot: null, policy: null }

  get sessionId() {
    return this.meta?.sessionId ?? null
  }

  now() {
    return performance.now() - this.t0
  }

  async startSession(meta: SessionMeta) {
    this.meta = meta
    this.seq = 0
    this.t0 = performance.now()
    this.queue = []
    try {
      localStorage.setItem(`${LS_PREFIX}session:${meta.sessionId}`, JSON.stringify(meta))
    } catch {}
    this.post('/api/sessions', meta).catch(() => this.setOnline(false))
    if (this.timer) clearInterval(this.timer)
    this.timer = window.setInterval(() => this.flush(), 1500)
    window.addEventListener('beforeunload', () => this.flush(true))
  }

  log(type: string, data: Record<string, unknown> = {}): LogEvent | null {
    if (!this.meta) return null
    const e: LogEvent = {
      sessionId: this.meta.sessionId,
      seq: ++this.seq,
      t: Math.round(this.now() * 10) / 10,
      wallTime: new Date().toISOString(),
      type,
      ...this.context,
      ...data,
    }
    this.queue.push(e)
    try {
      const key = `${LS_PREFIX}events:${this.meta.sessionId}`
      const prev = localStorage.getItem(key)
      localStorage.setItem(key, (prev ? prev + '\n' : '') + JSON.stringify(e))
    } catch {}
    if (import.meta.env.DEV) console.debug('[log]', type, e)
    this.emit()
    return e
  }

  async saveResponse(kind: string, answers: Record<string, unknown>, batch = -1, robot = '') {
    if (!this.meta) return
    const body = { sessionId: this.meta.sessionId, kind, batch, robot, answers }
    try {
      const key = `${LS_PREFIX}responses:${this.meta.sessionId}`
      const prev = JSON.parse(localStorage.getItem(key) || '[]')
      prev.push({ ...body, savedAt: new Date().toISOString() })
      localStorage.setItem(key, JSON.stringify(prev))
    } catch {}
    this.log('questionnaire_submitted', { kind, answers })
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await this.post('/api/responses', body)
        this.setOnline(true)
        return
      } catch {
        this.setOnline(false)
        await new Promise((r) => setTimeout(r, 800))
      }
    }
  }

  async setStatus(status: string) {
    if (!this.meta) return
    await this.flush()
    this.post('/api/sessions/status', { sessionId: this.meta.sessionId, status }).catch(() => {})
  }

  async flush(beacon = false) {
    if (!this.queue.length || this.flushing) return
    const batch = this.queue.slice(0, 200)
    if (beacon && navigator.sendBeacon) {
      navigator.sendBeacon('/api/events', new Blob([JSON.stringify({ events: this.queue })], { type: 'application/json' }))
      return
    }
    this.flushing = true
    try {
      await this.post('/api/events', { events: batch })
      this.queue.splice(0, batch.length)
      this.setOnline(true)
    } catch {
      this.setOnline(false)
    } finally {
      this.flushing = false
      this.emit()
    }
  }

  private async post(url: string, body: unknown) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return r.json()
  }

  private setOnline(v: boolean) {
    if (this.online !== v) {
      this.online = v
      this.emit()
    }
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  private emit() {
    const s = { online: this.online, pending: this.queue.length, total: this.seq }
    this.listeners.forEach((l) => l(s))
  }

  /** Local backup export (if the server was unreachable). */
  exportLocal(sessionId = this.meta?.sessionId) {
    if (!sessionId) return null
    const events = (localStorage.getItem(`${LS_PREFIX}events:${sessionId}`) || '').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    const responses = JSON.parse(localStorage.getItem(`${LS_PREFIX}responses:${sessionId}`) || '[]')
    const session = JSON.parse(localStorage.getItem(`${LS_PREFIX}session:${sessionId}`) || 'null')
    return { session, events, responses }
  }
}

export const logger = new Logger()
