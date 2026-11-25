import { useMemo } from 'react'
import { BINS, BIN_COLORS, type BinId, type SortingRule } from '../config/study'
import { binLabel, ordinal } from '../config/i18n'
import { useLang, useT } from '../state/store'
import { makeCode } from '../lib/codes'
import { hashString, mulberry32 } from '../lib/rng'

export function BinChip({ bin, children }: { bin: BinId; children?: React.ReactNode }) {
  return (
    <span className={`bin-chip bin-${bin}`} style={{ ['--bin' as string]: BIN_COLORS[bin] }}>
      <span className="bin-swatch" />
      {children}
    </span>
  )
}

export function RuleMapping({ rule, compact = false }: { rule: SortingRule; compact?: boolean }) {
  const lang = useLang()
  return (
    <div className={`rule-map ${compact ? 'compact' : ''}`}>
      {BINS.map((b) => (
        <div key={b} className="rule-row">
          <span className="rule-char mono">{rule.map[b]}</span>
          <span className="arrow">→</span>
          <BinChip bin={b}>{binLabel(lang, b)}</BinChip>
        </div>
      ))}
    </div>
  )
}

export function CodeWithTarget({ code, index }: { code: string; index: number }) {
  return (
    <span className="code mono">
      {code.split('').map((c, i) => (
        <span key={i} className={i === index ? 'target' : ''}>
          {c}
        </span>
      ))}
    </span>
  )
}

/** Full rule card with one worked example (shown whenever the rule changes, 5.1). */
export function RuleCard({ rule, seedKey }: { rule: SortingRule; seedKey: string }) {
  const t = useT()
  const lang = useLang()
  const example = useMemo(() => {
    const rng = mulberry32(hashString(`example|${seedKey}|${rule.id}`))
    const bin = BINS[Math.floor(rng() * 3)]
    return { bin, ...makeCode(rng, rule, bin) }
  }, [rule, seedKey])
  return (
    <div className="rule-card">
      <div className="rule-title">{t('ruleLook', { pos: ordinal(lang, rule.position) })}</div>
      <RuleMapping rule={rule} />
      <div className="example">
        <div className="example-label">{t('example')}</div>
        <CodeWithTarget code={example.code} index={example.targetIndex} />
        <div className="example-result">
          <span className="mono target-inline">{example.code[example.targetIndex]}</span> →{' '}
          <BinChip bin={example.bin}>{t('exampleGoesTo', { bin: binLabel(lang, example.bin).toLowerCase() })}</BinChip>
        </div>
      </div>
    </div>
  )
}
