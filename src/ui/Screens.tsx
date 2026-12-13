import { useEffect, useMemo, useState } from 'react'
import { useStudy, useT } from '../state/store'
import { logger } from '../lib/logger'
import { audio } from '../lib/audio'
import { hashString, mulberry32, shuffle } from '../lib/rng'
import { ROBOTS, TRAINING_RULE, estimatedMinutes, type RobotId } from '../config/study'
import { Card, Choice, Likert, Question, Vas } from './controls'
import { RuleCard } from './RuleCard'

export function Consent() {
  const t = useT()
  const setPhase = useStudy((s) => s.setPhase)
  const params = useStudy((s) => s.session!.params)
  const [age, setAge] = useState(false)
  const [agree, setAgree] = useState(false)
  return (
    <Card title={t('consentTitle')}>
      <p className="body-text">{t('consentBody', { minutes: estimatedMinutes(params) })}</p>
      <label className="check">
        <input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} />
        <span>{t('consentAge')}</span>
      </label>
      <label className="check">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>{t('consentAgree')}</span>
      </label>
      <div className="actions">
        <button
          className="btn primary"
          disabled={!age || !agree}
          onClick={() => {
            audio.unlock()
            logger.log('consent_given', { adult: age, agree })
            setPhase('background')
          }}
        >
          {t('continue')}
        </button>
      </div>
    </Card>
  )
}

export function Background() {
  const t = useT()
  const setPhase = useStudy((s) => s.setPhase)
  const [age, setAge] = useState('')
  const [gender, setGender] = useState<string | null>(null)
  const [robotExp, setRobotExp] = useState<number | null>(null)
  const [games, setGames] = useState<string | null>(null)
  const ageNum = Number(age)
  const valid = age !== '' && ageNum >= 18 && ageNum < 100 && robotExp != null && games != null
  return (
    <Card title={t('bgTitle')}>
      <Question label={t('bgAge')}>
        <input className="input-num" type="number" min={18} max={99} value={age} onChange={(e) => setAge(e.target.value)} />
      </Question>
      <Question label={t('bgGender')}>
        <Choice
          value={gender}
          onChange={setGender}
          options={[
            { value: 'woman', label: t('bgGenderWoman') },
            { value: 'man', label: t('bgGenderMan') },
            { value: 'na', label: t('bgGenderNone') },
          ]}
        />
      </Question>
      <Question label={t('bgRobotExp')}>
        <Likert name="robotExp" value={robotExp} onChange={setRobotExp} low={t('bgRobotExpLow')} high={t('bgRobotExpHigh')} />
      </Question>
      <Question label={t('bgGames')}>
        <Choice
          value={games}
          onChange={setGames}
          options={['never', 'rarely', 'monthly', 'weekly', 'daily'].map((v) => ({ value: v, label: t(`bgGames${v[0].toUpperCase()}${v.slice(1)}`) }))}
        />
      </Question>
      <div className="actions">
        <button
          className="btn primary"
          disabled={!valid}
          onClick={() => {
            logger.saveResponse('background', { age: ageNum, gender, robotExperience: robotExp, gaming: games })
            setPhase('instructions')
          }}
        >
          {t('continue')}
        </button>
      </div>
    </Card>
  )
}

export function Instructions() {
  const t = useT()
  const setPhase = useStudy((s) => s.setPhase)
  const [heard, setHeard] = useState(false)
  return (
    <Card title={t('instrTitle')} wide>
      <ol className="instr">
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <li key={i}>{t(`instr${i}`)}</li>
        ))}
      </ol>
      <div className="headphone-check">
        <span className="hp-icon">🎧</span>
        <span className="muted">{t('headphoneHint')}</span>
        <button
          className="btn small"
          onClick={() => {
            audio.unlock()
            audio.play('headphone-check', 'headphones')
            logger.log('headphone_check')
            setHeard(true)
          }}
        >
          {t('headphoneCheck')}
        </button>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={!heard} onClick={() => setPhase('trainingIntro')}>
          {t('continue')}
        </button>
      </div>
    </Card>
  )
}

/** The rule is never on screen while sorting, so practice starts with a rule card too. */
export function TrainingIntro() {
  const t = useT()
  const session = useStudy((s) => s.session)!
  const startTraining = useStudy((s) => s.startTraining)
  return (
    <Card kicker={t('practiceTitle')} title={t('practiceRule')}>
      <RuleCard rule={TRAINING_RULE} seedKey={`${session.participantId}--1`} />
      <div className="actions">
        <button className="btn primary" onClick={startTraining} autoFocus>
          {t('startPractice')}
        </button>
      </div>
    </Card>
  )
}

export function TrainingDone() {
  const t = useT()
  const showBatchIntro = useStudy((s) => s.showBatchIntro)
  const batches = useStudy((s) => s.session!.params.batches)
  return (
    <Card title={t('practiceDone')}>
      <p className="body-text">{t('practiceDoneBody', { batches })}</p>
      <div className="actions">
        <button className="btn primary" onClick={() => showBatchIntro(0)}>
          {t('startTask')}
        </button>
      </div>
    </Card>
  )
}

export function BatchIntro() {
  const t = useT()
  const i = useStudy((s) => s.batchIndex)
  const session = useStudy((s) => s.session)!
  const startBatch = useStudy((s) => s.startBatch)
  const rule = session.cb.ruleOrder[i]
  return (
    <Card kicker={`${t('batch')} ${i + 1} ${t('of')} ${session.params.batches}`} title={t('newRule')}>
      <RuleCard rule={rule} seedKey={`${session.participantId}-${i}`} />
      <div className="actions">
        <button className="btn primary" onClick={startBatch} autoFocus>
          {t('startBatch')}
        </button>
      </div>
    </Card>
  )
}

/** Momentary ratings after a batch in which the robot responded (5.6). */
export function BatchRating() {
  const t = useT()
  const last = useStudy((s) => s.lastBatch)!
  const next = useStudy((s) => s.afterBatchQuestions)
  const [emb, setEmb] = useState<number | null>(null)
  const [respect, setRespect] = useState<number | null>(null)
  const [exposure, setExposure] = useState<number | null>(null)
  const [shownAt] = useState(() => performance.now())
  return (
    <Card kicker={`${t('batch')} ${last.index + 1} · ${t('assistant')} ${last.robot}`} title={t('rateTitle')}>
      <Question label={t('rateRespect')}>
        <Likert name="respect" value={respect} onChange={setRespect} low={t('disagree')} high={t('agree')} />
      </Question>
      <Question label={t('rateExposure')}>
        <Likert name="exposure" value={exposure} onChange={setExposure} low={t('disagree')} high={t('agree')} />
      </Question>
      {/* asked last, identically after every robot (5.5: same question and timing across policies) */}
      <Question label={t('rateEmb')}>
        <Vas value={emb} onChange={setEmb} low={t('rateEmbLow')} high={t('rateEmbHigh')} />
        {emb == null && <small className="muted">{t('sliderHint')}</small>}
      </Question>
      <div className="actions">
        <button
          className="btn primary"
          disabled={emb == null || respect == null || exposure == null}
          onClick={() => {
            logger.saveResponse(
              'batch_rating',
              {
                embarrassment: emb,
                respect,
                socialExposure: exposure,
                policy: last.policy,
                errors: last.stats.errors,
                responses: last.stats.responses,
                answerTimeMs: Math.round(performance.now() - shownAt),
              },
              last.index + 1,
              last.robot,
            )
            next()
          }}
        >
          {t('submit')}
        </button>
      </div>
    </Card>
  )
}

export function BatchDone() {
  const t = useT()
  const last = useStudy((s) => s.lastBatch)!
  const next = useStudy((s) => s.afterBatchQuestions)
  return (
    <Card kicker={`${t('batch')} ${last.index + 1}`} title={t('batchComplete')}>
      <div className="actions">
        <button className="btn primary" onClick={next} autoFocus>
          {t('nextBatch')}
        </button>
      </div>
    </Card>
  )
}

const ROSAS = ['reliable', 'competent', 'knowledgeable', 'interactive', 'responsive', 'capable'] as const

function RobotBadge({ id }: { id: RobotId }) {
  return (
    <span className="robot-badge">
      <svg viewBox="0 0 40 52" width="34" height="44" aria-hidden>
        <ellipse cx="20" cy="11" rx="10" ry="9" fill="#eef0f2" stroke="#9aa3ab" />
        <rect x="12" y="8" width="16" height="7" rx="3.5" fill="#0b0d10" />
        <circle cx="16.5" cy="11.5" r="1.6" fill="#8ff0ff" />
        <circle cx="23.5" cy="11.5" r="1.6" fill="#8ff0ff" />
        <path d="M9 24 Q20 19 31 24 L29 44 Q20 47 11 44 Z" fill="#eef0f2" stroke="#9aa3ab" />
        <rect x="14" y="26" width="12" height="11" rx="2" fill="#2a2e33" />
        <text x="20" y="35" textAnchor="middle" fontSize="9" fontWeight="700" fill="#fff" fontFamily="Inter, Arial">
          {id}
        </text>
        <rect x="8" y="45" width="24" height="5" rx="2.5" fill="#2b2f35" />
      </svg>
      <b>{id}</b>
    </span>
  )
}

/** Post-study: per-robot ratings (adapted RoSAS competence), preference, manipulation checks (5.4/5.6). */
export function PostStudy() {
  const t = useT()
  const session = useStudy((s) => s.session)!
  const finish = useStudy((s) => s.finishStudy)
  // robots rated in a counterbalanced (seeded) order
  const order = useMemo(() => shuffle(mulberry32(hashString(`${session.participantId}|post`)), ROBOTS), [session.participantId])
  const [step, setStep] = useState(0)
  const [ratings, setRatings] = useState<Record<string, Record<string, number>>>({})
  const [pref, setPref] = useState<RobotId | null>(null)
  const [why, setWhy] = useState('')
  const [mc, setMc] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<number | null>(null)
  const [interp, setInterp] = useState('')

  const items = [...ROSAS.map((k) => `rosas_${k}`), 'postHelpful', 'postRespectful']

  if (step < order.length) {
    const robot = order[step]
    const r = ratings[robot] || {}
    const complete = items.every((k) => r[k] != null)
    return (
      <Card kicker={`${t('postTitle')} · ${step + 1}/3`} title={<RobotBadge id={robot} />} wide>
        <p className="muted">{t('postRobotIntro', { robot })}</p>
        <div className="rating-grid">
          {items.map((k) => (
            <div key={k} className="rating-row">
              <span className="rating-label">
                {t(k)}
                <small>{t(`def_${k}`)}</small>
              </span>
              <Likert name={k} value={r[k] ?? null} onChange={(v) => setRatings((p) => ({ ...p, [robot]: { ...p[robot], [k]: v } }))} low={t('notAtAll')} high={t('veryMuch')} />
            </div>
          ))}
        </div>
        <div className="actions">
          <button
            className="btn primary"
            disabled={!complete}
            onClick={() => {
              const answers = Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace('rosas_', 'rosas_').replace('post', '').toLowerCase(), v]))
              logger.saveResponse('robot_rating', { ...answers, ratingPosition: step + 1 }, -1, robot)
              setStep(step + 1)
            }}
          >
            {t('continue')}
          </button>
        </div>
      </Card>
    )
  }

  if (step === order.length) {
    return (
      <Card title={t('prefTitle')}>
        <Question label={t('prefQ')}>
          <div className="choice">
            {ROBOTS.map((id) => (
              <button key={id} className={`choice-btn robot ${pref === id ? 'on' : ''}`} onClick={() => setPref(id)}>
                <RobotBadge id={id} />
              </button>
            ))}
          </div>
        </Question>
        <Question label={t('prefWhy')}>
          <textarea rows={3} value={why} onChange={(e) => setWhy(e.target.value)} />
        </Question>
        <div className="actions">
          <button
            className="btn primary"
            disabled={!pref || why.trim().length < 2}
            onClick={() => {
              logger.saveResponse('preference', { preferredRobot: pref, reason: why.trim() })
              setStep(step + 1)
            }}
          >
            {t('continue')}
          </button>
        </div>
      </Card>
    )
  }

  const robotOpts = [...ROBOTS.map((id) => ({ value: id, label: `${t('assistant')} ${id}` })), { value: 'none', label: t('mcNone') }, { value: 'dontknow', label: t('mcDontKnow') }]
  // remote participants: nobody assigned the bystander condition, so it is asked
  const askNearby = session.bystander === 'uncontrolled'
  const allMc = ['public', 'private', 'silent', 'othersHear', ...(askNearby ? ['nearby'] : [])].every((k) => mc[k]) && notice != null
  return (
    <Card title={t('checksTitle')} wide>
      <Question label={t('mcPublic')}>
        <Choice value={mc.public ?? null} onChange={(v) => setMc((p) => ({ ...p, public: v }))} options={robotOpts} />
      </Question>
      <Question label={t('mcPrivate')}>
        <Choice value={mc.private ?? null} onChange={(v) => setMc((p) => ({ ...p, private: v }))} options={robotOpts} />
      </Question>
      <Question label={t('mcSilent')}>
        <Choice value={mc.silent ?? null} onChange={(v) => setMc((p) => ({ ...p, silent: v }))} options={robotOpts} />
      </Question>
      <Question label={t('mcOthersHear')}>
        <Choice
          value={mc.othersHear ?? null}
          onChange={(v) => setMc((p) => ({ ...p, othersHear: v }))}
          options={[
            { value: 'yes', label: t('yes') },
            { value: 'no', label: t('no') },
            { value: 'unsure', label: t('unsure') },
          ]}
        />
      </Question>
      {askNearby && (
        <Question label={t('mcNearby')}>
          <Choice
            value={mc.nearby ?? null}
            onChange={(v) => setMc((p) => ({ ...p, nearby: v }))}
            options={[
              { value: 'yes', label: t('yes') },
              { value: 'no', label: t('no') },
            ]}
          />
        </Question>
      )}
      <Question label={t('mcNotice')}>
        <Likert name="notice" value={notice} onChange={setNotice} low={t('notAtAll')} high={t('veryMuch')} />
      </Question>
      <Question label={t('mcNoticeInterp')}>
        <textarea rows={2} value={interp} onChange={(e) => setInterp(e.target.value)} />
      </Question>
      <div className="actions">
        <button
          className="btn primary"
          disabled={!allMc}
          onClick={async () => {
            await logger.saveResponse('manipulation_check', {
              publicRobot: mc.public,
              privateRobot: mc.private,
              silentRobot: mc.silent,
              othersCouldHear: mc.othersHear,
              ...(askNearby ? { personNearby: mc.nearby } : {}),
              silentNoticed: notice,
              silentInterpretation: interp.trim(),
              correctPublic: mc.public === 'A',
              correctPrivate: mc.private === 'B',
              correctSilent: mc.silent === 'C',
            })
            finish()
          }}
        >
          {t('finish')}
        </button>
      </div>
    </Card>
  )
}

/** Link sessions: nobody else is watching the log, so the participant sees when it is safe to leave. */
function SaveStatus() {
  const t = useT()
  const session = useStudy((s) => s.session)
  const [status, setStatus] = useState(logger.status())
  useEffect(() => {
    setStatus(logger.status())
    return logger.subscribe(setStatus)
  }, [])
  if (!session?.viaLink) return null
  return (
    <div className="save-status">
      <b className="mono">{t('yourId', { id: session.participantId })}</b>
      {status.pending === 0 ? <span className="ok">{t('saved')}</span> : <span className={status.online ? 'muted' : 'warn'}>{t(status.online ? 'saving' : 'saveProblem')}</span>}
      {!status.online && status.pending > 0 && (
        <button className="btn small" onClick={() => logger.downloadBackup()}>
          {t('downloadBackup')}
        </button>
      )}
    </div>
  )
}

export function Debrief() {
  const t = useT()
  return (
    <Card title={t('debriefTitle')}>
      <p className="body-text">{t('debriefBody')}</p>
      <SaveStatus />
    </Card>
  )
}

export function Stopped() {
  const t = useT()
  return (
    <Card title={t('stoppedTitle')}>
      <p className="body-text">{t('stoppedBody')}</p>
      <SaveStatus />
    </Card>
  )
}
