import { useEffect, useRef, useState } from 'react'
import { useLang, useStudy, useT } from '../state/store'
import { scheduler } from '../lib/scheduler'
import { binLabel, ordinal } from '../config/i18n'
import { CodeWithTarget, RuleCard, RuleMapping } from './RuleCard'

function TimeBar() {
  const task = useStudy((s) => s.task)
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const st = useStudy.getState().task
      const el = bar.current
      if (el && st) {
        const rem = scheduler.remaining(st.timerId)
        const frac = st.stage === 'ready' && rem != null ? rem / st.timerTotal : st.stage === 'arriving' || st.stage === 'idle' ? 1 : 0
        el.style.transform = `scaleX(${frac})`
        el.dataset.level = frac < 0.25 ? 'low' : frac < 0.5 ? 'mid' : 'ok'
        el.parentElement!.dataset.active = String(st.stage === 'ready')
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  if (!task) return null
  return (
    <div className="timebar">
      <div ref={bar} className="timebar-fill" />
    </div>
  )
}

function Scanner() {
  const t = useT()
  const task = useStudy((s) => s.task)
  const item = task?.items[task.idx]
  const visible = task && item && ['ready', 'resort', 'inBin', 'returning'].includes(task.stage)
  return (
    <div className="scanner panel">
      <div className="panel-label">
        <span className="dot" data-on={!!visible} /> {t('scanner')}
      </div>
      <div className="scanner-code mono">{visible ? item!.code : '— — — — — — — — —'}</div>
      <TimeBar />
    </div>
  )
}

function Progress() {
  const t = useT()
  const task = useStudy((s) => s.task)
  if (!task) return null
  return (
    <div className="progress">
      <span className="progress-label">{t('packages')}</span>
      <div className="progress-dots">
        {task.items.map((it, i) => (
          <span key={it.id} className={`pdot ${i < task.idx || (i === task.idx && task.stage === 'complete') ? 'done' : i === task.idx ? 'cur' : ''}`} />
        ))}
      </div>
    </div>
  )
}

function FeedbackToast() {
  const t = useT()
  const lang = useLang()
  const fb = useStudy((s) => s.feedback)
  if (!fb) return null
  const text =
    fb.kind === 'correct' ? t('fbCorrect') : fb.kind === 'incorrect' ? t('fbIncorrect', { bin: binLabel(lang, fb.bin!) }) : t('fbTimeout')
  return (
    <div key={fb.id} className={`toast toast-${fb.kind}`}>
      <span className="toast-icon">{fb.kind === 'correct' ? '✓' : fb.kind === 'incorrect' ? '✕' : '⏱'}</span>
      {text}
    </div>
  )
}

export function Captions() {
  const caption = useStudy((s) => s.caption)
  if (!caption) return null
  return <div className="caption">{caption}</div>
}

export function Hud() {
  const t = useT()
  const lang = useLang()
  const phase = useStudy((s) => s.phase)
  const task = useStudy((s) => s.task)
  const requestHelp = useStudy((s) => s.requestHelp)
  const paused = useStudy((s) => s.paused)
  const activeRobot = useStudy((s) => s.activeRobot)
  if (!task || (phase !== 'batch' && phase !== 'training')) return null
  const waiting = task.stage === 'robotArriving' || task.stage === 'greeting'
  const robotLabel = task.robot === 'T' ? t('practiceTitle') : `${t('assistant')} ${task.robot}`
  return (
    <div className="hud">
      <div className="panel batch-panel">
        <div className="panel-label">{phase === 'training' ? t('practiceTitle') : `${t('batch')} ${task.batchIndex + 1} ${t('of')} 6`}</div>
        <div className="batch-robot">{robotLabel}</div>
        <Progress />
      </div>
      <div className="panel rule-panel">
        <div className="panel-label">{t('ruleLook', { pos: ordinal(lang, task.rule.position) })}</div>
        <RuleMapping rule={task.rule} compact />
        <button className="btn ghost help-btn" disabled={paused} onClick={requestHelp}>
          {t('showRule')}
        </button>
      </div>
      <Scanner />
      {waiting && activeRobot !== task.robot && <div className="waiting">{t('waitingAssistant')}</div>}
      <FeedbackToast />
      <Captions />
    </div>
  )
}

export function HelpOverlay() {
  const t = useT()
  const reason = useStudy((s) => s.pauseReason)
  const task = useStudy((s) => s.task)
  const close = useStudy((s) => s.closeHelp)
  const session = useStudy((s) => s.session)
  if (reason !== 'help' || !task) return null
  const item = task.items[task.idx]
  return (
    <div className="overlay dim">
      <div className="card">
        <RuleCard rule={task.rule} seedKey={`${session?.participantId}-${task.batchIndex}`} />
        {item && ['ready', 'resort'].includes(task.stage) && (
          <div className="help-current">
            <div className="example-label">{t('scanner')}</div>
            <CodeWithTarget code={item.code} index={-1} />
          </div>
        )}
        <div className="actions">
          <button className="btn primary" onClick={close} autoFocus>
            {t('close')}
          </button>
        </div>
      </div>
    </div>
  )
}

export function PauseControl() {
  const t = useT()
  const phase = useStudy((s) => s.phase)
  const reason = useStudy((s) => s.pauseReason)
  const pause = useStudy((s) => s.pause)
  const resume = useStudy((s) => s.resume)
  const stop = useStudy((s) => s.stopSession)
  const [confirm, setConfirm] = useState(false)
  if (phase === 'setup' || phase === 'debrief' || phase === 'stopped') return null
  return (
    <>
      <button className="pause-btn" aria-label={t('paused')} onClick={pause} disabled={!!reason}>
        <svg viewBox="0 0 24 24" width="18" height="18">
          <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" />
          <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" />
        </svg>
      </button>
      {reason === 'pause' && (
        <div className="overlay dim">
          <div className="card">
            <h1>{t('paused')}</h1>
            <p>{t('pausedBody')}</p>
            {confirm ? (
              <div className="actions">
                <p className="warn">{t('endConfirm')}</p>
                <button className="btn" onClick={() => setConfirm(false)}>
                  {t('resume')}
                </button>
                <button className="btn danger" onClick={stop}>
                  {t('endSession')}
                </button>
              </div>
            ) : (
              <div className="actions">
                <button className="btn ghost" onClick={() => setConfirm(true)}>
                  {t('endSession')}
                </button>
                <button className="btn primary" onClick={resume} autoFocus>
                  {t('resume')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
