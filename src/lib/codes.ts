import { BINS, FILLER_CHARS, TASK, type BinId, type SortingRule } from '../config/study'
import { pick, shuffle, type Rng } from './rng'

export interface PackageItem {
  id: string
  code: string
  /** 0-based index of the deciding character. */
  targetIndex: number
  correctBin: BinId
}

export function targetIndex(rule: SortingRule, length = TASK.codeLength): number {
  return rule.position > 0 ? rule.position - 1 : length + rule.position
}

/**
 * Builds one code. The deciding position holds the target character; one or
 * both neighbours are seeded with the other two rule characters (look-alikes),
 * and no other position near the target repeats a rule character, so the
 * correct container is always unambiguous.
 */
export function makeCode(rng: Rng, rule: SortingRule, bin: BinId, length = TASK.codeLength): { code: string; targetIndex: number } {
  const ti = targetIndex(rule, length)
  const ruleChars = BINS.map((b) => rule.map[b])
  const fillers = FILLER_CHARS.split('').filter((c) => !ruleChars.includes(c))
  const chars = Array.from({ length }, () => pick(rng, fillers))
  chars[ti] = rule.map[bin]
  const others = BINS.filter((b) => b !== bin).map((b) => rule.map[b])
  const neighbours = [ti - 1, ti + 1].filter((i) => i >= 0 && i < length)
  for (const n of neighbours) if (rng() < 0.65) chars[n] = pick(rng, others)
  // a further decoy elsewhere in the code (far from the target)
  const far = Array.from({ length }, (_, i) => i).filter((i) => Math.abs(i - ti) > 3)
  if (far.length && rng() < 0.8) chars[pick(rng, far)] = pick(rng, ruleChars)
  return { code: chars.join(''), targetIndex: ti }
}

/** A batch of packages with a near-even split across containers, shuffled. */
export function makeBatch(rng: Rng, rule: SortingRule, n: number, prefix: string): PackageItem[] {
  const base = Math.floor(n / BINS.length)
  const extra = n % BINS.length
  const binOrder = shuffle(rng, BINS)
  const bins: BinId[] = []
  binOrder.forEach((b, i) => {
    for (let k = 0; k < base + (i < extra ? 1 : 0); k++) bins.push(b)
  })
  // avoid three of the same container in a row
  let seq = shuffle(rng, bins)
  for (let tries = 0; tries < 50 && hasRun(seq, 3); tries++) seq = shuffle(rng, bins)
  return seq.map((bin, i) => {
    const { code, targetIndex } = makeCode(rng, rule, bin)
    return { id: `${prefix}-${i + 1}`, code, targetIndex, correctBin: bin }
  })
}

function hasRun(a: string[], k: number) {
  for (let i = 0; i + k <= a.length; i++) if (a.slice(i, i + k).every((x) => x === a[i])) return true
  return false
}
