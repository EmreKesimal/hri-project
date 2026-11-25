# Who Needs to Know? — Packing Station Simulation

AID 466 Human–Robot Interaction term project. A browser-based 3D packing station in which participants sort packages while three visually identical robot assistants respond to errors with **public**, **private** or **no verbal** correction (see `HRI_Proposal.pdf`).

## Run it

```bash
npm install
npm run dev          # API + SQLite on :5174, app on http://localhost:5173
```

For lab sessions use the production build (faster, single process):

```bash
npm start            # builds, then serves app + API on http://127.0.0.1:5174
```

Use **Chrome or Edge**: only these browsers let the page pick separate audio outputs (headphones vs. room speakers).

## Session flow (proposal 5.4)

1. **Researcher setup** (first screen): pseudonymous ID, counterbalance index, bystander condition (manual or random, with running group counts), language (EN/TR), audio outputs, test buttons, captions, graphics quality.
2. **Consent → background questions → instructions + headphone check**
3. **Practice:** 4 packages with an unlabeled practice robot. Errors get standard feedback only.
4. **6 batches × 8 packages:** each batch has a new rule card with a worked example. Robot order is A/B/C twice and never repeats back to back.
5. **After each batch with a robot response:** embarrassment (0–100 scale, no preset thumb), respect (1–7) and social exposure (1–7). If no response was triggered, this is logged and no rating is asked.
6. **Post-study:** adapted RoSAS competence items plus helpful/respectful for each robot (in counterbalanced order), preferred assistant with a reason, manipulation checks, then the debrief.

A pause/stop button is always visible. **Ctrl+Shift+R** opens a hidden researcher panel with logging status, pilot shortcuts (jump to batch 1–6 or the post-study) and a local backup download.

## Robot policies (scripted, `src/config/study.ts` → `TIMING`)

| t after wrong drop | A – public | B – private | C – silent |
|---|---|---|---|
| +450 ms | gaze at the misplaced package | same | same |
| +1200 ms | turns to participant, speaks on **headphones + speakers** | same line, **headphones only** | returns to neutral at +1550 ms |
| +4200 ms | standard feedback, package returns for re-sort | same | same |

The gaze is identical for all three robots, so only the speech and its audio channel differ. The robots respond to the first error on a package only. All robots give the same greeting through the headphones when they arrive.

## Configuration

- `src/config/study.ts`: rules, timings, batch size, layout, policy mapping.
- `src/config/i18n.ts`: all participant text in English and Turkish.
- `scripts/generate-voices.mjs`: robot speech (`npm run voices` regenerates it with the macOS voices Samantha and Yelda). To use studio recordings, put files with the same names in `public/audio/<lang>/`.
- Counterbalancing (`src/lib/counterbalance.ts`): robot order cycles through all 6 permutations, rules follow a Williams Latin square, and dock positions rotate. The default index is participant number − 1.
- Package codes are seeded from the participant ID, so they are reproducible.

## Data

Stored in `data/study.sqlite`. The server binds to 127.0.0.1 only, and every event is also backed up in the browser's localStorage.

- Exports: `/api/export/events.csv`, `responses.csv`, `sessions.csv`, `all.json` (add `?session=<id>` for one session). Linked from the setup screen.
- Key event types: `package_presented`, `placement` (rtMs, attempt, correct), `robot_response_triggered`, `robot_gaze_start/end`, `robot_speech_start/end` (channel, onset lag), `feedback_shown`, `recovery` (recoveryMs, resortMs), `package_timeout`, `help_request`, `batch_end`, `pause/resume`, `session_stopped`.
- Response kinds: `background`, `batch_rating`, `robot_rating`, `preference`, `manipulation_check`.
