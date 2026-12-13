import { useStudy } from '../state/store'

/** performance.now() until which a robot counts as moving (written by Robot). */
export const motion = { until: 0 }

const PACKAGE_MOVING = ['robotArriving', 'greeting', 'arriving', 'inBin', 'returning', 'leaving']

/**
 * Frames per second the scene needs right now. Full rate only while something
 * the participant watches is moving; the laptop rests the rest of the time.
 * All task and robot timings are wall-clock based, so they do not change.
 */
export function targetFps(): number {
  const s = useStudy.getState()
  if (s.paused) return 5
  const moving = performance.now() < motion.until
  if (s.phase === 'training' || s.phase === 'batch') {
    const busy = moving || s.dragging || s.speaking != null || s.feedback != null || PACKAGE_MOVING.includes(s.task?.stage ?? '')
    return busy ? 60 : 30
  }
  // a card covers the scene; on some screens it is also blurred
  const visible = s.phase === 'trainingIntro' || s.phase === 'trainingDone' || s.phase === 'batchIntro' || s.phase === 'batchRating' || s.phase === 'batchDone'
  if (!visible) return 4
  return moving ? 30 : 15
}
