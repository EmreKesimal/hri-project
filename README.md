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

**Audio:** connect the headphones, press *Detect audio devices* on the setup screen, check that headphones and speakers are two different devices, and press *Test both (Robot A)*. A session can only start with two different outputs, unless it is marked as a demo session (logged as `separateOutputs: false`).

To try things out without touching the study database, run `STUDY_DATA_DIR=/tmp/hri-test npm run dev`.

## Online version

Runs at **https://hri.46.224.188.250.sslip.io** (temporary address) on the shared Hetzner server.

| Address | Who | What |
|---|---|---|
| `/s/<preset>` | participants | start page with sound check, then the study with that preset's settings |
| `/admin` | us (password) | preset links, sessions, exports |
| `/` | us (password) | researcher setup, for sessions we run ourselves |

- **Presets** are predetermined settings (`server/presets.mjs` holds the first four: `remote`, `lab`, `lab-bystander`, `demo`). One link can be used by any number of people. Participants get IDs `L01`, `L02`, … and the least-used robot/rule order of that preset automatically; sessions from the researcher screen keep `P01`, `P02`, …
- A preset sets language, place (beside the participant / remote), bystander, time per package, packages per batch, 3 or 6 batches, practice length, order, captions, graphics and speaker volume. Participants only choose their headphones and speakers and confirm by listening. Without two different outputs a session can only start if the preset allows it (`separateOutputs: false` in the data).
- Every session stores the settings it ran with (`cfg_*` columns in `sessions.csv`). `cfg_variant` is `standard` only if the task is the study task; **do not pool `custom` sessions with it**. The place is in `cfg_supervision`, what the participant heard in `cfg_audioCheck_*`.
- In remote sessions the texts do not mention a researcher, and "Not controlled" bystander presets ask at the end whether someone was nearby.
- Nothing is lost when the connection drops: events, answers and the session row are retried until delivered, and the last page tells link participants when they can close it. A reload starts over.

Password (stays on the server):

```bash
ssh root@46.224.188.250 grep ADMIN_PASSWORD /opt/hri/.env
```

Update (build on the Mac, never on the server; do not do it during a session):

```bash
npm run build && rsync -rlt --delete dist server root@46.224.188.250:/opt/hri/app/ && ssh root@46.224.188.250 'chown -R root:root /opt/hri/app && chmod -R u=rwX,go=rX /opt/hri/app && docker restart hri-study'
```

Data is in `/opt/hri/data` with a daily copy in `backups/` (14 days, same disk, so also download `all.json` from `/admin` now and then). `deploy/docker-compose.yml` limits the container to 256 MB memory and half a CPU, the server refuses writes above 300 MB of data, and it has no open ports. To remove it after the study: export the data, then

```bash
ssh root@46.224.188.250 'cd /opt/hri && docker compose down && rm -rf /opt/hri'
```

## Session flow (proposal 5.4)

1. **Researcher setup** (first screen): pseudonymous ID, counterbalance index, bystander condition (manual or random, with running group counts), language (EN/TR), audio outputs, test buttons, captions, graphics quality.
2. **Consent → background questions → instructions + headphone check**
3. **Practice:** rule card, then 4 packages with an unlabeled practice robot. Errors get standard feedback only.
4. **6 batches × 8 packages:** each batch starts with a new rule card and a worked example. The rule is not visible while sorting; 8 s per package. Robot order is A/B/C twice and never repeats back to back.
5. **After each batch with a robot response:** respect (1–7), social exposure (1–7) and, last, embarrassment (0–100 scale, no preset thumb). If no response was triggered, this is logged and no rating is asked.
6. **Post-study:** adapted RoSAS competence items plus helpful/respectful for each robot, each with a one-line definition (in counterbalanced order), preferred assistant with a reason, manipulation checks, then the debrief.

A pause/stop button is always visible. **Ctrl+Shift+R** opens a hidden researcher panel with logging status, pilot shortcuts (jump to batch 1–6 or the post-study) and a local backup download.

## Robot policies (scripted, `src/config/study.ts` → `TIMING`)

| t after wrong drop | A – public | B – private | C – silent |
|---|---|---|---|
| +450 ms | gaze at the misplaced package | same | same |
| +1200 ms | turns to participant, speaks on **headphones + speakers** | same line, **headphones only** | returns to neutral at +1550 ms |
| +4200 ms | standard feedback, package returns for re-sort | same | same |

The gaze is identical for all three robots, so only the speech and its audio channel differ. The robots respond to the first error on a package only. All robots, including C, introduce themselves through the headphones when they arrive ("Hello, I am Assistant A. I will assist you with this batch."); only the letter differs.

## Deviations from the proposal

Decided after the first pilot sessions (app version 0.2.0); to be amended in the proposal or reported as limitations:

- **On-screen position is not balanced** (5.4). Robots always stand A, B, C from left to right, so position is confounded with the robot label. Batch order is still counterbalanced.
- **Help requests are not measured** (abstract, 5.5–5.7). The rule is hidden while sorting and there is no "Show rule" button.

Added with the online version (0.3.0):

- **Own laptops and remote sessions** (5.1 "supervised, on-campus participant study", 6 "A researcher will supervise each session"). We prefer to sit next to participants and act as the bystander, but remote sessions are possible and marked `remote`.
- **The computer's own speakers** stand in for room speakers (5.2) on participants' laptops.
- **Bystander not randomized** (5.4) in link sessions: the preset decides, and remote sessions are `uncontrolled`. These cannot be used for RQ2/H2.
- **30–40 people** instead of N = 20 (5.3), and data on our own server instead of a university-approved location (6).

Sessions recorded with version 0.1.0 used other rule mappings, a 10 s limit, a visible rule and a less accurate drop target, and should not be pooled with later ones.

## Configuration

- `src/config/study.ts`: rules, timings, batch size, layout, policy mapping. `StudyParams` are the task settings that presets can change.
- `server/presets.mjs`: limits and first presets of the online version.
- `src/config/i18n.ts`: all participant text in English and Turkish.
- `scripts/generate-voices.mjs`: robot speech (`npm run voices` regenerates it with the macOS voices Samantha and Yelda; `npm run voices -- greeting` only the introductions). To use studio recordings, put files with the same names in `public/audio/<lang>/`.
- Counterbalancing (`src/lib/counterbalance.ts`): robot order cycles through all 6 permutations, rules follow a Williams Latin square. Robots always stand A, B, C from left to right. The default index is participant number − 1.
- Package codes are seeded from the participant ID, so they are reproducible.

## Data

Stored in `data/study.sqlite`. In the lab version the server binds to 127.0.0.1 only; it refuses any other address unless `ADMIN_PASSWORD` is set. Every event is also backed up in the browser's localStorage.

- Exports: `/api/export/events.csv`, `responses.csv`, `sessions.csv`, `all.json` (add `?session=<id>` for one session). Linked from the setup screen.
- Key event types: `package_presented`, `placement` (rtMs, attempt, correct), `robot_response_triggered`, `robot_gaze_start/end`, `robot_speech_start/end` (channel, onset lag), `feedback_shown`, `recovery` (recoveryMs, resortMs), `package_timeout`, `audio_devices_changed`, `batch_end`, `pause/resume`, `session_stopped`.
- Response kinds: `background`, `batch_rating`, `robot_rating`, `preference`, `manipulation_check`.

## Graphics load

The scene renders at 60 fps only while something is moving (package, robot, drag), 30 fps while a package waits, and 4–15 fps behind cards and pauses (`src/scene/activity.ts`). Task and robot timings use the wall clock and do not depend on the frame rate. Use the same graphics quality for all participants.
