import { DEFAULT_PARAMS, variantOf, type StudyParams } from '../config/study'

const FIELDS: { key: Exclude<keyof StudyParams, 'batches'>; label: string; min: number; max: number; scale: number }[] = [
  { key: 'packageTimeLimitMs', label: 'Seconds per package', min: 3, max: 30, scale: 1000 },
  { key: 'packagesPerBatch', label: 'Packages per batch', min: 3, max: 16, scale: 1 },
  { key: 'trainingPackages', label: 'Practice packages', min: 1, max: 8, scale: 1 },
]

/** Task settings of a session or preset; shows whether the session still counts as standard. */
export function ParamFields({ value, onChange }: { value: StudyParams; onChange: (p: StudyParams) => void }) {
  const custom = variantOf(value) === 'custom'
  return (
    <div>
      <div className="param-grid">
        {FIELDS.map(({ key, label, min, max, scale }) => (
          <label className="field" key={key}>
            <span>{label}</span>
            <input
              type="number"
              min={min}
              max={max}
              value={value[key] / scale}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value))
                if (n >= 0 && n <= max) onChange({ ...value, [key]: n * scale })
              }}
              onBlur={() => onChange({ ...value, [key]: Math.min(max, Math.max(min, value[key] / scale)) * scale })}
            />
          </label>
        ))}
        <label className="field">
          <span>Batches</span>
          <select value={value.batches} onChange={(e) => onChange({ ...value, batches: Number(e.target.value) === 3 ? 3 : 6 })}>
            <option value={6}>6 (each robot twice)</option>
            <option value={3}>3 (each robot once)</option>
          </select>
        </label>
      </div>
      {custom ? (
        <p className="warn">
          Custom task: saved as “custom” in the data, do not pool it with the standard study.{' '}
          <button type="button" className="btn small ghost" onClick={() => onChange({ ...DEFAULT_PARAMS })}>
            Back to standard
          </button>
        </p>
      ) : (
        <p className="ok">Standard study task.</p>
      )}
    </div>
  )
}
