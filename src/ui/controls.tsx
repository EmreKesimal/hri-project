import { useRef, useState, type ReactNode } from 'react'

export function Likert({
  value,
  onChange,
  low,
  high,
  points = 7,
  name,
}: {
  value: number | null
  onChange: (v: number) => void
  low: string
  high: string
  points?: number
  name: string
}) {
  return (
    <div className="likert" role="radiogroup" aria-label={name}>
      <div className="likert-points">
        {Array.from({ length: points }, (_, i) => i + 1).map((v) => (
          <button
            type="button"
            key={v}
            role="radio"
            aria-checked={value === v}
            className={`likert-point ${value === v ? 'on' : ''}`}
            onClick={() => onChange(v)}
          >
            {v}
          </button>
        ))}
      </div>
      <div className="likert-anchors">
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </div>
  )
}

/**
 * 0-100 visual analogue scale with NO pre-set thumb (avoids anchoring on a
 * default); the participant must click to give an answer.
 */
export function Vas({ value, onChange, low, high }: { value: number | null; onChange: (v: number) => void; low: string; high: string }) {
  const track = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const setFrom = (clientX: number) => {
    const r = track.current!.getBoundingClientRect()
    const v = Math.round(Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * 100)
    onChange(v)
  }
  return (
    <div className="vas">
      <div
        ref={track}
        className="vas-track"
        role="slider"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value ?? undefined}
        tabIndex={0}
        onPointerDown={(e) => {
          ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
          setDragging(true)
          setFrom(e.clientX)
        }}
        onPointerMove={(e) => dragging && setFrom(e.clientX)}
        onPointerUp={() => setDragging(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') onChange(Math.max(0, (value ?? 50) - 1))
          if (e.key === 'ArrowRight') onChange(Math.min(100, (value ?? 50) + 1))
        }}
      >
        {[0, 25, 50, 75, 100].map((t) => (
          <span key={t} className="vas-tick" style={{ left: `${t}%` }} />
        ))}
        {value != null && <span className="vas-thumb" style={{ left: `${value}%` }} />}
      </div>
      <div className="likert-anchors">
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </div>
  )
}

export function Choice<T extends string>({ value, onChange, options }: { value: T | null; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="choice">
      {options.map((o) => (
        <button type="button" key={o.value} className={`choice-btn ${value === o.value ? 'on' : ''}`} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Card({ title, children, wide = false, kicker }: { title?: ReactNode; children: ReactNode; wide?: boolean; kicker?: ReactNode }) {
  return (
    <div className="overlay">
      <div className={`card ${wide ? 'wide' : ''}`}>
        {kicker && <div className="kicker">{kicker}</div>}
        {title && <h1>{title}</h1>}
        {children}
      </div>
    </div>
  )
}

export function Question({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="question">
      <div className="q-label">{label}</div>
      {children}
    </div>
  )
}
