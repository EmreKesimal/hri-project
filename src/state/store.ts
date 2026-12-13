/**
 * Deterministic, rule-based state machine for the session, the sorting task
 * and the robots' scripted behaviour (proposal 5.2 "Software/algorithms").
 */
import { create } from 'zustand'
import {
  APP_VERSION,
  ROBOT_POLICY,
  TASK,
  TIMING,
  TRAINING_RULE,
  type BinId,
  type Bystander,
  type Lang,
  type Policy,
  type RobotId,
  type SortingRule,
  type StudyParams,
  type Supervision,
  variantOf,
} from '../config/study'
import { translate, binLabel } from '../config/i18n'
import { makeBatch, type PackageItem } from '../lib/codes'
import type { Counterbalance } from '../lib/counterbalance'
import { hashString, mulberry32 } from '../lib/rng'
import { scheduler } from '../lib/scheduler'
import { logger } from '../lib/logger'
import { audio, listOutputs, type LineKey } from '../lib/audio'

export type Phase =
  | 'setup'
  | 'consent'
  | 'background'
  | 'instructions'
  | 'trainingIntro'
  | 'training'
  | 'trainingDone'
  | 'batchIntro'
  | 'batch'
  | 'batchRating'
  | 'batchDone'
  | 'post'
  | 'debrief'
  | 'stopped'

export type Stage =
  | 'idle'
  | 'robotArriving'
  | 'greeting'
  | 'arriving' // package travelling along the conveyor
  | 'ready' // on the bench, timer running
  | 'inBin' // dropped into a container (correct or not)
  | 'returning' // misplaced package coming back to the bench
  | 'resort' // back on the bench after an error, must be re-sorted
  | 'leaving' // timed out, carried away on the out-feed conveyor
  | 'complete'

export type ActorId = RobotId | 'T'
export type Gaze = { kind: 'neutral' } | { kind: 'participant' } | { kind: 'bin'; bin: BinId } | { kind: 'package' }

export interface SessionConfig {
  sessionId: string
  participantId: string
  bystander: Bystander
  lang: Lang
  cbIndex: number
  cb: Counterbalance
  captions: boolean
  quality: 'high' | 'low'
  headphonesId: string
  speakersId: string
  headphonesLabel: string
  speakersLabel: string
  /** false only for demo sessions: both roles share one physical output */
  separateOutputs: boolean
  speakerVolume: number
  params: StudyParams
  supervision: Supervision
  /** preset link or preset the settings came from */
  preset: string | null
  /** started from a participant link rather than the researcher screen */
  viaLink: boolean
  /** where the participant reported hearing the two test sounds (links only) */
  audioCheck?: { headphones: string | null; speakers: string | null }
}

export interface TaskState {
  mode: 'training' | 'batch'
  batchIndex: number // 0-5, -1 for training
  robot: ActorId
  policy: Policy | null
  rule: SortingRule
  items: PackageItem[]
  idx: number
  stage: Stage
  attempt: number
  presentedAt: number
  firstDragAt: number | null
  errorAt: number | null
  returnedAt: number | null
  dropBin: BinId | null
  placed: Record<BinId, string[]>
  stats: { correctFirstTry: number; errors: number; repeatErrors: number; timeouts: number; responses: number; recoveryMs: number[] }
  timerId: number | null
  timerTotal: number
}

export interface Feedback {
  kind: 'correct' | 'incorrect' | 'timeout'
  bin?: BinId
  id: number
}

interface StoreState {
  phase: Phase
  session: SessionConfig | null
  task: TaskState | null
  batchIndex: number
  lastBatch: { index: number; robot: RobotId; policy: Policy; stats: TaskState['stats'] } | null
  activeRobot: ActorId | null
  gaze: Partial<Record<ActorId, Gaze>>
  speaking: ActorId | null
  caption: string | null
  feedback: Feedback | null
  dragging: boolean
  hoverBin: BinId | null
  paused: boolean
  pausedAt: number
  sceneReady: boolean

  t: (key: string, vars?: Record<string, string | number>) => string
  startSession: (cfg: SessionConfig) => Promise<void>
  setPhase: (p: Phase) => void
  startTraining: () => void
  showBatchIntro: (i: number) => void
  startBatch: () => void
  robotArrived: (id: ActorId) => void
  packageArrived: () => void
  dragStart: () => void
  setHoverBin: (b: BinId | null) => void
  drop: (bin: BinId | null) => void
  packageReturned: () => void
  packageLeft: () => void
  afterBatchQuestions: () => void
  pause: () => void
  resume: () => void
  stopSession: () => void
  finishStudy: () => void
  setSceneReady: () => void
}

const emptyPlaced = (): Record<BinId, string[]> => ({ red: [], blue: [], yellow: [] })
let feedbackSeq = 0

export const useStudy = create<StoreState>((set, get) => {
  const lang = () => get().session?.lang ?? 'en'
  const patchTask = (p: Partial<TaskState>) => set((s) => ({ task: s.task ? { ...s.task, ...p } : s.task }))
  const setGaze = (id: ActorId, g: Gaze) => set((s) => ({ gaze: { ...s.gaze, [id]: g } }))
  const current = () => {
    const t = get().task
    return t ? t.items[t.idx] : null
  }

  function speak(robot: ActorId, key: LineKey, channel: 'headphones' | 'public', logExtra: Record<string, unknown> = {}) {
    const cueAt = performance.now()
    const caption = get().session?.captions ? captionFor(key) : null
    return audio.play(key, channel, (r) => {
      set({ speaking: robot, caption })
      logger.log('robot_speech_start', {
        line: key,
        channel,
        onsetLagMs: Math.round((r.startedAt || r.speakerStartedAt!) - cueAt),
        durationMs: r.durationMs,
        ...logExtra,
      })
    }).then((r) => {
      set({ speaking: null, caption: null })
      logger.log('robot_speech_end', {
        line: key,
        channel,
        speakerOnsetLagMs: r.speakerStartedAt && r.startedAt ? Math.round(r.speakerStartedAt - r.startedAt) : null,
        /** which outputs really played; a public line needs both (5.2) */
        headphonesPlayed: r.startedAt > 0,
        speakersPlayed: channel === 'public' ? r.speakerStartedAt != null : null,
        audioError: r.error ?? audio.lastError,
        ...logExtra,
      })
      return r
    })
  }

  function captionFor(key: LineKey): string {
    const l = lang()
    if (key.startsWith('correct-')) {
      const bin = key.slice(8) as BinId
      return l === 'tr' ? `Bu paket ${binLabel('tr', bin).toLowerCase()} konteynere konmalı.` : `That package belongs in the ${binLabel('en', bin).toLowerCase()} container.`
    }
    if (key.startsWith('greeting-')) {
      const id = key.slice(9)
      return l === 'tr' ? `Merhaba, ben Asistan ${id}. Bu partide size ben yardımcı olacağım.` : `Hello, I am Assistant ${id}. I will assist you with this batch.`
    }
    if (key === 'training-greeting') return l === 'tr' ? 'Merhaba. Her partide birimiz çalışma istasyonunda size eşlik edecek.' : 'Hello. In each batch, one of us will join you at the workstation.'
    return ''
  }

  function presentNext() {
    const t = get().task
    if (!t) return
    patchTask({ stage: 'arriving', attempt: 1, errorAt: null, returnedAt: null, dropBin: null, firstDragAt: null, timerId: null })
  }

  function finishPackage() {
    const t = get().task
    if (!t) return
    const nextIdx = t.idx + 1
    if (nextIdx < t.items.length) {
      patchTask({ idx: nextIdx, stage: 'idle' })
      scheduler.after(TIMING.interPackageMs, presentNext)
    } else {
      patchTask({ stage: 'complete' })
      scheduler.after(900, endBatch)
    }
  }

  function endBatch() {
    const t = get().task
    if (!t) return
    logger.log('batch_end', {
      mode: t.mode,
      rule: t.rule.id,
      ...t.stats,
      recoveryMs: t.stats.recoveryMs,
      responseTriggered: t.stats.responses > 0,
    })
    if (t.robot !== 'T') setGaze(t.robot, { kind: 'neutral' })
    if (t.mode === 'training') {
      set({ phase: 'trainingDone', activeRobot: null })
      logger.log('training_end')
      return
    }
    const robot = t.robot as RobotId
    set({ lastBatch: { index: t.batchIndex, robot, policy: ROBOT_POLICY[robot], stats: t.stats } })
    if (t.stats.responses > 0) {
      set({ phase: 'batchRating' })
    } else {
      logger.log('batch_no_response', { note: 'no robot response triggered - no rating requested' })
      set({ phase: 'batchDone' })
    }
  }

  /** The scripted response of the active robot to a first error on a package. */
  function robotRespond(wrongBin: BinId, correctBin: BinId) {
    const t = get().task
    if (!t || t.mode !== 'batch' || t.robot === 'T') return
    const robot = t.robot
    const policy = ROBOT_POLICY[robot]
    patchTask({ stats: { ...t.stats, responses: t.stats.responses + 1 } })
    logger.log('robot_response_triggered', { packageId: current()?.id, wrongBin, correctBin })

    scheduler.after(TIMING.errorGazeDelayMs, () => {
      setGaze(robot, { kind: 'bin', bin: wrongBin })
      logger.log('robot_gaze_start', { target: `bin:${wrongBin}` })
    })
    if (policy === 'silent') {
      scheduler.after(TIMING.errorGazeDelayMs + TIMING.silentGazeHoldMs, () => {
        setGaze(robot, { kind: 'neutral' })
        logger.log('robot_gaze_end', { target: 'neutral' })
      })
    } else {
      scheduler.after(TIMING.speechDelayMs, () => {
        setGaze(robot, { kind: 'participant' })
        logger.log('robot_gaze_end', { target: 'participant' })
        speak(robot, `correct-${correctBin}` as LineKey, policy === 'public' ? 'public' : 'headphones', { correctBin }).then(() => {
          scheduler.after(300, () => setGaze(robot, { kind: 'neutral' }))
        })
      })
    }
  }

  function showFeedback(fb: Omit<Feedback, 'id'>, ttl = 2600) {
    const id = ++feedbackSeq
    set({ feedback: { ...fb, id } })
    window.setTimeout(() => {
      if (get().feedback?.id === id) set({ feedback: null })
    }, ttl)
  }

  function onTimeout() {
    const t = get().task
    const item = current()
    if (!t || !item || t.stage !== 'ready') return
    if (get().dragging) {
      // never yank a package out of the participant's hand - give a grace period
      patchTask({ timerId: scheduler.after(800, onTimeout) })
      return
    }
    logger.log('package_timeout', { packageId: item.id, code: item.code, correctBin: item.correctBin })
    patchTask({ stage: 'leaving', timerId: null, stats: { ...t.stats, timeouts: t.stats.timeouts + 1 } })
    showFeedback({ kind: 'timeout' }, 1800)
  }

  return {
    phase: 'setup',
    session: null,
    task: null,
    batchIndex: 0,
    lastBatch: null,
    activeRobot: null,
    gaze: {},
    speaking: null,
    caption: null,
    feedback: null,
    dragging: false,
    hoverBin: null,
    paused: false,
    pausedAt: 0,
    sceneReady: false,

    t: (key, vars) => translate(lang(), key, vars, get().session?.supervision === 'remote'),

    async startSession(cfg) {
      set({ session: cfg })
      await logger.startSession({
        sessionId: cfg.sessionId,
        participantId: cfg.participantId,
        bystander: cfg.bystander,
        language: cfg.lang,
        cbIndex: cfg.cbIndex,
        robotOrder: cfg.cb.robotOrder.slice(0, cfg.params.batches),
        ruleOrder: cfg.cb.ruleOrder.slice(0, cfg.params.batches).map((r) => r.id),
        dockOrder: cfg.cb.dockOrder,
        captions: cfg.captions,
        quality: cfg.quality,
        speakerVolume: cfg.speakerVolume,
        headphones: cfg.headphonesLabel,
        speakers: cfg.speakersLabel,
        separateOutputs: cfg.separateOutputs,
        audioCheck: cfg.audioCheck ?? null,
        preset: cfg.preset,
        viaLink: cfg.viaLink,
        supervision: cfg.supervision,
        variant: variantOf(cfg.params),
        timing: { ...TIMING, packageTimeLimitMs: cfg.params.packageTimeLimitMs },
        task: { ...TASK, packagesPerBatch: cfg.params.packagesPerBatch, trainingPackages: cfg.params.trainingPackages, batches: cfg.params.batches },
        userAgent: navigator.userAgent,
        screen: `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}`,
        appVersion: APP_VERSION,
      })
      await audio.configure({ lang: cfg.lang, headphonesId: cfg.headphonesId, speakersId: cfg.speakersId, speakerVolume: cfg.speakerVolume })
      logger.log('session_start', {
        robotOrder: cfg.cb.robotOrder.join(''),
        ruleOrder: cfg.cb.ruleOrder.map((r) => r.id).join(','),
        dockOrder: cfg.cb.dockOrder.join(''),
        sinkSupported: audio.sinkSupported,
        headphones: cfg.headphonesLabel,
        speakers: cfg.speakersLabel,
        separateOutputs: cfg.separateOutputs,
        preset: cfg.preset,
        variant: variantOf(cfg.params),
        audioError: audio.lastError,
      })
      // a device unplugged mid-session would silently change the manipulation
      if (cfg.separateOutputs) {
        navigator.mediaDevices.ondevicechange = async () => {
          const { devices } = await listOutputs()
          const has = (id: string) => id === 'default' || devices.some((d) => d.deviceId === id)
          const headphones = has(cfg.headphonesId)
          const speakers = has(cfg.speakersId)
          if (!headphones || !speakers) audio.lastError = `${headphones ? 'speakers' : 'headphones'} disconnected`
          logger.log('audio_devices_changed', { headphonesConnected: headphones, speakersConnected: speakers })
        }
      }
      get().setPhase('consent')
    },

    setPhase(p) {
      logger.log('phase', { phase: p })
      set({ phase: p })
    },

    startTraining() {
      const s = get().session!
      const rng = mulberry32(hashString(`${s.participantId}|training`))
      const items = makeBatch(rng, TRAINING_RULE, s.params.trainingPackages, 'practice')
      logger.context = { batch: 0, robot: 'T', policy: null }
      logger.log('training_start', { rule: TRAINING_RULE.id, codes: items.map((i) => i.code) })
      set({
        phase: 'training',
        activeRobot: 'T',
        task: newTask('training', -1, 'T', null, TRAINING_RULE, items),
        feedback: null,
      })
    },

    showBatchIntro(i) {
      logger.context = { batch: null, robot: null, policy: null }
      set({ batchIndex: i, phase: 'batchIntro', feedback: null })
      logger.log('phase', { phase: 'batchIntro', batchIndex: i + 1 })
    },

    startBatch() {
      const s = get().session!
      const i = get().batchIndex
      const robot = s.cb.robotOrder[i]
      const rule = s.cb.ruleOrder[i]
      const policy = ROBOT_POLICY[robot]
      const rng = mulberry32(hashString(`${s.participantId}|batch${i + 1}|${rule.id}`))
      const items = makeBatch(rng, rule, s.params.packagesPerBatch, `b${i + 1}`)
      logger.context = { batch: i + 1, robot, policy }
      logger.log('batch_start', { rule: rule.id, rulePosition: rule.position, ruleMap: rule.map, codes: items.map((x) => `${x.code}:${x.correctBin}`) })
      const prev = get().activeRobot
      set({ phase: 'batch', task: newTask('batch', i, robot, policy, rule, items), feedback: null })
      if (prev && prev !== robot) {
        set({ activeRobot: null })
        logger.log('robot_depart', { robot: prev })
        scheduler.after(TIMING.robotSwapGapMs, () => {
          set({ activeRobot: robot })
          logger.log('robot_called', { robot })
        })
      } else {
        set({ activeRobot: robot })
        logger.log('robot_called', { robot })
      }
    },

    robotArrived(id) {
      const t = get().task
      if (!t || get().activeRobot !== id || t.stage !== 'robotArriving') return
      logger.log('robot_arrived', { robot: id })
      audio.sfx('arrive')
      if (!TASK.greetOnArrival) return presentNext()
      patchTask({ stage: 'greeting' })
      setGaze(id, { kind: 'participant' })
      scheduler.after(500, () => {
        speak(id, id === 'T' ? 'training-greeting' : `greeting-${id}`, 'headphones').then(() => {
          setGaze(id, { kind: 'neutral' })
          scheduler.after(500, presentNext)
        })
      })
    },

    packageArrived() {
      const t = get().task
      const item = current()
      if (!t || !item || t.stage !== 'arriving') return
      const presentedAt = logger.now()
      const limit = get().session!.params.packageTimeLimitMs
      const timerId = scheduler.after(limit, onTimeout)
      patchTask({ stage: 'ready', presentedAt, timerId, timerTotal: limit })
      logger.log('package_presented', {
        packageId: item.id,
        index: t.idx + 1,
        code: item.code,
        correctBin: item.correctBin,
        targetIndex: item.targetIndex,
        targetChar: item.code[item.targetIndex],
      })
    },

    dragStart() {
      const t = get().task
      if (!t || (t.stage !== 'ready' && t.stage !== 'resort') || get().paused) return
      set({ dragging: true })
      if (t.firstDragAt == null) {
        const now = logger.now()
        patchTask({ firstDragAt: now })
        logger.log('drag_start', { packageId: current()?.id, attempt: t.attempt, latencyMs: Math.round(now - (t.stage === 'resort' ? t.errorAt ?? now : t.presentedAt)) })
      }
    },

    setHoverBin(b) {
      if (get().hoverBin !== b) set({ hoverBin: b })
    },

    drop(bin) {
      const t = get().task
      const item = current()
      set({ dragging: false, hoverBin: null })
      if (!t || !item) return
      if (!bin) {
        logger.log('drag_cancel', { packageId: item.id })
        return
      }
      const now = logger.now()
      const correct = bin === item.correctBin
      scheduler.clear(t.timerId)
      logger.log('placement', {
        packageId: item.id,
        code: item.code,
        chosenBin: bin,
        correctBin: item.correctBin,
        correct,
        attempt: t.attempt,
        rtMs: Math.round(now - t.presentedAt),
        sinceErrorMs: t.errorAt != null ? Math.round(now - t.errorAt) : null,
      })
      scheduler.after(TIMING.dropMs - 20, () => audio.sfx('drop')) // lands with the package

      if (correct) {
        const stats = { ...t.stats }
        if (t.attempt === 1) stats.correctFirstTry++
        if (t.errorAt != null) {
          const recoveryMs = Math.round(now - t.errorAt)
          stats.recoveryMs = [...stats.recoveryMs, recoveryMs]
          logger.log('recovery', {
            packageId: item.id,
            recoveryMs,
            /** time from the package being back on the bench to the correct placement */
            resortMs: t.returnedAt != null ? Math.round(now - t.returnedAt) : null,
            attempts: t.attempt,
          })
        }
        patchTask({ stage: 'inBin', dropBin: bin, timerId: null, stats })
        scheduler.after(TIMING.dropMs + 20, () => {
          audio.sfx('correct')
          showFeedback({ kind: 'correct', bin }, 1100)
        })
        scheduler.after(TIMING.dropMs + 140, () => {
          const cur = get().task!
          patchTask({ placed: { ...cur.placed, [bin]: [...cur.placed[bin], item.code] }, dropBin: null })
          finishPackage()
        })
        return
      }

      // ---- incorrect placement ----
      const firstError = t.errorAt == null
      const stats = { ...t.stats }
      if (firstError) stats.errors++
      else stats.repeatErrors++
      patchTask({ stage: 'inBin', dropBin: bin, timerId: null, stats, errorAt: firstError ? now : t.errorAt, attempt: t.attempt + 1, firstDragAt: null })

      const respond = t.mode === 'batch' && (firstError || TASK.respondToRepeatErrors)
      if (respond) robotRespond(bin, item.correctBin)
      const delay = t.mode === 'training' ? 1200 : firstError ? TIMING.feedbackDelayMs : TIMING.repeatErrorFeedbackMs
      scheduler.after(delay, () => {
        audio.sfx('error')
        showFeedback({ kind: 'incorrect', bin: item.correctBin }, 4200)
        logger.log('feedback_shown', { packageId: item.id, kind: 'incorrect', correctBin: item.correctBin, delayMs: delay })
        patchTask({ stage: 'returning' })
      })
    },

    packageReturned() {
      const t = get().task
      if (!t || t.stage !== 'returning') return
      patchTask({ stage: 'resort', dropBin: null, returnedAt: logger.now() })
      logger.log('package_returned', { packageId: current()?.id })
    },

    packageLeft() {
      const t = get().task
      if (!t || t.stage !== 'leaving') return
      finishPackage()
    },

    afterBatchQuestions() {
      const i = get().batchIndex
      if (i < get().session!.params.batches - 1) get().showBatchIntro(i + 1)
      else {
        logger.context = { batch: null, robot: null, policy: null }
        set({ activeRobot: null, task: null })
        get().setPhase('post')
      }
    },

    pause() {
      if (get().paused) return
      scheduler.pause()
      set({ paused: true, pausedAt: performance.now() })
      logger.log('pause')
    },

    resume() {
      const s = get()
      if (!s.paused) return
      logger.log('resume', { durationMs: Math.round(performance.now() - s.pausedAt) })
      set({ paused: false })
      scheduler.resume()
    },

    stopSession() {
      scheduler.clearAll()
      logger.log('session_stopped', { phase: get().phase })
      logger.setStatus('stopped')
      set({ phase: 'stopped', paused: false, task: null, activeRobot: null, speaking: null })
    },

    finishStudy() {
      logger.log('session_complete')
      logger.setStatus('completed')
      set({ phase: 'debrief' })
    },

    setSceneReady() {
      set({ sceneReady: true })
    },
  }
})

function newTask(mode: TaskState['mode'], batchIndex: number, robot: ActorId, policy: Policy | null, rule: SortingRule, items: PackageItem[]): TaskState {
  return {
    mode,
    batchIndex,
    robot,
    policy,
    rule,
    items,
    idx: 0,
    stage: 'robotArriving',
    attempt: 1,
    presentedAt: 0,
    firstDragAt: null,
    errorAt: null,
    returnedAt: null,
    dropBin: null,
    placed: emptyPlaced(),
    stats: { correctFirstTry: 0, errors: 0, repeatErrors: 0, timeouts: 0, responses: 0, recoveryMs: [] },
    timerId: null,
    timerTotal: TIMING.packageTimeLimitMs,
  }
}

export const useT = () => useStudy((s) => s.t)
/** Re-render on language change. */
export const useLang = () => useStudy((s) => s.session?.lang ?? 'en')

// Dev-only handle for automated walkthroughs (not present in production builds).
if (import.meta.env.DEV) (window as unknown as { __study: typeof useStudy }).__study = useStudy
