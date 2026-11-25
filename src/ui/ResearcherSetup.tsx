import { useEffect, useMemo, useState } from 'react'
import { useStudy } from '../state/store'
import { counterbalance, participantNumber } from '../lib/counterbalance'
import { audio, listOutputs } from '../lib/audio'
import { ROBOT_POLICY, type Bystander, type Lang } from '../config/study'

interface SessionRow {
  session_id: string
  participant_id: string
  bystander: string
  status: string
  created_at: string
  n_events: number
}

export function ResearcherSetup() {
  const startSession = useStudy((s) => s.startSession)
  const [pid, setPid] = useState('P01')
  const [cbOverride, setCbOverride] = useState<string>('')
  const [bystander, setBystander] = useState<Bystander | null>(null)
  const [assignMethod, setAssignMethod] = useState<'manual' | 'random'>('manual')
  const [lang, setLang] = useState<Lang>('en')
  const [captions, setCaptions] = useState(false)
  const [quality, setQuality] = useState<'high' | 'low'>('high')
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([])
  const [hp, setHp] = useState('default')
  const [sp, setSp] = useState('default')
  const [spVol, setSpVol] = useState(1)
  const [sessions, setSessions] = useState<SessionRow[]>([])
  const [server, setServer] = useState<'checking' | 'ok' | 'down'>('checking')
  const [busy, setBusy] = useState(false)
  const [testMsg, setTestMsg] = useState('')

  const num = participantNumber(pid)
  const cbIndex = cbOverride !== '' ? Number(cbOverride) : Math.max(0, (num ?? 1) - 1)
  const cb = useMemo(() => counterbalance(cbIndex), [cbIndex])

  const refresh = async () => {
    try {
      const r = await fetch('/api/sessions')
      if (!r.ok) throw new Error()
      const rows: SessionRow[] = await r.json()
      setSessions(rows)
      setServer('ok')
      // suggest the next participant ID
      const max = rows.reduce((m, s) => Math.max(m, participantNumber(s.participant_id) ?? 0), 0)
      setPid((cur) => (cur === 'P01' && max > 0 ? `P${String(max + 1).padStart(2, '0')}` : cur))
    } catch {
      setServer('down')
    }
  }

  useEffect(() => {
    refresh()
    listOutputs(false).then(setOutputs).catch(() => {})
  }, [])

  const counts = useMemo(() => {
    const done = sessions.filter((s) => s.status !== 'stopped')
    return { present: done.filter((s) => s.bystander === 'present').length, absent: done.filter((s) => s.bystander === 'absent').length }
  }, [sessions])

  const test = async (which: 'headphones' | 'speakers') => {
    await audio.configure({ lang, headphonesId: hp, speakersId: sp, speakerVolume: spVol })
    setTestMsg(audio.lastError ? `Audio error: ${audio.lastError}` : '')
    if (which === 'headphones') audio.play('headphone-check', 'headphones')
    else {
      // play the speaker copy only: route the public line but mute the headphone element for the test
      const r = await fetch(`/audio/${lang}/speaker-check.wav`)
      const blob = await r.blob()
      const el = new Audio(URL.createObjectURL(blob)) as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }
      el.volume = spVol
      if (el.setSinkId && sp !== 'default') await el.setSinkId(sp)
      el.play()
    }
  }

  const start = async () => {
    if (!bystander || !pid.trim()) return
    setBusy(true)
    const sessionId = `${pid.trim()}-${Date.now().toString(36)}`
    await startSession({
      sessionId,
      participantId: pid.trim(),
      bystander,
      lang,
      cbIndex,
      cb,
      captions,
      quality,
      headphonesId: hp,
      speakersId: sp,
      speakerVolume: spVol,
    })
    // record how the bystander condition was assigned
    const { logger } = await import('../lib/logger')
    logger.log('condition_assignment', { bystander, method: assignMethod, groupCountsBefore: counts })
    setBusy(false)
  }

  const sameDevice = hp === sp
  return (
    <div className="overlay setup">
      <div className="card wide">
        <div className="kicker">Researcher setup · not shown to participants</div>
        <h1>New session</h1>

        <div className="grid2">
          <section>
            <h3>Participant</h3>
            <label className="field">
              <span>Pseudonymous ID</span>
              <input value={pid} onChange={(e) => setPid(e.target.value.toUpperCase())} placeholder="P01" />
            </label>
            <label className="field">
              <span>Counterbalance index</span>
              <input type="number" min={0} value={cbOverride !== '' ? cbOverride : cbIndex} onChange={(e) => setCbOverride(e.target.value)} />
              <small>Defaults to participant number − 1.</small>
            </label>
            <div className="field">
              <span>Bystander condition (between subjects)</span>
              <div className="choice">
                {(['absent', 'present'] as Bystander[]).map((b) => (
                  <button key={b} className={`choice-btn ${bystander === b ? 'on' : ''}`} onClick={() => (setBystander(b), setAssignMethod('manual'))}>
                    {b === 'present' ? 'Bystander present' : 'Bystander absent'}
                  </button>
                ))}
                <button
                  className="choice-btn ghost"
                  onClick={() => {
                    setBystander(Math.random() < 0.5 ? 'present' : 'absent')
                    setAssignMethod('random')
                  }}
                >
                  Assign randomly
                </button>
              </div>
              <small>
                So far: {counts.present} present · {counts.absent} absent (target 10 / 10).
              </small>
            </div>
            <div className="field">
              <span>Language</span>
              <div className="choice">
                <button className={`choice-btn ${lang === 'en' ? 'on' : ''}`} onClick={() => setLang('en')}>English</button>
                <button className={`choice-btn ${lang === 'tr' ? 'on' : ''}`} onClick={() => setLang('tr')}>Türkçe</button>
              </div>
            </div>

            <h3>Order for this participant</h3>
            <table className="cb-table">
              <thead>
                <tr>
                  <th>Batch</th>
                  {cb.robotOrder.map((_, i) => (
                    <th key={i}>{i + 1}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Robot</td>
                  {cb.robotOrder.map((r, i) => (
                    <td key={i} title={ROBOT_POLICY[r]}>
                      {r}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td>Rule</td>
                  {cb.ruleOrder.map((r, i) => (
                    <td key={i}>{r.id}</td>
                  ))}
                </tr>
              </tbody>
            </table>
            <small>Dock positions (left → right): {cb.dockOrder.join(' · ')}</small>
          </section>

          <section>
            <h3>Audio routing</h3>
            {!audio.sinkSupported && <p className="warn">This browser cannot select audio outputs (setSinkId). Use Chrome or Edge for the study.</p>}
            <label className="field">
              <span>Participant headphones</span>
              <select value={hp} onChange={(e) => setHp(e.target.value)}>
                <option value="default">System default</option>
                {outputs.filter((o) => o.deviceId !== 'default').map((o) => (
                  <option key={o.deviceId} value={o.deviceId}>
                    {o.label || `Output ${o.deviceId.slice(0, 6)}`}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Room speakers (public announcements)</span>
              <select value={sp} onChange={(e) => setSp(e.target.value)}>
                <option value="default">System default</option>
                {outputs.filter((o) => o.deviceId !== 'default').map((o) => (
                  <option key={o.deviceId} value={o.deviceId}>
                    {o.label || `Output ${o.deviceId.slice(0, 6)}`}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn small ghost" onClick={async () => setOutputs(await listOutputs(true))}>
              Show device names
            </button>
            <small> (asks for a one-off media permission; nothing is recorded)</small>
            {sameDevice && <p className="warn">Headphones and speakers use the same output - public and private corrections will sound identical. Fine for a demo, not for data collection.</p>}
            <label className="field">
              <span>Speaker volume {Math.round(spVol * 100)}%</span>
              <input type="range" min={0} max={1} step={0.05} value={spVol} onChange={(e) => setSpVol(Number(e.target.value))} />
            </label>
            <div className="row">
              <button className="btn small" onClick={() => test('headphones')}>Test headphones</button>
              <button className="btn small" onClick={() => test('speakers')}>Test speakers</button>
            </div>
            {testMsg && <p className="warn">{testMsg}</p>}

            <h3>Display</h3>
            <label className="check">
              <input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} />
              <span>Captions for robot speech (identical for A and B; off by default)</span>
            </label>
            <div className="field">
              <span>Graphics quality</span>
              <div className="choice">
                <button className={`choice-btn ${quality === 'high' ? 'on' : ''}`} onClick={() => setQuality('high')}>High</button>
                <button className={`choice-btn ${quality === 'low' ? 'on' : ''}`} onClick={() => setQuality('low')}>Low (older laptops)</button>
              </div>
            </div>

            <h3>Data</h3>
            <p className={server === 'ok' ? 'ok' : 'warn'}>
              {server === 'ok' ? `Server connected · ${sessions.length} session(s) stored` : server === 'down' ? 'Server not reachable - events are kept in the browser as a backup. Start it with `npm run dev`.' : 'Checking server…'}
            </p>
            <div className="row wrap">
              <a className="btn small ghost" href="/api/export/events.csv">events.csv</a>
              <a className="btn small ghost" href="/api/export/responses.csv">responses.csv</a>
              <a className="btn small ghost" href="/api/export/sessions.csv">sessions.csv</a>
              <a className="btn small ghost" href="/api/export/all.json">all.json</a>
            </div>
          </section>
        </div>

        <div className="actions">
          <button className="btn primary" disabled={!bystander || !pid.trim() || busy} onClick={start}>
            Start session for {pid || '…'}
          </button>
        </div>
      </div>
    </div>
  )
}
