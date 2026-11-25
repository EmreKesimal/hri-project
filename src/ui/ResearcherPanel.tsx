/**
 * Hidden researcher panel: Ctrl+Shift+R. Shows logging status and the current
 * condition, and offers data export / local backup download. Never visible to
 * participants unless opened deliberately.
 */
import { useEffect, useState } from 'react'
import { useStudy } from '../state/store'
import { logger } from '../lib/logger'
import { audio } from '../lib/audio'
import { scheduler } from '../lib/scheduler'

export function ResearcherPanel() {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState({ online: true, pending: 0, total: 0 })
  const s = useStudy()
  useEffect(() => logger.subscribe(setStatus) as unknown as () => void, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.code === 'KeyR') {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!open) {
    // a 6px dot in the corner lets the researcher see at a glance that logging works
    return s.session ? <div className={`log-dot ${status.online ? 'ok' : 'bad'}`} title="Ctrl+Shift+R" /> : null
  }

  /** Pilot-testing shortcut; every jump is written to the event log. */
  const jump = (to: number | 'post') => {
    scheduler.clearAll()
    useStudy.setState({ paused: false, pauseReason: null, speaking: null, feedback: null })
    logger.log('researcher_jump', { to })
    if (to === 'post') {
      useStudy.setState({ task: null, activeRobot: null })
      s.setPhase('post')
    } else s.showBatchIntro(to)
  }

  const download = () => {
    const data = logger.exportLocal()
    if (!data) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    a.download = `backup-${logger.sessionId}.json`
    a.click()
  }

  return (
    <div className="researcher-panel">
      <div className="rp-head">
        <b>Researcher</b>
        <button className="btn small ghost" onClick={() => setOpen(false)}>×</button>
      </div>
      <dl>
        <dt>Session</dt>
        <dd>{s.session?.sessionId ?? '—'}</dd>
        <dt>Bystander</dt>
        <dd>{s.session?.bystander ?? '—'}</dd>
        <dt>Phase</dt>
        <dd>{s.phase}{s.task ? ` · ${s.task.stage} · pkg ${s.task.idx + 1}/${s.task.items.length}` : ''}</dd>
        <dt>Active robot</dt>
        <dd>{s.activeRobot ?? '—'}{s.task?.policy ? ` (${s.task.policy})` : ''}</dd>
        <dt>Batch stats</dt>
        <dd>{s.task ? `err ${s.task.stats.errors} · resp ${s.task.stats.responses} · t/o ${s.task.stats.timeouts} · help ${s.task.stats.helpRequests}` : '—'}</dd>
        <dt>Log</dt>
        <dd className={status.online ? 'ok' : 'warn'}>{status.online ? 'server OK' : 'server offline (local backup)'} · {status.total} events · {status.pending} pending</dd>
        <dt>Audio</dt>
        <dd>{audio.lastError ?? 'OK'}</dd>
      </dl>
      {s.session && (
        <div className="row wrap" style={{ marginBottom: 10 }}>
          <span style={{ color: '#8a98a5' }}>Pilot jump:</span>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <button key={i} className="btn small" onClick={() => jump(i)}>
              B{i + 1}
            </button>
          ))}
          <button className="btn small" onClick={() => jump('post')}>Post</button>
        </div>
      )}
      <div className="row wrap">
        <button className="btn small" onClick={download}>Download local backup</button>
        {s.session && <a className="btn small ghost" href={`/api/export/events.csv?session=${s.session.sessionId}`}>events.csv</a>}
        {s.session && <a className="btn small ghost" href={`/api/export/responses.csv?session=${s.session.sessionId}`}>responses.csv</a>}
      </div>
    </div>
  )
}
