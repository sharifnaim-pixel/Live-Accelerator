# Stream delay and cutting — design (approved 2026-12-30)

**Why.** Something goes wrong in the hall (bad behaviour, a fault). With YouTube running N minutes behind reality, the admin removes that part before any viewer sees it.

**Goals**
- The admin sets the delay from the dashboard at any time: off, presets 5 / 10 / 30, or any whole number of minutes from 1 to 60. It stays fixed until changed.
- Cut a part: a chosen range on a timeline, or the emergency button "last minute", which keeps cutting until "انتهى الخلل". Undo until it reaches YouTube.
- In place of a cut part viewers see «نعود قريباً» once, then the uploaded break playlist (الوسائط والاستراحة) looping. The delay does not shrink. The same filler covers the wait when the delay grows, and gaps in the recording.
- Stop stops YouTube at once.

**Anti-goal.** Cut content must never reach YouTube: cuts widen outwards to whole segments (~2 s), and with no filler ready nothing is sent rather than the cut part.

**Approaches.** (1) *Delay the finished picture* (picked): record the encoded output in 2 s files, send them later. Covers everything on screen, no second encode. (2) Delay only the hall camera: screen clock needs no correction, but mode changes and office hours would be out of step. (3) `tpad`/raw buffering in ffmpeg: minutes of raw video do not fit in memory, no cutting.

**How**
- Delay off = today's direct pipeline, unchanged.
- Delay on: `recorder` (x11grab → same encoder → FLV segments in `data/delay/seg`) and `ffmpeg` (stdin → copy → YouTube), fed by control.js. FLV because joining needs only a timestamp rewrite.
- Filler clips are the playlist files encoded beforehand with the same settings, full frame, silent (the break screen is silent too), in `data/delay/filler`.
- Position rule: content on air = now − delay. Behind it: skip ahead. Ahead of it, or in a cut or gap: filler.
- Buffer and cuts live on disk, so a container restart keeps them.
- The screen inside the server adds the delay to its clocks, so they are right when aired.
- Alerts: a dead recorder rings at once, not after the delay.

**Limits.** What YouTube already has cannot be cut here. Turning the delay on or off reconnects to YouTube for a few seconds.
