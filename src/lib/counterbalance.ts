import { RULES, ROBOTS, type RobotId, type SortingRule } from '../config/study'

/** All 6 orders of the three robots. */
export const PERMUTATIONS: RobotId[][] = [
  ['A', 'B', 'C'],
  ['A', 'C', 'B'],
  ['B', 'A', 'C'],
  ['B', 'C', 'A'],
  ['C', 'A', 'B'],
  ['C', 'B', 'A'],
]

/** Balanced (Williams) Latin square for 6 rules: controls first-order carry-over. */
const WILLIAMS_6 = [0, 1, 5, 2, 4, 3]
const williamsRow = (row: number) => WILLIAMS_6.map((v) => (v + row) % 6)

export interface Counterbalance {
  cbIndex: number
  /** Robot active in each of the 6 batches (each robot twice, never twice in a row). */
  robotOrder: RobotId[]
  /** Rule used in each of the 6 batches. */
  ruleOrder: SortingRule[]
  /** Which robot stands at dock 0 (left), 1 (centre), 2 (right): always A, B, C. */
  dockOrder: RobotId[]
}

/**
 * cbIndex = participant number - 1. Within every block of 6 participants all
 * robot orders and all rule-square rows occur once; the pairing between them
 * shifts by one row per block. Standing positions are the same for everyone
 * (A, B, C from left to right), which deviates from proposal 5.4 ("on-screen
 * position will be balanced"): position is confounded with the robot label.
 */
export function counterbalance(cbIndex: number): Counterbalance {
  const i = ((cbIndex % 36) + 36) % 36
  const block = Math.floor(i / 6)
  const perm = PERMUTATIONS[i % 6]
  const ruleRow = williamsRow((i + block) % 6)
  return {
    cbIndex,
    robotOrder: [...perm, ...perm],
    ruleOrder: ruleRow.map((r) => RULES[r]),
    dockOrder: [...ROBOTS],
  }
}

export function participantNumber(id: string): number | null {
  const m = id.match(/(\d+)/)
  return m ? parseInt(m[1], 10) : null
}

export const robotList = ROBOTS
