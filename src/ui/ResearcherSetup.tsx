import { useEffect, useMemo, useState } from 'react'
import { useStudy } from '../state/store'
import { counterbalance, participantNumber } from '../lib/counterbalance'
import { audio, isBluetooth, listOutputs, suggestOutputs } from '../lib/audio'
import { DEFAULT_PARAMS, ROBOT_POLICY, type Bystander, type Lang, type StudyParams } from '../config/study'
import { request, useAuth, type Preset, type SessionRow } from '../lib/api'
import { ParamFields } from './Params'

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
  const [systemDefault, setSystemDefault] = useState<string | null>(null)
  const [hp, setHp] = useState('default')
  const [sp, setSp] = useState('default')
  const [demoAudio, setDemoAudio] = useState(false)
  const [spVol, setSpVol] = useState(1)
  const [sessions, setSessions] = useState<SessionRow[]>([])
  const [server, setServer] = useState<'checking' | 'ok' | 'down'>('checking')
  const [busy, setBusy] = useState(false)
  const [params, setParams] = useState<StudyParams>({ ...DEFAULT_PARAMS })
  const [presets, setPresets] = useState<Preset[]>([])
  const [preset, setPreset] = useState<string | null>(null)
  const loginRequired = useAuth((a) => a.loginRequired)
  const [testMsg, setTestMsg] = useState('')

  const num = participantNumber(pid)
  const cbIndex = cbOverride !== '' ? Number(cbOverride) : Math.max(0, (num ?? 1) - 1)
  const cb = useMemo(() => counterbalance(cbIndex), [cbIndex])

  const refresh = async () => {
    try {
      const rows = await request<SessionRow[]>('GET', '/api/sessions')
      setPresets(await request<Preset[]>('GET', '/api/presets'))
      setSessions(rows)
      setServer('ok')
      // suggest the next participant ID (link sessions use L01, L02, ...)
      const max = rows.reduce((m, s) => (/^P\d+$/.test(s.participant_id) ? Math.max(m, participantNumber(s.participant_id) ?? 0) : m), 0)
      setPid((cur) => (cur === 'P01' && max > 0 ? `P${String(max + 1).padStart(2, '0')}` : cur))
    } catch {
      setServer('down')
    }
  }

  /** Lists the outputs and fills in any role that is not set to a connected device. */
  const detect = async (ask: boolean) => {
    try {
      const { devices, systemDefault } = await listOutputs(ask)
      const guess = suggestOutputs(devices)
      const known = (id: string) => devices.some((d) => d.deviceId === id)
      setOutputs(devices)
      setSystemDefault(systemDefault)
      setHp((cur) => (known(cur) ? cur : (guess.headphones ?? 'default')))
      setSp((cur) => (known(cur) ? cur : (guess.speakers ?? 'default')))
      if (ask && !devices.length) setTestMsg('No audio outputs were listed. Allow the microphone permission for this page and try again.')
      else setTestMsg('')
    } catch {
      /* stays on the system default */
    }
  }

  useEffect(() => {
    refresh()
    detect(false)
    // plugging headphones in or out changes the list
    const onChange = () => detect(false)
    navigator.mediaDevices?.addEventListener('devicechange', onChange)
    return () => navigator.mediaDevices?.removeEventListener('devicechange', onChange)
  }, [])

  const counts = useMemo(() => {
    const done = sessions.filter((s) => s.status !== 'stopped')
    return { present: done.filter((s) => s.bystander === 'present').length, absent: done.filter((s) => s.bystander === 'absent').length }
  }, [sessions])

  const test = async (which: 'headphones' | 'speakers' | 'both') => {
    await audio.configure({ lang, headphonesId: hp, speakersId: sp, speakerVolume: spVol })
    if (which === 'headphones') await audio.play('headphone-check', 'headphones')
    else if (which === 'speakers') await audio.testSpeakers()
    // exactly what Robot A does after an error
    else await audio.play('correct-blue', 'public')
    setTestMsg(audio.lastError ? `Audio error: ${audio.lastError}` : '')
  }

  const label = (id: string) => outputs.find((o) => o.deviceId === id)?.label ?? 'System default'
  const real = (id: string) => (id === 'default' ? systemDefault : id)
  // two outputs are only known to differ if both resolve to a named device
  const separate = !!real(hp) && !!real(sp) && real(hp) !== real(sp)
  const audioReady = separate || demoAudio

  /** Fills in the settings of a preset; everything stays editable. */
  const applyPreset = (slug: string) => {
    const p = presets.find((x) => x.slug === slug)
    setPreset(p?.slug ?? null)
    if (!p) return
    const c = p.config
    if (c.lang !== 'ask') setLang(c.lang)
    if (c.bystander !== 'uncontrolled') {
      setBystander(c.bystander)
      setAssignMethod('manual')
    }
    setCaptions(c.captions)
    setQuality(c.quality)
    setSpVol(c.speakerVolume)
    setCbOverride(c.cbIndex == null ? '' : String(c.cbIndex))
    setParams({ packageTimeLimitMs: c.packageTimeLimitMs, packagesPerBatch: c.packagesPerBatch, batches: c.batches, trainingPackages: c.trainingPackages })
  }

  const start = async () => {
    if (!bystander || !pid.trim() || !audioReady) return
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
      headphonesLabel: label(hp),
      speakersLabel: label(sp),
      separateOutputs: separate,
      speakerVolume: spVol,
      params,
      supervision: 'supervised',
      preset,
      viaLink: false,
    })
    // record how the bystander condition was assigned
    const { logger } = await import('../lib/logger')
    logger.log('condition_assignment', { bystander, method: assignMethod, groupCountsBefore: counts })
    setBusy(false)
  }

  return (
    <div className="overlay setup">
      <div className="card wide">
        <div className="kicker">Researcher setup · not shown to participants</div>
        <div className="admin-row">
          <h1>New session</h1>
          <a className="btn small" href="/admin">Links and sessions</a>
        </div>

        <div className="grid2">
          <section>
            <h3>Participant</h3>
            <label className="field">
              <span>Preset</span>
              <select value={preset ?? ''} onChange={(e) => applyPreset(e.target.value)}>
                <option value="">None (set everything below)</option>
                {presets.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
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

            <h3>Task</h3>
            <ParamFields value={params} onChange={setParams} />

            <h3>Order for this participant</h3>
            <table className="cb-table">
              <thead>
                <tr>
                  <th>Batch</th>
                  {cb.robotOrder.slice(0, params.batches).map((_, i) => (
                    <th key={i}>{i + 1}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Robot</td>
                  {cb.robotOrder.slice(0, params.batches).map((r, i) => (
                    <td key={i} title={ROBOT_POLICY[r]}>
                      {r}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td>Rule</td>
                  {cb.ruleOrder.slice(0, params.batches).map((r, i) => (
                    <td key={i}>{r.id}</td>
                  ))}
                </tr>
              </tbody>
            </table>
            <small>Robots stand A · B · C from left to right for every participant.</small>
          </section>

          <section>
            <h3>Audio routing</h3>
            {!audio.sinkSupported && <p className="warn">This browser cannot select audio outputs (setSinkId). Use Chrome or Edge for the study.</p>}
            <label className="field">
              <span>Participant headphones</span>
              <select value={hp} onChange={(e) => setHp(e.target.value)}>
                <option value="default">System default</option>
                {outputs.map((o) => (
                  <option key={o.deviceId} value={o.deviceId}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Room speakers (public announcements)</span>
              <select value={sp} onChange={(e) => setSp(e.target.value)}>
                <option value="default">System default</option>
                {outputs.map((o) => (
                  <option key={o.deviceId} value={o.deviceId}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn small ghost" onClick={() => detect(true)}>
              Detect audio devices
            </button>
            <small> (asks for a one-off microphone permission, which the browser needs to switch outputs; nothing is recorded)</small>
            {separate ? (
              <p className="ok">Two different outputs: Robot A will play on both at the same time, Robot B on the headphones only.</p>
            ) : (
              <>
                <p className="warn">
                  {outputs.length
                    ? 'Headphones and speakers use the same output, so only one of them will play. Choose two different devices.'
                    : 'The outputs are not known yet. Connect the headphones, then press "Detect audio devices".'}
                </p>
                <label className="check">
                  <input type="checkbox" checked={demoAudio} onChange={(e) => setDemoAudio(e.target.checked)} />
                  <span>Demo session with one output (not for data collection)</span>
                </label>
              </>
            )}
            <label className="field">
              <span>Speaker volume {Math.round(spVol * 100)}%</span>
              <input type="range" min={0} max={1} step={0.05} value={spVol} onChange={(e) => setSpVol(Number(e.target.value))} />
            </label>
            <div className="row wrap">
              <button className="btn small" onClick={() => test('headphones')}>Test headphones</button>
              <button className="btn small" onClick={() => test('speakers')}>Test speakers</button>
              <button className="btn small" onClick={() => test('both')}>Test both (Robot A)</button>
            </div>
            {testMsg && <p className="warn">{testMsg}</p>}
            <small>
              The page cannot see the system volume. If one output stays silent: macOS keeps a separate volume for each output, so open Control Center →
              Sound, select that device, turn it up and unmute it, then switch back. Set both levels once and keep them the same for every participant.
            </small>
            {isBluetooth(label(hp)) && (
              <p className="warn">Bluetooth headphones play about 150-250 ms late, so Robot A is heard from the speakers first. Use wired headphones for data collection.</p>
            )}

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
              {server === 'ok' ? `Server connected · ${sessions.length} session(s) stored` : server === 'down' ? 'Server not reachable - events are kept in the browser as a backup.' + (loginRequired ? '' : ' Start it with `npm run dev`.') : 'Checking server…'}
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
          <button className="btn primary" disabled={!bystander || !pid.trim() || !audioReady || busy} onClick={start}>
            Start session for {pid || '…'}
          </button>
        </div>
      </div>
    </div>
  )
}
