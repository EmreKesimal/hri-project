// Preset links (/s/<slug>): predetermined settings that any number of
// participants can open. The same limits apply to the admin form.

const oneOf = (v, options, fallback) => (options.includes(v) ? v : fallback)
const num = (v, lo, hi, fallback) => {
  const n = Number(v)
  return v === null || v === '' || !Number.isFinite(n) ? fallback : Math.min(hi, Math.max(lo, n))
}

export function normalizeConfig(c) {
  c = c && typeof c === 'object' ? c : {}
  const cb = num(c.cbIndex, 0, 35, null)
  return {
    /** 'ask': the participant chooses on the start page */
    lang: oneOf(c.lang, ['en', 'tr', 'ask'], 'ask'),
    /** 'remote': texts do not refer to a researcher in the room */
    supervision: oneOf(c.supervision, ['supervised', 'remote'], 'remote'),
    bystander: oneOf(c.bystander, ['absent', 'present', 'uncontrolled'], 'uncontrolled'),
    captions: c.captions === true,
    quality: oneOf(c.quality, ['high', 'low'], 'high'),
    speakerVolume: num(c.speakerVolume, 0, 1, 1),
    /** may the session start if headphones and speakers are not two outputs? (tagged in the data) */
    allowSingleOutput: c.allowSingleOutput !== false,
    /** null = balanced automatically */
    cbIndex: cb === null ? null : Math.round(cb),
    packageTimeLimitMs: Math.round(num(c.packageTimeLimitMs, 3000, 30000, 8000)),
    packagesPerBatch: Math.round(num(c.packagesPerBatch, 3, 16, 8)),
    batches: Number(c.batches) === 3 ? 3 : 6,
    trainingPackages: Math.round(num(c.trainingPackages, 1, 8, 4)),
  }
}

export const slugify = (s) =>
  String(s)
    .toLowerCase()
    .replace(/ı/g, 'i')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')

export const SEED_PRESETS = [
  { slug: 'remote', name: 'Standard, remote', note: 'Full study for participants who are far away.', config: { supervision: 'remote', bystander: 'uncontrolled' } },
  { slug: 'lab', name: 'Standard, beside participant, alone', note: 'Full study next to the participant, nobody else listening.', config: { supervision: 'supervised', bystander: 'absent', allowSingleOutput: false } },
  { slug: 'lab-bystander', name: 'Standard, beside participant, bystander', note: 'Full study, one of us sits nearby as the bystander.', config: { supervision: 'supervised', bystander: 'present', allowSingleOutput: false } },
  { slug: 'demo', name: 'Short demo', note: 'About 10 minutes. Not for data collection.', config: { supervision: 'remote', bystander: 'uncontrolled', batches: 3, packagesPerBatch: 4, trainingPackages: 2 } },
]
