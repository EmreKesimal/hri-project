/**
 * Event logger (proposal 5.6): pseudonymous, timestamped, event-level logs.
 * Every event is written to localStorage first (local backup, section 8) and
 * then flushed to the SQLite server in small batches. Everything that could
 * not be delivered stays queued and is retried until the page is closed.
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
  /** session row not stored by the server yet (always sent first) */
  private metaPending = false
  /** answers and status changes waiting for delivery, in order */
  private outbox: { url: string; body: unknown }[] = []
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
    this.outbox = []
    this.metaPending = true
    try {
      localStorage.setItem(`${LS_PREFIX}session:${meta.sessionId}`, JSON.stringify(meta))
    } catch {}
    void this.flush()
    if (this.timer) clearInterval(this.timer)
    this.timer = window.setInterval(() => this.flush(), 1500)
    window.removeEventListener('pagehide', this.beacon)
    window.addEventListener('pagehide', this.beacon)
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
    this.outbox.push({ url: '/api/responses', body })
    await this.flush()
  }

  async setStatus(status: string) {
    if (!this.meta) return
    this.outbox.push({ url: '/api/sessions/status', body: { sessionId: this.meta.sessionId, status } })
    await this.flush()
  }

  /** Last attempt while the page closes; the server ignores events it already has. */
  private beacon = () => {
    if (this.queue.length && !this.metaPending) navigator.sendBeacon?.('/api/events', new Blob([JSON.stringify({ events: this.queue.slice(0, 200) })], { type: 'application/json' }))
    for (const o of this.outbox) navigator.sendBeacon?.(o.url, new Blob([JSON.stringify(o.body)], { type: 'application/json' }))
  }

  async flush() {
    if (this.flushing || !this.meta || !this.status().pending) return
    this.flushing = true
    try {
      if (this.metaPending) {
        await this.post('/api/sessions', this.meta)
        this.metaPending = false
      }
      while (this.queue.length) {
        const batch = this.queue.slice(0, 200)
        await this.post('/api/events', { events: batch })
        this.queue.splice(0, batch.length)
      }
      while (this.outbox.length) {
        await this.post(this.outbox[0].url, this.outbox[0].body)
        this.outbox.shift()
      }
      this.setOnline(true)
    } catch {
      this.setOnline(false)
    } finally {
      this.flushing = false
      this.emit()
    }
  }

  private async post(url: string, body: unknown) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return r.json()
  }

  private setOnline(v: boolean) {
    if (this.online !== v) {
      this.online = v
      this.emit()
    }
  }

  status() {
    return { online: this.online, pending: this.queue.length + this.outbox.length + (this.metaPending ? 1 : 0), total: this.seq }
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  private emit() {
    const s = this.status()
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

  downloadBackup() {
    const data = this.exportLocal()
    if (!data) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    a.download = `backup-${this.sessionId}.json`
    a.click()
  }
}

export const logger = new Logger()
