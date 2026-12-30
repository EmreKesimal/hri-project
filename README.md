# Who Needs to Know?

**Public, private and silent error correction in human–robot interaction**

AID 466 Human–Robot Interaction, term project by Kinda Kutkut and Muhammet Emre Kesimal

A robot that notices a mistake has to decide who else gets to hear about it. In this study, participants sort packages at a simulated 3D packing station while three visually identical robots respond to their errors in different ways. This repository contains the simulation, the data of 20 participants and the analysis. The study plan is in the [project proposal](docs/HRI_Proposal.pdf).

![The sorting task: a package with an 18-character code, three containers and Assistant A at the workstation](docs/images/sorting-task.jpg)

## Study design

| Robot | Policy | Response to an error |
|---|---|---|
| **A** | Public | Names the correct container through the headphones **and** the speakers |
| **B** | Private | Says the same sentence through the headphones **only** |
| **C** | Silent | Looks at the misplaced package and says nothing |

The design is 3 × 2 mixed: robot policy varies within subjects, and the presence of a human bystander varies between subjects.

- **RQ1:** How does the response affect embarrassment and perceived respect?
- **RQ2:** Does a bystander change the difference between public and private correction?
- **RQ3:** How is a robot that notices an error but stays silent evaluated, compared with robots that correct?

## Results

20 participants, 10 per bystander group. Values are means over the participants who have both ratings, *p* values are Holm-corrected over the seven comparisons.

| Hypothesis | Comparison | Means | Difference [95% CI] | *p* |
|---|---|---|---|---|
| H1 | Embarrassment (0–100), public vs. private | 59.4 vs. 25.2 | 34.2 [23.0, 45.3] | < .001 |
| H1 | Respect (1–7), private vs. public | 6.3 vs. 4.2 | 2.1 [1.3, 3.0] | < .001 |
| H2 | Public − private embarrassment gap, bystander vs. none | 46.3 vs. 23.3 | 23.0 [2.8, 43.2] | .028 |
| H3 | Helpfulness (1–7), private vs. silent | 6.8 vs. 3.5 | 3.3 [2.0, 4.6] | < .001 |
| H3 | Competence (1–7), private vs. silent | 6.8 vs. 4.8 | 2.0 [1.2, 2.8] | < .001 |
| H3 | Social exposure (1–7), public vs. silent | 5.4 vs. 1.2 | 4.2 [3.5, 4.9] | < .001 |
| H3 | Social exposure (1–7), private vs. silent | 2.2 vs. 1.2 | 1.0 [0.3, 1.7] | .021 |

15 participants would choose the private robot for future work, 3 the silent one and 2 the public one.

![Embarrassment, respect and social exposure per robot policy](analysis/figures/01_reactions.png)

![Embarrassment gap between public and private correction, with and without a bystander](analysis/figures/03_bystander.png)

The sample is small and the results are exploratory. The bystander effect (H2) is the least certain: without participant L09, who made by far the most errors, it drops to 19.7 points with an uncorrected *p* of .0503. All figures are in [`analysis/figures`](analysis/figures).

## Run the simulation

Requires [Node.js](https://nodejs.org) 22.13 or newer, and Chrome or Edge on a laptop or desktop computer.

```bash
npm install
npm start            # builds, then serves the study on http://127.0.0.1:5174
```

For development, or on Windows, use `npm run dev`: it starts the API on port 5174 and the app with live reload on http://localhost:5173.

The first screen is the researcher setup. Connect headphones, press *Detect audio devices* and check both outputs with *Test both (Robot A)*. A session needs two separate outputs, because that is what distinguishes public from private correction. To look around without headphones, mark the session as a demo session.

## Reproduce the analysis

Requires Python 3.9 or newer.

```bash
pip install -r analysis/requirements.txt
python analysis/analyze.py
```

This prints every statistic and redraws the figures from the three files in `analysis/data`:

| File | One row per | Content |
|---|---|---|
| `sessions.csv` | session | condition, counterbalancing and the study settings the session ran with (`cfg_*`) |
| `responses.csv` | questionnaire answer | batch ratings, robot ratings, preference, manipulation checks |
| `events.csv` | logged event | placements, robot responses, speech and gaze timing, feedback, recovery times |

Participants appear only under pseudonymous IDs (`L01`–`L20`). The published files are a reduced version of the exports: background answers, language, free-text answers, clock times and device details are left out.

## A session, step by step

1. **Consent, background questions, instructions and headphone check.**
2. **Practice:** a rule card and 4 packages with an unlabeled practice robot that never comments on errors.
3. **Six batches of 8 packages.** Each batch has a new sorting rule and one of the three robots; every robot assists twice. The rule is shown before the batch and hidden while sorting. Each package has a time limit of 8 seconds.
4. **Ratings after each batch in which the robot responded:** respect, social exposure and embarrassment. A batch without errors has no robot response, so it is logged but not rated.
5. **Final questionnaire:** adapted RoSAS competence items, helpfulness and respectfulness for each robot, the preferred assistant with a reason, and manipulation checks. The debrief follows.

| Rule card before a batch | Ratings after a batch |
|---|---|
| ![Rule card with a worked example](docs/images/rule-card.jpg) | ![Questions about respect, exposure and embarrassment](docs/images/batch-rating.jpg) |

Participants can pause or stop at any time. All participant texts and robot speech are available in English and Turkish.

### Robot behaviour

The robots are fully scripted and differ only in speech and its audio channel. They share the same body, voice, wording and gaze, and respond only to the first error on a package.

| Time after the wrong drop | A, public | B, private | C, silent |
|---|---|---|---|
| 0.45 s | looks at the misplaced package | same | same |
| 1.2 s | turns to the participant and speaks on headphones and speakers | same, headphones only | looks away at 1.55 s |
| 4.2 s | the interface shows standard feedback and the package returns | same | same |

Robot order cycles through all six permutations and sorting rules follow a Williams Latin square ([`counterbalance.ts`](src/lib/counterbalance.ts)). Package codes are seeded from the participant ID, so the packages of every session can be reproduced.

## Deviations from the proposal

- **On-screen position is not balanced** (section 5.4). The robots always stand A, B, C from left to right, so position is confounded with the robot label. Batch order is counterbalanced.
- **The bystander condition was not randomized** (5.4). It was set by the link used to start the session, and a member of the team acted as the bystander.
- **Laptop speakers** replaced separate room speakers (5.2).
- **Help requests were not measured** (5.5–5.7). The rule is hidden while sorting and there is no way to ask for it.
- **Data was collected on the team's own password-protected server** instead of a university-approved location (6).

## Project structure

```
analysis/          statistics script, study data and figures
docs/              proposal and screenshots
public/audio/      recorded robot speech (English and Turkish)
scripts/           generates the robot speech with macOS voices (npm run voices)
server/            Node.js API with an SQLite database, no dependencies
src/
  config/          sorting rules, timings, layout and all participant texts
  lib/             audio routing, logging, counterbalancing, package codes
  scene/           3D packing station and robots
  state/           state machine of the session, the task and the robots
  ui/              questionnaires, participant screens and researcher pages
tools/             page for checking the audio routing during development
```

Built with React, TypeScript, Vite, Three.js (React Three Fiber) and Zustand.

The main settings are in [`src/config/study.ts`](src/config/study.ts). Sessions that change the task settings are marked `custom` in the data and should not be pooled with the `standard` ones; all 20 sessions here are `standard`.

### Storage and online use

New sessions are stored in `data/study.sqlite`, which is not part of the repository. The setup screen links to the CSV exports. Set `STUDY_DATA_DIR` to keep test runs in a separate folder.

By default the server accepts connections only from the same computer. With `ADMIN_PASSWORD` and `HOST` set it can run online behind an HTTPS proxy: participants open a link with predetermined settings (`/s/<preset>`), while the setup, `/admin` and the exports require the password.
