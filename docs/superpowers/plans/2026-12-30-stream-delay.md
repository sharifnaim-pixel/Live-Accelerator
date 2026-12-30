# Stream delay Implementation Plan

**Goal:** a dashboard-controlled delay between the hall and YouTube, with cutting.
**Architecture:** see the spec. **Tech:** Node (no packages), ffmpeg.
**Spec:** docs/superpowers/specs/2026-12-30-stream-delay-design.md

## Global Constraints
- No npm packages. Delay 0 must run exactly the old command line. Minutes: integer 0–60.
- Work on `staging`, never push without the user's approval.

## Review Focus
- Cut reaches content already on air → say how much was too late.
- Filler not encoded yet when a cut is due → send nothing, never the cut part.
- Recorder crash → gap is covered, playback resumes at the right time.
- Turning the delay off during an open cut → refused.
- Container restart → buffer and cuts survive.

### Task 1: `deploy/control/flv.js`
`class Joiner { add(buf: Buffer): { data: Buffer, ms: number } }`: first call includes the FLV header; drops end-of-sequence tags and repeated sequence headers; timestamps continuous and never backwards per track.
Test `deploy/test/delay.test.js`: seams, end-of-sequence, monotonic audio.

### Task 2: `deploy/control/delay.js`
`create({ dir, seed, log, now, playlist, profile })` → `setMinutes`, `cut({from,to}|{last})`, `endCut(id)`, `undo(id)`, `next(airtime)`, `status()`, `segmentsAt(t, ms)`, `recorderArgs()`, `onRecorderData(text)`, `feed(child)`, `buildFillers()`.
Test: position rule, cut, gap, delay up/down, restart, real ffmpeg round trip.

### Task 3: wire into `control.js`, `viewer.js`, `watchdog.js`; routes `/api/delay*`.
### Task 4: dashboard card «التأخير والقطع» on the stream page (`ui/delay.js`).
### Task 5: run the whole path with real ffmpeg, then docs (HANDOFF, DEPLOY, MONITOR).
