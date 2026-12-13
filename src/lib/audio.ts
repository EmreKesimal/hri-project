/**
 * Audio routing (proposal 5.2). Two physical outputs:
 *   - headphones: worn by the participant for the whole session
 *   - speakers:   room speakers, audible to a bystander
 * Private speech plays on headphones only; public speech plays the SAME file
 * on headphones (same element, same volume) and, simultaneously, on speakers.
 * Output selection uses HTMLMediaElement.setSinkId (Chrome / Edge).
 */
import type { Lang } from '../config/study'

export type Channel = 'headphones' | 'public'
const LINE_KEYS = [
  'correct-red',
  'correct-blue',
  'correct-yellow',
  'greeting-A',
  'greeting-B',
  'greeting-C',
  'training-greeting',
  'headphone-check',
  'speaker-check',
] as const
export type LineKey = (typeof LINE_KEYS)[number]

const MAX_LINE_MS = 10000

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }

export interface PlayResult {
  key: LineKey
  channel: Channel
  /** performance.now() when headphone playback actually started. */
  startedAt: number
  /** performance.now() when the speaker copy started (public only). */
  speakerStartedAt?: number
  durationMs: number
  /** Playback error on either output, if any. */
  error: string | null
}

class AudioEngine {
  lang: Lang = 'en'
  headphonesId = 'default'
  speakersId = 'default'
  speakerVolume = 1
  headphoneVolume = 1
  private hp = new Map<string, SinkAudio>()
  private sp = new Map<string, SinkAudio>()
  private ctx: AudioContext | null = null
  private configKey = ''
  private files = new Map<string, Promise<string>>()
  /** Last routing/playback problem since the outputs were configured. */
  lastError: string | null = null

  get sinkSupported() {
    return typeof (HTMLMediaElement.prototype as SinkAudio).setSinkId === 'function'
  }

  async configure(opts: { lang: Lang; headphonesId: string; speakersId: string; speakerVolume?: number; headphoneVolume?: number }) {
    const key = JSON.stringify(opts)
    if (key === this.configKey && !this.lastError) return
    this.configKey = key
    this.lastError = null
    this.lang = opts.lang
    this.headphonesId = opts.headphonesId
    this.speakersId = opts.speakersId
    this.speakerVolume = opts.speakerVolume ?? 1
    this.headphoneVolume = opts.headphoneVolume ?? 1
    this.hp.clear()
    this.sp.clear()
    await Promise.all(
      LINE_KEYS.flatMap((k) => [
        this.element(this.hp, k, 'headphones', this.headphonesId, this.headphoneVolume),
        this.element(this.sp, k, 'speakers', this.speakersId, this.speakerVolume),
      ]),
    )
    await this.setupCtx()
  }

  /**
   * Lines are downloaded completely before the session and played from memory,
   * so that network delays (online version) never shift a robot's speech onset.
   */
  private file(key: string): Promise<string> {
    const url = `/audio/${this.lang}/${key}.wav`
    let p = this.files.get(url)
    if (!p) {
      p = fetch(url)
        .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((b) => URL.createObjectURL(b))
        .catch(() => {
          this.files.delete(url) // retry next time, stream it for now
          return url
        })
      this.files.set(url, p)
    }
    return p
  }

  private async element(map: Map<string, SinkAudio>, key: LineKey, role: string, sink: string, volume: number) {
    const el = new Audio(await this.file(key)) as SinkAudio
    el.preload = 'auto'
    el.volume = volume
    if (this.sinkSupported && sink && sink !== 'default') {
      try {
        await el.setSinkId!(sink)
      } catch (e) {
        this.lastError = `Cannot use the selected ${role}: ${(e as Error).message}`
      }
    }
    el.load()
    map.set(key, el)
  }

  private async setupCtx() {
    try {
      this.ctx?.close()
      this.ctx = new AudioContext()
      const c = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }
      if (c.setSinkId && this.headphonesId !== 'default') await c.setSinkId(this.headphonesId)
    } catch {
      /* SFX fall back to default output */
    }
  }

  /**
   * Plays a recorded line. 'headphones' uses the headphones only; 'public' uses
   * headphones and speakers together. Resolves when BOTH outputs have ended (or
   * failed), so one failing output never cuts the other one off.
   */
  play(key: LineKey, channel: Channel, onStart?: (r: PlayResult) => void): Promise<PlayResult> {
    const res: PlayResult = { key, channel, startedAt: 0, durationMs: 0, error: null }
    const hp = this.hp.get(key) ?? (new Audio(`/audio/${this.lang}/${key}.wav`) as SinkAudio)
    const sp = channel === 'public' ? this.sp.get(key) : undefined
    let started = false
    const first = (el: SinkAudio) => {
      if (started) return
      started = true
      res.durationMs = Math.round((el.duration || 0) * 1000)
      onStart?.(res)
    }
    const one = (el: SinkAudio, role: string, onPlaying: () => void) =>
      new Promise<void>((resolve) => {
        el.currentTime = 0
        const playing = () => {
          onPlaying()
          first(el)
        }
        const done = () => {
          clearTimeout(guard)
          el.removeEventListener('playing', playing)
          el.removeEventListener('ended', done)
          el.removeEventListener('error', failed)
          resolve()
        }
        const failed = (e?: unknown) => {
          const msg = e instanceof Error ? e.message : (el.error?.message ?? 'playback failed')
          res.error = this.lastError = `${role}: ${msg}`
          done()
        }
        // a vanished output may never fire 'ended'; the task must not hang on it
        const guard = window.setTimeout(() => failed(new Error('did not finish')), MAX_LINE_MS)
        el.addEventListener('playing', playing, { once: true })
        el.addEventListener('ended', done, { once: true })
        el.addEventListener('error', failed, { once: true })
        el.play().catch(failed)
      })
    // Start both outputs in the same task so onsets are as close as possible.
    const outputs = [one(hp, 'headphones', () => (res.startedAt = performance.now()))]
    if (sp) outputs.push(one(sp, 'speakers', () => (res.speakerStartedAt = performance.now())))
    return Promise.all(outputs).then(() => res)
  }

  /** Plays the speaker check on the room speakers only (researcher setup). */
  testSpeakers() {
    const el = this.sp.get('speaker-check')
    if (!el) return Promise.resolve()
    el.currentTime = 0
    return el.play().catch((e: Error) => void (this.lastError = `speakers: ${e.message}`))
  }

  /** Short synthesized UI sounds - headphones only, identical in all conditions. */
  sfx(kind: 'correct' | 'error' | 'drop' | 'arrive' | 'click') {
    const ctx = this.ctx
    if (!ctx) return
    if (ctx.state === 'suspended') ctx.resume()
    const t = ctx.currentTime
    const g = ctx.createGain()
    g.connect(ctx.destination)
    const osc = (type: OscillatorType, f: number, start: number, dur: number, vol: number) => {
      const o = ctx.createOscillator()
      const og = ctx.createGain()
      o.type = type
      o.frequency.setValueAtTime(f, t + start)
      og.gain.setValueAtTime(0, t + start)
      og.gain.linearRampToValueAtTime(vol, t + start + 0.012)
      og.gain.exponentialRampToValueAtTime(0.0001, t + start + dur)
      o.connect(og).connect(g)
      o.start(t + start)
      o.stop(t + start + dur + 0.05)
    }
    const v = 0.18 * this.headphoneVolume
    if (kind === 'correct') {
      osc('sine', 880, 0, 0.18, v)
      osc('sine', 1320, 0.07, 0.22, v * 0.8)
    } else if (kind === 'error') {
      osc('triangle', 220, 0, 0.25, v * 0.9)
    } else if (kind === 'drop') {
      // cardboard thump: filtered noise burst
      const len = Math.floor(ctx.sampleRate * 0.12)
      const buf = ctx.createBuffer(1, len, ctx.sampleRate)
      const d = buf.getChannelData(0)
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3)
      const src = ctx.createBufferSource()
      src.buffer = buf
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 420
      const ng = ctx.createGain()
      ng.gain.value = v * 2.2
      src.connect(lp).connect(ng).connect(g)
      src.start(t)
    } else if (kind === 'arrive') {
      osc('sine', 660, 0, 0.14, v * 0.6)
      osc('sine', 990, 0.11, 0.2, v * 0.6)
    } else if (kind === 'click') {
      osc('square', 1800, 0, 0.03, v * 0.25)
    }
  }

  unlock() {
    this.ctx?.resume()
  }
}

export const audio = new AudioEngine()

/**
 * Selectable outputs. Browsers hide device IDs and names until a one-off media
 * permission is granted, and then also list "default" aliases; both are left
 * out so that every entry is one real device.
 */
export async function listOutputs(requestLabels = false): Promise<{ devices: MediaDeviceInfo[]; systemDefault: string | null }> {
  if (requestLabels) {
    // The stream is stopped immediately - nothing is recorded (proposal 5.6).
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true })
      s.getTracks().forEach((t) => t.stop())
    } catch {}
  }
  const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput')
  const devices = all.filter((d) => d.deviceId && d.label && d.deviceId !== 'default' && d.deviceId !== 'communications')
  // The alias is labelled "Default - <device name>".
  const alias = all.find((d) => d.deviceId === 'default')?.label ?? ''
  return { devices, systemDefault: devices.find((d) => alias.endsWith(d.label))?.deviceId ?? null }
}

const HEADPHONES = /head(phone|set)|ear(phone|bud|pod)|airpod|buds|kulakl|bluetooth|usb/i
const SPEAKERS = /speaker|hoparl/i
const VIRTUAL = /teams|zoom|blackhole|multi-output|aggregate|virtual|loopback/i

/** Bluetooth headphones add ~150-250 ms output latency the page cannot measure. */
export const isBluetooth = (label?: string) => !!label && /bluetooth|airpod/i.test(label)

/** Best guess for the two outputs; the researcher confirms it by listening. */
export function suggestOutputs(devices: MediaDeviceInfo[]): { headphones?: string; speakers?: string } {
  const real = devices.filter((d) => !VIRTUAL.test(d.label))
  // e.g. macOS "External Headphones (Built-in)", "MacBook Air Speakers (Built-in)"
  const headphones = real.find((d) => HEADPHONES.test(d.label) && !SPEAKERS.test(d.label))
  const speakers = real.find((d) => SPEAKERS.test(d.label))
  return { headphones: headphones?.deviceId, speakers: speakers?.deviceId }
}
