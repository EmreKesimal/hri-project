/** /admin: preset links, sessions and exports. */
import { useCallback, useEffect, useState } from 'react'
import { request, useAuth, type Preset, type SessionRow } from '../lib/api'
import { DEFAULT_PARAMS, estimatedMinutes, variantOf, type Bystander, type Lang, type PresetConfig, type Supervision } from '../config/study'
import { ParamFields } from './Params'

const NEW_CONFIG: PresetConfig = {
  ...DEFAULT_PARAMS,
  lang: 'ask',
  supervision: 'remote',
  bystander: 'uncontrolled',
  captions: false,
  quality: 'high',
  speakerVolume: 1,
  allowSingleOutput: true,
  cbIndex: null,
}

type Draft = Pick<Preset, 'slug' | 'name' | 'note' | 'active' | 'config'> & { isNew: boolean }

const LANGS: Record<Lang | 'ask', string> = { ask: 'Participant chooses', en: 'English', tr: 'Türkçe' }
const SUPERVISION: Record<Supervision, string> = { remote: 'Remote', supervised: 'Beside participant' }
const BYSTANDER: Record<Bystander, string> = { absent: 'Absent', present: 'Present', uncontrolled: 'Not controlled' }

const linkOf = (slug: string) => `${location.origin}/s/${slug}`

function Options<T extends string>({ value, options, onChange }: { value: T; options: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <div className="choice">
      {(Object.keys(options) as T[]).map((k) => (
        <button type="button" key={k} aria-pressed={value === k} className={`choice-btn ${value === k ? 'on' : ''}`} onClick={() => onChange(k)}>
          {options[k]}
        </button>
      ))}
    </div>
  )
}

export function Admin() {
  const { loginRequired, logout } = useAuth()
  const [presets, setPresets] = useState<Preset[]>([])
  const [sessions, setSessions] = useState<SessionRow[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')

  const load = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([request<Preset[]>('GET', '/api/presets'), request<SessionRow[]>('GET', '/api/sessions')])
      setPresets(p)
      setSessions(s)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    load()
    const id = window.setInterval(load, 15000)
    return () => clearInterval(id)
  }, [load])

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      setError('')
      await load()
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }
  const save = async (d: Draft) => {
    const body = { slug: d.slug, name: d.name, note: d.note, active: d.active, config: d.config }
    if (await run(() => (d.isNew ? request('POST', '/api/presets', body) : request('PUT', `/api/presets/${d.slug}`, body)))) setDraft(null)
  }
  const toggle = (p: Preset) => run(() => request('PUT', `/api/presets/${p.slug}`, { name: p.name, note: p.note, config: p.config, active: !p.active }))
  const copy = async (slug: string) => {
    try {
      await navigator.clipboard.writeText(linkOf(slug))
      setCopied(slug)
      window.setTimeout(() => setCopied((c) => (c === slug ? '' : c)), 1600)
    } catch {
      window.prompt('Copy this link:', linkOf(slug))
    }
  }

  const completed = sessions.filter((s) => s.status === 'completed').length

  return (
    <div className="admin">
      <header className="admin-head">
        <div>
          <div className="kicker">Packing Station Study</div>
          <h1>Links and sessions</h1>
        </div>
        <div className="row wrap">
          <a className="btn small" href="/">Run a session here</a>
          {loginRequired && (
            <button className="btn small ghost" onClick={() => logout()}>
              Log out
            </button>
          )}
        </div>
      </header>
      {error && <p className="warn" role="alert">{error}</p>}

      <section>
        <div className="admin-row">
          <h2>Preset links</h2>
          <button className="btn small primary" onClick={() => setDraft({ isNew: true, slug: '', name: '', note: '', active: true, config: { ...NEW_CONFIG } })}>
            New preset
          </button>
        </div>
        <p className="muted">Anyone with a link can take part with its settings. One link can be used by many people; IDs (L01, L02, …) and robot order are assigned automatically.</p>
        <div className="preset-list">
          {presets.map((p) => (
            <article key={p.slug} className={`preset ${p.active ? '' : 'off'}`}>
              <div className="admin-row">
                <h3>{p.name}</h3>
                <span className={`tag ${variantOf(p.config)}`}>{variantOf(p.config)}</span>
              </div>
              <code className="mono">{linkOf(p.slug)}</code>
              {p.note && <p className="muted">{p.note}</p>}
              <ul className="facts">
                <li>{SUPERVISION[p.config.supervision]}</li>
                <li>Bystander: {BYSTANDER[p.config.bystander].toLowerCase()}</li>
                <li>{LANGS[p.config.lang]}</li>
                <li>
                  {p.config.batches} × {p.config.packagesPerBatch} packages, {p.config.packageTimeLimitMs / 1000} s
                </li>
                <li>about {estimatedMinutes(p.config)} min</li>
                <li>
                  <b>{p.completed}</b> completed of {p.started} started
                </li>
              </ul>
              <div className="row wrap">
                <button className="btn small primary" onClick={() => copy(p.slug)} disabled={!p.active}>
                  {copied === p.slug ? 'Copied' : 'Copy link'}
                </button>
                <a className="btn small" href={`/s/${p.slug}`} target="_blank" rel="noreferrer">Open</a>
                <button className="btn small" onClick={() => setDraft({ ...p, isNew: false })}>Edit</button>
                <button className="btn small" onClick={() => setDraft({ ...p, isNew: true, slug: '', name: `${p.name} (copy)` })}>Duplicate</button>
                <button className="btn small ghost" onClick={() => toggle(p)}>{p.active ? 'Switch off' : 'Switch on'}</button>
                {p.started === 0 && (
                  <button className="btn small ghost" onClick={() => confirm(`Delete the preset "${p.name}"?`) && run(() => request('DELETE', `/api/presets/${p.slug}`))}>
                    Delete
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section>
        <div className="admin-row">
          <h2>Sessions</h2>
          <div className="row wrap">
            {['sessions.csv', 'events.csv', 'responses.csv', 'all.json'].map((f) => (
              <a key={f} className="btn small" href={`/api/export/${f}`}>{f}</a>
            ))}
          </div>
        </div>
        <p className="muted">
          {completed} completed, {sessions.length} in total.
        </p>
        <div className="table-scroll">
          <table className="cb-table sessions">
            <thead>
              <tr>
                <th>ID</th><th>Started</th><th>Status</th><th>Preset</th><th>Setting</th><th>Bystander</th><th>Task</th><th>Two outputs</th><th>Language</th><th>Order</th><th>Events</th><th>Answers</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.session_id}>
                  <td>{s.participant_id}</td>
                  <td>{new Date(s.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</td>
                  <td><span className={`tag ${s.status}`}>{s.status}</span></td>
                  <td>{s.preset ?? '–'}</td>
                  <td>{s.supervision ?? '–'}</td>
                  <td>{s.bystander}</td>
                  <td>{s.variant ?? '–'}</td>
                  <td>{s.separate_outputs == null ? '–' : s.separate_outputs ? 'yes' : 'no'}</td>
                  <td>{s.language}</td>
                  <td>{s.cb_index}</td>
                  <td>{s.n_events}</td>
                  <td>{s.n_responses}</td>
                </tr>
              ))}
              {!sessions.length && (
                <tr><td colSpan={12}>No sessions yet. Copy a link above to start.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {draft && <PresetEditor draft={draft} error={error} onChange={setDraft} onCancel={() => setDraft(null)} onSave={() => save(draft)} />}
    </div>
  )
}

function PresetEditor({ draft, error, onChange, onCancel, onSave }: { draft: Draft; error: string; onChange: (d: Draft) => void; onCancel: () => void; onSave: () => void }) {
  const c = draft.config
  const set = (p: Partial<PresetConfig>) => onChange({ ...draft, config: { ...c, ...p } })
  return (
    <div className="overlay dim fixed">
      <form
        className="card wide"
        onSubmit={(e) => {
          e.preventDefault()
          onSave()
        }}
      >
        <h1>{draft.isNew ? 'New preset' : `Edit ${draft.name}`}</h1>
        <div className="grid2">
          <section>
            <label className="field">
              <span>Name</span>
              <input value={draft.name} maxLength={80} required onChange={(e) => onChange({ ...draft, name: e.target.value })} autoFocus />
            </label>
            <label className="field">
              <span>Link name</span>
              <input
                value={draft.slug}
                maxLength={40}
                disabled={!draft.isNew}
                placeholder="made from the name"
                onChange={(e) => onChange({ ...draft, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })}
              />
              <small>{draft.isNew ? `${location.origin}/s/…, participants see it in the address bar.` : 'Cannot change, the link is already in use.'}</small>
            </label>
            <label className="field">
              <span>Note (only for us)</span>
              <input value={draft.note} maxLength={300} onChange={(e) => onChange({ ...draft, note: e.target.value })} />
            </label>
            <div className="field">
              <span>Where the session takes place</span>
              <Options value={c.supervision} options={SUPERVISION} onChange={(supervision) => set({ supervision, bystander: supervision === 'remote' ? 'uncontrolled' : c.bystander === 'uncontrolled' ? 'absent' : c.bystander })} />
            </div>
            <div className="field">
              <span>Bystander</span>
              <Options value={c.bystander} options={BYSTANDER} onChange={(bystander) => set({ bystander })} />
              <small>“Not controlled” asks the participant at the end whether someone was nearby.</small>
            </div>
            <div className="field">
              <span>Language</span>
              <Options value={c.lang} options={LANGS} onChange={(lang) => set({ lang })} />
            </div>
          </section>
          <section>
            <ParamFields value={c} onChange={(p) => set(p)} />
            <label className="field">
              <span>Robot and rule order</span>
              <select value={c.cbIndex ?? ''} onChange={(e) => set({ cbIndex: e.target.value === '' ? null : Number(e.target.value) })}>
                <option value="">Balanced automatically</option>
                {Array.from({ length: 36 }, (_, i) => (
                  <option key={i} value={i}>Always order {i}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Speaker volume {Math.round(c.speakerVolume * 100)}%</span>
              <input type="range" min={0} max={1} step={0.05} value={c.speakerVolume} onChange={(e) => set({ speakerVolume: Number(e.target.value) })} />
            </label>
            <div className="field">
              <span>Graphics</span>
              <Options value={c.quality} options={{ high: 'High', low: 'Low (older laptops)' }} onChange={(quality) => set({ quality })} />
            </div>
            <label className="check">
              <input type="checkbox" checked={c.captions} onChange={(e) => set({ captions: e.target.checked })} />
              <span>Captions for robot speech</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={c.allowSingleOutput} onChange={(e) => set({ allowSingleOutput: e.target.checked })} />
              <span>Allow starting without separate headphones and speakers (A and B then sound alike; marked in the data)</span>
            </label>
          </section>
        </div>
        {error && <p className="warn" role="alert">{error}</p>}
        <div className="actions">
          {!draft.isNew && <small>Changes apply to new sessions. Each session keeps the settings it started with.</small>}
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn primary">Save preset</button>
        </div>
      </form>
    </div>
  )
}
