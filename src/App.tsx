import { useEffect } from 'react'
import { useStudy } from './state/store'
import { useAuth } from './lib/api'
import { Scene } from './scene/Scene'
import { Admin } from './ui/Admin'
import { LinkStart } from './ui/LinkStart'
import { RequireLogin } from './ui/Login'
import { ResearcherSetup } from './ui/ResearcherSetup'
import { Background, BatchDone, BatchIntro, BatchRating, Consent, Debrief, Instructions, PostStudy, Stopped, TrainingDone, TrainingIntro } from './ui/Screens'
import { Hud, PauseControl } from './ui/Hud'
import { ResearcherPanel } from './ui/ResearcherPanel'

// Three entry points; everything after the start page is the same study:
//   /            researcher setup (login in the online version)
//   /admin       preset links, sessions, exports (login in the online version)
//   /s/<preset>  participant link
const PATH = location.pathname.replace(/\/+$/, '')
const LINK = PATH.match(/^\/s\/([a-z0-9-]{1,40})$/)?.[1] ?? null

export function App() {
  return PATH === '/admin' ? (
    <RequireLogin>
      <Admin />
    </RequireLogin>
  ) : (
    <Study />
  )
}

function Study() {
  const phase = useStudy((s) => s.phase)
  const lang = useStudy((s) => s.session?.lang ?? 'en')
  const checkAuth = useAuth((a) => a.check)
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  useEffect(() => {
    if (LINK) checkAuth() // decides whether the researcher panel may open
  }, [checkAuth])
  // a reload starts over, so ask before leaving a running session
  const running = phase !== 'setup' && phase !== 'debrief' && phase !== 'stopped'
  useEffect(() => {
    if (!running) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [running])
  return (
    <div className="app" data-phase={phase}>
      <div className="scene">
        <Scene />
      </div>
      <Hud />
      {phase === 'setup' &&
        (LINK ? (
          <LinkStart slug={LINK} />
        ) : (
          <RequireLogin>
            <ResearcherSetup />
          </RequireLogin>
        ))}
      {phase === 'consent' && <Consent />}
      {phase === 'background' && <Background />}
      {phase === 'instructions' && <Instructions />}
      {phase === 'trainingIntro' && <TrainingIntro />}
      {phase === 'trainingDone' && <TrainingDone />}
      {phase === 'batchIntro' && <BatchIntro />}
      {phase === 'batchRating' && <BatchRating />}
      {phase === 'batchDone' && <BatchDone />}
      {phase === 'post' && <PostStudy />}
      {phase === 'debrief' && <Debrief />}
      {phase === 'stopped' && <Stopped />}
      <PauseControl />
      <ResearcherPanel />
    </div>
  )
}
