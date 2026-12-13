/** /s/<preset>: start page for participants. Settings come from the preset; only the audio devices are chosen here. */
import { useEffect, useState } from 'react'
import { ApiError, getLink, startLink } from '../lib/api'
import { audio, isBluetooth, listOutputs, suggestOutputs } from '../lib/audio'
import { counterbalance } from '../lib/counterbalance'
import { translate } from '../config/i18n'
import { estimatedMinutes, type Lang, type PresetConfig } from '../config/study'
import { useStudy } from '../state/store'
import { Card } from './controls'

type Heard = 'headphones' | 'speakers' | 'nowhere'

const isPhone = () => window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches
const hasWebgl = () => {
  try {
    return !!document.createElement('canvas').getContext('webgl2')
  } catch {
    return false
  }
}

export function LinkStart({ slug }: { slug: string }) {
  const [config, setConfig] = useState<PresetConfig | null>(null)
  const [problem, setProblem] = useState<'linkInactive' | 'linkError' | null>(null)
  const [lang, setLang] = useState<Lang>(navigator.language.startsWith('tr') ? 'tr' : 'en')
  const [step, setStep] = useState<'welcome' | 'sound'>('welcome')

  useEffect(() => {
    getLink(slug)
      .then((l) => {
        setConfig(l.config)
        if (l.config.lang !== 'ask') setLang(l.config.lang)
      })
      .catch((e) => setProblem(e instanceof ApiError && e.status === 404 ? 'linkInactive' : 'linkError'))
  }, [slug])

  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars)
  if (problem || !config)
    return (
      <Card title={t('startTitle')}>
        <p className="body-text">{t(problem ?? 'linkLoading')}</p>
      </Card>
    )
  if (step === 'sound') return <SoundCheck slug={slug} config={config} lang={lang} />

  const block = isPhone() ? 'startMobile' : !hasWebgl() ? 'startNoWebgl' : !audio.sinkSupported && !config.allowSingleOutput ? 'startBrowserWarn' : null
  return (
    <Card title={t('startTitle')}>
      {config.lang === 'ask' && (
        <div className="choice lang-choice" role="group" aria-label={t('startLanguage')}>
          {(['en', 'tr'] as Lang[]).map((l) => (
            <button key={l} aria-pressed={lang === l} className={`choice-btn ${lang === l ? 'on' : ''}`} onClick={() => setLang(l)}>
              {l === 'en' ? 'English' : 'Türkçe'}
            </button>
          ))}
        </div>
      )}
      <p className="body-text">{t('startIntro', { minutes: estimatedMinutes(config) })}</p>
      <ul className="instr">
        <li>{t('startNeedLaptop')}</li>
        <li>{t('startNeedBrowser')}</li>
        <li>{t('startNeedHeadphones')}</li>
      </ul>
      {block ? <p className="warn">{t(block)}</p> : !audio.sinkSupported && <p className="warn">{t('startBrowserWarn')}</p>}
      <div className="actions">
        <button className="btn primary" disabled={!!block} onClick={() => setStep('sound')}>
          {t('startSetup')}
        </button>
      </div>
    </Card>
  )
}

function SoundCheck({ slug, config, lang }: { slug: string; config: PresetConfig; lang: Lang }) {
  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars)
  const startSession = useStudy((s) => s.startSession)
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([])
  const [searched, setSearched] = useState(false)
  const [hp, setHp] = useState('')
  const [sp, setSp] = useState('')
  const [heardHp, setHeardHp] = useState<Heard | null>(null)
  const [heardSp, setHeardSp] = useState<Heard | null>(null)
  const [played, setPlayed] = useState({ hp: false, sp: false })
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const find = async (ask: boolean) => {
    const { devices } = await listOutputs(ask).catch(() => ({ devices: [] as MediaDeviceInfo[] }))
    const guess = suggestOutputs(devices)
    const known = (id: string) => devices.some((d) => d.deviceId === id)
    setOutputs(devices)
    setHp((cur) => (known(cur) ? cur : (guess.headphones ?? '')))
    setSp((cur) => (known(cur) ? cur : (guess.speakers ?? '')))
    if (ask) setSearched(true)
  }
  useEffect(() => {
    void find(false)
    const onChange = () => void find(false)
    navigator.mediaDevices?.addEventListener('devicechange', onChange)
    return () => navigator.mediaDevices?.removeEventListener('devicechange', onChange)
  }, [])
  // a changed device has to be confirmed again
  useEffect(() => {
    setHeardHp(null)
    setPlayed((p) => ({ ...p, hp: false }))
  }, [hp])
  useEffect(() => {
    setHeardSp(null)
    setPlayed((p) => ({ ...p, sp: false }))
  }, [sp])

  const separate = !!hp && !!sp && hp !== sp
  const ready = separate && heardHp === 'headphones' && heardSp === 'speakers'

  const test = async (which: 'hp' | 'sp') => {
    audio.unlock()
    await audio.configure({ lang, headphonesId: hp || 'default', speakersId: sp || 'default', speakerVolume: config.speakerVolume })
    setPlayed((p) => ({ ...p, [which]: true }))
    if (which === 'hp') await audio.play('headphone-check', 'headphones')
    else await audio.testSpeakers()
  }

  const start = async (separateOutputs: boolean) => {
    setBusy(true)
    setFailed(false)
    try {
      const s = await startLink(slug, lang)
      const label = (id: string) => outputs.find((o) => o.deviceId === id)?.label ?? 'System default'
      await startSession({
        sessionId: s.sessionId,
        participantId: s.participantId,
        bystander: s.bystander,
        lang,
        cbIndex: s.cbIndex,
        cb: counterbalance(s.cbIndex),
        captions: config.captions,
        quality: config.quality,
        headphonesId: hp || 'default',
        speakersId: sp || 'default',
        headphonesLabel: label(hp),
        speakersLabel: label(sp),
        separateOutputs,
        speakerVolume: config.speakerVolume,
        params: { packageTimeLimitMs: config.packageTimeLimitMs, packagesPerBatch: config.packagesPerBatch, batches: config.batches, trainingPackages: config.trainingPackages },
        supervision: config.supervision,
        preset: slug,
        viaLink: true,
        audioCheck: { headphones: heardHp, speakers: heardSp },
      })
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  const device = (label: string, value: string, set: (v: string) => void, which: 'hp' | 'sp', heard: Heard | null, setHeard: (h: Heard) => void, expected: Heard) => (
    <fieldset className="sound-device">
      <legend>{label}</legend>
      <div className="row wrap">
        <select aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
          <option value="">{t('soundSystem')}</option>
          {outputs.map((o) => (
            <option key={o.deviceId} value={o.deviceId}>
              {o.label}
            </option>
          ))}
        </select>
        <button className="btn small" onClick={() => test(which)} disabled={!value}>
          {t('soundPlay')}
        </button>
      </div>
      {played[which] && (
        <>
          <small>{t('soundWhere')}</small>
          <div className="choice">
            {(['headphones', 'speakers', 'nowhere'] as Heard[]).map((h) => (
              <button key={h} aria-pressed={heard === h} className={`choice-btn ${heard === h ? 'on' : ''}`} onClick={() => setHeard(h)}>
                {t(h === 'headphones' ? 'soundInHeadphones' : h === 'speakers' ? 'soundInSpeakers' : 'soundNowhere')}
              </button>
            ))}
          </div>
          {heard && heard !== expected && <p className="warn">{t(heard === 'nowhere' ? 'soundSilent' : 'soundWrong')}</p>}
        </>
      )}
      {which === 'hp' && isBluetooth(outputs.find((o) => o.deviceId === value)?.label) && <p className="warn">{t('soundBluetooth')}</p>}
    </fieldset>
  )

  return (
    <Card title={t('soundTitle')}>
      {audio.sinkSupported ? (
        <>
          <p className="body-text">{t('soundStep1')}</p>
          <p className="body-text">{t('soundStep2')}</p>
          <div className="row wrap">
            <button className={`btn small ${outputs.length ? '' : 'primary'}`} onClick={() => find(true)}>
              {t(searched || outputs.length ? 'soundFindAgain' : 'soundFind')}
            </button>
            <small>{t('soundMic')}</small>
          </div>
          {searched && !outputs.length && <p className="warn">{t('soundNone')}</p>}
          {outputs.length > 0 && (
            <>
              {device(t('soundHeadphones'), hp, setHp, 'hp', heardHp, setHeardHp, 'headphones')}
              {device(t('soundSpeakers'), sp, setSp, 'sp', heardSp, setHeardSp, 'speakers')}
              {!separate && <p className="warn">{t('soundSame')}</p>}
              {ready && <p className="ok">{t('soundOk')}</p>}
            </>
          )}
        </>
      ) : (
        <p className="warn">{t('startBrowserWarn')}</p>
      )}
      {failed && <p className="warn" role="alert">{t('startFailed')}</p>}
      <div className="actions">
        {config.allowSingleOutput && !ready && (
          <button className="btn ghost" disabled={busy} onClick={() => start(false)}>
            {t('soundSkip')}
          </button>
        )}
        <button className="btn primary" disabled={!ready || busy} onClick={() => start(true)}>
          {t('startNow')}
        </button>
      </div>
    </Card>
  )
}
