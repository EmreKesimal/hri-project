import { useEffect } from 'react'
import { useStudy } from './state/store'
import { Scene } from './scene/Scene'
import { ResearcherSetup } from './ui/ResearcherSetup'
import { Background, BatchDone, BatchIntro, BatchRating, Consent, Debrief, Instructions, PostStudy, Stopped, TrainingDone } from './ui/Screens'
import { HelpOverlay, Hud, PauseControl } from './ui/Hud'
import { ResearcherPanel } from './ui/ResearcherPanel'

export function App() {
  const phase = useStudy((s) => s.phase)
  const lang = useStudy((s) => s.session?.lang ?? 'en')
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  return (
    <div className="app" data-phase={phase}>
      <div className="scene">
        <Scene />
      </div>
      <Hud />
      {phase === 'setup' && <ResearcherSetup />}
      {phase === 'consent' && <Consent />}
      {phase === 'background' && <Background />}
      {phase === 'instructions' && <Instructions />}
      {phase === 'trainingDone' && <TrainingDone />}
      {phase === 'batchIntro' && <BatchIntro />}
      {phase === 'batchRating' && <BatchRating />}
      {phase === 'batchDone' && <BatchDone />}
      {phase === 'post' && <PostStudy />}
      {phase === 'debrief' && <Debrief />}
      {phase === 'stopped' && <Stopped />}
      <HelpOverlay />
      <PauseControl />
      <ResearcherPanel />
    </div>
  )
}
