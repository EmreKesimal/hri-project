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
export type LineKey = 'correct-red' | 'correct-blue' | 'correct-yellow' | 'greeting' | 'training-greeting' | 'headphone-check' | 'speaker-check'

const LINE_KEYS: LineKey[] = ['correct-red', 'correct-blue', 'correct-yellow', 'greeting', 'training-greeting', 'headphone-check', 'speaker-check']

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }

export interface PlayResult {
  key: LineKey
  channel: Channel
  /** performance.now() when headphone playback actually started. */
  startedAt: number
  /** performance.now() when the speaker copy started (public only). */
  speakerStartedAt?: number
  durationMs: number
  sinkOk: boolean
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
  lastError: string | null = null

  get sinkSupported() {
    return typeof (HTMLMediaElement.prototype as SinkAudio).setSinkId === 'function'
  }

  async configure(opts: { lang: Lang; headphonesId: string; speakersId: string; speakerVolume?: number; headphoneVolume?: number }) {
    this.lang = opts.lang
    this.headphonesId = opts.headphonesId
    this.speakersId = opts.speakersId
    this.speakerVolume = opts.speakerVolume ?? 1
    this.headphoneVolume = opts.headphoneVolume ?? 1
    this.hp.clear()
    this.sp.clear()
    await Promise.all(
      LINE_KEYS.flatMap((k) => [this.element(this.hp, k, this.headphonesId, this.headphoneVolume), this.element(this.sp, k, this.speakersId, this.speakerVolume)]),
    )
    await this.setupCtx()
  }

  private async element(map: Map<string, SinkAudio>, key: LineKey, sink: string, volume: number) {
    const el = new Audio(`/audio/${this.lang}/${key}.wav`) as SinkAudio
    el.preload = 'auto'
    el.volume = volume
    if (this.sinkSupported && sink && sink !== 'default') {
      try {
        await el.setSinkId!(sink)
      } catch (e) {
        this.lastError = `setSinkId failed: ${(e as Error).message}`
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

  /** Plays a recorded line. Resolves when playback ENDS. onStart fires at actual onset. */
  play(key: LineKey, channel: Channel, onStart?: (r: PlayResult) => void): Promise<PlayResult> {
    const hp = this.hp.get(key) ?? (new Audio(`/audio/${this.lang}/${key}.wav`) as SinkAudio)
    const sp = channel === 'public' ? this.sp.get(key) : undefined
    return new Promise((resolve) => {
      const res: PlayResult = { key, channel, startedAt: 0, durationMs: 0, sinkOk: !this.lastError }
      hp.currentTime = 0
      if (sp) sp.currentTime = 0
      const onPlaying = () => {
        res.startedAt = performance.now()
        res.durationMs = Math.round((hp.duration || 0) * 1000)
        onStart?.(res)
      }
      const onSpPlaying = () => (res.speakerStartedAt = performance.now())
      const done = () => {
        hp.removeEventListener('playing', onPlaying)
        hp.removeEventListener('ended', done)
        sp?.removeEventListener('playing', onSpPlaying)
        resolve(res)
      }
      hp.addEventListener('playing', onPlaying, { once: true })
      hp.addEventListener('ended', done, { once: true })
      sp?.addEventListener('playing', onSpPlaying, { once: true })
      // Start both outputs in the same task so onsets are as close as possible.
      const ps = [hp.play(), sp?.play()]
      ps.forEach((p) =>
        p?.catch((e: Error) => {
          this.lastError = e.message
          done()
        }),
      )
    })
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

export async function listOutputs(requestLabels = false): Promise<MediaDeviceInfo[]> {
  if (requestLabels) {
    // Device names are only exposed after a media permission grant. The stream
    // is stopped immediately - nothing is recorded (proposal 5.6).
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true })
      s.getTracks().forEach((t) => t.stop())
    } catch {}
  }
  const all = await navigator.mediaDevices.enumerateDevices()
  return all.filter((d) => d.kind === 'audiooutput')
}
