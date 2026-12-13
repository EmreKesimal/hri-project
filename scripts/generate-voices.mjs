// Generates the robots' prerecorded speech lines with macOS `say` + `afconvert`.
// All three robots share ONE voice (proposal 5.2). Replace the files in
// public/audio/<lang>/ with studio recordings later if desired - keep the names.
//
//   npm run voices                  regenerate every line
//   npm run voices -- greeting       only lines whose key starts with "greeting"
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const VOICES = { en: { voice: 'Samantha', rate: 170 }, tr: { voice: 'Yelda', rate: 165 } }

export const LINES = {
  en: {
    'correct-red': 'That package belongs in the red container.',
    'correct-blue': 'That package belongs in the blue container.',
    'correct-yellow': 'That package belongs in the yellow container.',
    // the pause keeps the voice from reading "A. I" as initials
    'greeting-A': 'Hello, I am Assistant A. [[slnc 250]] I will assist you with this batch.',
    'greeting-B': 'Hello, I am Assistant B. [[slnc 250]] I will assist you with this batch.',
    'greeting-C': 'Hello, I am Assistant C. [[slnc 250]] I will assist you with this batch.',
    'training-greeting': 'Hello. In each batch, one of us will join you at the workstation.',
    'headphone-check': 'This is a headphone check.',
    'speaker-check': 'This is a room speaker check.',
  },
  tr: {
    'correct-red': 'Bu paket kırmızı konteynere konmalı.',
    'correct-blue': 'Bu paket mavi konteynere konmalı.',
    'correct-yellow': 'Bu paket sarı konteynere konmalı.',
    'greeting-A': 'Merhaba, ben Asistan A. Bu partide size ben yardımcı olacağım.',
    'greeting-B': 'Merhaba, ben Asistan B. Bu partide size ben yardımcı olacağım.',
    'greeting-C': 'Merhaba, ben Asistan C. Bu partide size ben yardımcı olacağım.',
    'training-greeting': 'Merhaba. Her partide birimiz çalışma istasyonunda size eşlik edecek.',
    'headphone-check': 'Bu bir kulaklık testidir.',
    'speaker-check': 'Bu bir oda hoparlörü testidir.',
  },
}

const only = process.argv[2]
const root = new URL('../public/audio/', import.meta.url).pathname
for (const [lang, lines] of Object.entries(LINES)) {
  const dir = join(root, lang)
  mkdirSync(dir, { recursive: true })
  const { voice, rate } = VOICES[lang]
  for (const [key, text] of Object.entries(lines)) {
    if (only && !key.startsWith(only)) continue
    const aiff = join(dir, `${key}.aiff`)
    const wav = join(dir, `${key}.wav`)
    execFileSync('say', ['-v', voice, '-r', String(rate), '-o', aiff, text])
    execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@44100', '-c', '1', aiff, wav])
    rmSync(aiff)
    console.log(`${lang}/${key}.wav  "${text}"`)
  }
}
