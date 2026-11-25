/**
 * setTimeout wrapper that can be paused/resumed as a whole (participant
 * pause, "show rule" help overlay). Remaining times are preserved.
 */
type Timer = { fn: () => void; due: number; remaining: number; handle: number | null }

export class Scheduler {
  private timers = new Map<number, Timer>()
  private nextId = 1
  paused = false

  after(ms: number, fn: () => void): number {
    const id = this.nextId++
    const t: Timer = { fn, due: performance.now() + ms, remaining: ms, handle: null }
    this.timers.set(id, t)
    if (!this.paused) this.arm(id, t)
    return id
  }

  private arm(id: number, t: Timer) {
    t.due = performance.now() + t.remaining
    t.handle = window.setTimeout(() => {
      this.timers.delete(id)
      t.fn()
    }, t.remaining)
  }

  clear(id: number | null | undefined) {
    if (id == null) return
    const t = this.timers.get(id)
    if (t?.handle != null) clearTimeout(t.handle)
    this.timers.delete(id)
  }

  clearAll() {
    for (const id of [...this.timers.keys()]) this.clear(id)
  }

  /** ms remaining for a timer (respects pause). */
  remaining(id: number | null | undefined): number | null {
    if (id == null) return null
    const t = this.timers.get(id)
    if (!t) return null
    return this.paused ? t.remaining : Math.max(0, t.due - performance.now())
  }

  pause() {
    if (this.paused) return
    this.paused = true
    for (const t of this.timers.values()) {
      if (t.handle != null) clearTimeout(t.handle)
      t.handle = null
      t.remaining = Math.max(0, t.due - performance.now())
    }
  }

  resume() {
    if (!this.paused) return
    this.paused = false
    for (const [id, t] of this.timers) this.arm(id, t)
  }
}

export const scheduler = new Scheduler()
