# BEHAVIORS — RETRO РУС (`/drones`)

What the game does, stated as rules. Scope is the game in `src/games/drones/` and
the page it runs in. The hub that hosts it is described only where the game
depends on it. Verified against the source on 2026-12-05; where this file and the
code disagree, the code is right.

Citations are `file :: symbol` because `App.tsx` is large and edited often.

---

## 1. Start and the run loop

**Rule** — The menu is a room, not a form: only Deploy starts a run, and every run
starts at wave 1 with score 0 and health 100.

**Edge** — The intro has two steps (pitch, then setup). Setup carries the two
difficulty sliders and the wave rail, which shows the furthest wave reached and
the best score per wave. The rail does not change where a run starts unless the
admin unlock is on: `startWave = admin ? selectedLevel : 1`. A shared challenge
link sets the rail to the sender's wave, and a normal player still starts at 1.

**Enforced by** — `App.tsx :: beginRun`, `App.tsx :: onKeyDown` (admin unlock),
`App.tsx` mount effect (`drones_max_wave`, `r`, `beat`, `w` query params).

---

**Rule** — A run ends on death, on clearing wave 21, on Escape/back, or on a host
stop, and each of those records the run exactly once.

**Edge** — Death waits 750 ms after the killing frame so the final explosion
plays; a win holds the cleared sky for 2 s with "SKY HELD" before the card. Escape
never exits: it posts `ODESAPLAY_BACK` and the host answers with
`ODESAPLAY_END_RUN`, which routes to the end card. The record guard is
`statsCaptured`, so a second path cannot save the same run twice. A run that
reached wave 1 with no kills is still recorded.

**Enforced by** — `App.tsx :: captureEndStats`, `updatePhysics` (death tail, win
hold), `ODESAPLAY_END_RUN` listener, `Odesa.onStop`.

---

## 2. Waves and scoring

**Rule** — A campaign is 21 waves; each wave is a fixed, ordered manifest built
when the wave begins; clearing wave 21 wins.

**Edge** — Wave 1 is a ten-kill lesson, not ten spawns: a scout that escapes is
replaced and ammo is topped up, so the lesson cannot stall. Other waves hold
`10 + 3×wave` targets (`+3` per admin tier), and event waves (2, 3, and every
third from 5) are 15% smaller. The newest unlocked type is guaranteed to appear,
swarm always arrives as a cluster of four, and heavy share is capped so late
waves ramp rather than wall. Reaching 21 through the picker with nothing shot
down re-seeds the wave instead of winning.

**Enforced by** — `rules.ts :: buildManifest`, `updatePhysics` (clear, win,
re-seed), `drones_max_wave`.

---

**Rule** — Score is kills plus precision: each kind pays its own value, a
precision shot pays one extra, and one blast that catches three or more drones
pays one combo point.

**Edge** — A MiG is worth 30 and its shockwave kills everything else at half
value. Kills from the shockwave still count toward the wave. There is no score
for leaking, and no decay over time.

**Enforced by** — `updatePhysics`, `fireMissile`, `rules.ts :: DRONES`.

---

**Rule** — Clearing a wave restores 10 health, refills ammo from the new
manifest, and shows the next wave's card before the first threat.

**Edge** — The card lasts 1.6 s, or 3.2 s when the wave debuts a type. Nothing
spawns while a card or a breath is up. Clearing also resets the event clock so a
disruption cannot arrive immediately after the card.

**Enforced by** — `updatePhysics` (wave increment), `App.tsx` wave card state.

---

## 3. Threats

**Rule** — Eleven kinds, each unlocked at its own wave, with its own hp, speed,
scale and score.

| kind | wave | hp | score | note |
|---|---|---|---|---|
| basic | 1 | 1 | 1 | scout; a leak costs nothing |
| swooper | 1 | 1 | 2 | fast |
| weaver | 3 | 1 | 2 | drifts sideways |
| swarm | 4 | 1 | 2 | heavy; spawns as four |
| tank | 6 | 3 | 4 | heavy; warps in close |
| cruise | 3 | 2 | 3 | straight, no weave |
| fpv | 4 | 1 | 3 | fast, small |
| ballistic | 5 | 1 | 4 | fastest |
| kab | 7 | 2 | 4 | heavy, drops bombs |
| aviation | 8 | 4 | 6 | MiG; crosses the sky |
| diver | 10 | 1 | 3 | grows as it closes |

**Edge** — Heavies are withheld while the player is struggling (pressure > 0.5)
unless the admin tier is 4 or higher. A missed MiG comes back with one less hp
(floor 1) so a player who cannot lead it still gets it next pass. Killing a MiG
clears the sky and has a 60% chance to drop two or three bombs on the way down.
From wave 10 every threat has depth: it reads small at the horizon and its hitbox
grows as it closes. Nothing may drift off the side and hang there; only the two
crossing kinds (MiG, diver) may leave.

**Enforced by** — `rules.ts :: DRONES`, `buildManifest`, `updatePhysics` (leak,
MiG, depth, edge clamp).

---

**Rule** — A recon scout that reaches the city costs no health and no ammo; it
marks the next threat instead.

**Edge** — The mark lasts 1.4 s and shows "SPOTTED". On wave 1 it also clears the
tutorial streak, so the helper does not point at what the scout just marked.

**Enforced by** — `updatePhysics` (`SPOTTER_KINDS` branch).

---

## 4. Shooting and ammo

**Rule** — A tap fires one rocket at the point; dragging moves the aim; a shot
costs one ammo unless a relief shot is free, and no ammo means no shot.

**Edge** — Rockets fly at 900 px/s and explode on arrival with a 28 px radius
(60 px on the wave-1 helper, 18 px for a precision shot). Ammo for a wave is
derived from its total hp, not its drone count: `hp × buffer`, where the buffer
tightens from 3.4 to 2.1 shots per hp across the campaign, then × the mode's ammo
multiplier (1.3 easy → 0.9 hard), ×1.21 while the anthem is playing, ×(1 + 0.4 ×
pressure) when the player is struggling. The base budget never drops below ~2
shots per hp; the mode multiplier is applied afterwards.

**Enforced by** — `fireMissile`, `rules.ts :: ammoForWave`, `updatePhysics`
(`g.ammo--`).

---

**Rule** — Fire is rate-limited by a small burst reserve and a refill the fingers
cannot beat; harder settings give less of both.

**Edge** — Easy 8 shots / 12 per second, normal 5 / 9, hard 3 / 7. The reserve is
what a busy hand feels; the rate is what stops six fingers being a net forever.
Refill accrues from the last shot, so it never banks past the reserve.

**Enforced by** — `App.tsx` constants `SHOT_BURST`, `SHOT_RATE`, `fireMissile`.

---

**Rule** — Eight taps inside three seconds on waves 1–8 open a relief period
where most shots are free; it fades on its own.

**Edge** — Relief starts at 1 and decays at 1/14 s, so it is gone in about 14 s.
It never ends the run and never applies past wave 8, so late waves stay honest.
The score and ammo already paid for the tapping; nothing is shown.

**Enforced by** — `fireMissile`, `updatePhysics` (relief decay).

---

## 5. Damage and death

**Rule** — Health is the only life; reaching zero ends the run.

**Edge** — A leak costs 10 health; a leak at the truck costs 20 and also deducts
ammo equal to `8 + 0.8 × wave` (reduced up to 45% while the player is
struggling). A bomb from a doomed MiG costs 10. Clearing a wave restores 10 up to
the 100 cap. During a set piece's onslaught (5 s after the all-clear) health is
floored at 1, so five seconds of theatre can never kill. Coming out of a set
piece restores at least 45.

**Enforced by** — `updatePhysics` (leak, truck hit, onslaught, `g.health`),
`rules.ts :: leakPenalty`.

---

## 6. Difficulty and assistance

**Rule** — The player reports two sliders, stress and skill, each 0–100; together
they set a ten-step grade, and the run adapts inside that grade.

**Edge** — Defaults are 40/40. Grade is `(stress + skill) / 200` rounded to one
decimal; ≤0.2 is easy, ≥0.8 is hard, the rest normal. The grade maps the
assistance pressure from +0.35 (widest help) to −0.15 (tightest) and the ammo
multiplier from 1.3 to 0.9. A higher grade means less assistance and faster
threats, never a slower game.

**Enforced by** — `rules.ts :: difficultyFor`, `DifficultySettings`.

---

**Rule** — Pressure is re-sampled every six seconds from shots, kills and leaks,
then eased toward the result so the adjustment is invisible.

**Edge** — Fewer than four shots in the window holds the previous value; accuracy
dominates, leaks only push strain up. The run's opening pressure is the slider's
value plus a comfort memory (0–0.9) saved from the previous run as a 35/65 blend;
comfort is only used on wave 1. A `handicap` figure for the run is the average
help actually received.

**Enforced by** — `rules.ts :: skillPressure`, `skill.ts :: loadComfort`,
`saveComfort`, `updatePhysics` (pressure ease).

---

**Rule** — An admin tier 0–10 stacks on top of the adaptive curve: more drones,
faster threats, shorter gaps. It never changes ammo and is never persisted.

**Edge** — Unlocked by typing `admin`; the unlock persists, the tier does not, so
a session always starts at tier 0. The tier also unblocks the wave rail as a
start-wave picker. Dev keys (`e` blackout, `s` Starlink, `m` MiG) exist only
while the unlock is active.

**Enforced by** — `App.tsx :: bumpTier`, `beginRun`, `devAction`.

---

## 7. Set pieces

**Rule** — At most one scheduled disruption per wave, fired at the halfway kill
of the wave, never on wave 1 and never over a burning sky.

**Edge** — Scheduled on waves 2 and 3, then every fourth wave (7, 11, 15, 19).
Normal mode is fixed: wave 2 blackout, wave 3 Starlink, then alternating. Hard
alternates from the start. If the sky dries up during an event, the manifest is
topped up so the event still has targets.

**Enforced by** — `updatePhysics` (`scheduled`, `halfway`, `skyBusy`).

---

**Rule** — A blackout is announced before it lands, lasts 3.2–6.2 s, and can
tease a second, longer drop.

**Edge** — The footer bolts flicker with a 3 s countdown, then the screen goes
dark with no clock. A first outage of 4.2 s or less is a tease: six seconds of
calm and traffic, then a second drop of 4.5–6 s that cannot tease again. After a
teasing outage's second drop, a 5 s onslaught runs with health floored at 1, then
play resumes.

**Enforced by** — `updatePhysics` (`disruptKind`, `fakeBlackoutAt`, `calmUntil`,
`onslaughtUntil`), constants `POWER_WARN_MS`.

---

**Rule** — A Starlink outage waits for an empty sky, shows the satellite failing
for eight seconds, then drops every threat out of the portal low on the screen.

**Edge** — The craft drifts, holds, blinks and fades; it never leaves the sky.
Spawning resumes from the tear, at a depth that leaves less warning than the top
edge. A healthy Starlink train does not cross while the feed is down, and the
outage pauses mid-fall if the run pauses (the animation is driven by a clock that
stops).

**Enforced by** — `updatePhysics` (`starlinkQueued`, `holdKind`), `App.tsx`
`fallClockRef`, `beginFall`.

---

## 8. Breath break

**Rule** — A wave that hurt stops the run for a breathing animation that cannot
be dismissed.

**Edge** — Triggers only when the wave's damage is at least `30 + 1.5 × wave` and
at least three waves have passed since the last one. It starts after the wave
card so two overlays never stack. The truck waits its turn, nothing spawns, and
there is no button, because a panic tap used to skip the one calm moment.

**Enforced by** — `updatePhysics` (`wantsBreath`), `BreathBreak.tsx`.

---

## 9. Input

**Rule** — The whole sky is the fire button; one press, one rocket, at the point
pressed.

**Edge** — A press that travels more than 14 px is aiming, not pausing. A press
held still for 420 ms pauses instead (and opens the sky card if a moon or
satellite is under the finger). The footer's right quarter pauses on the way
down, wide enough to find in a panic and far enough from the low threats that it
is never a shot. The release of the tap that paused cannot also resume.

**Enforced by** — `App.tsx` canvas pointer handlers, `App.tsx` pause strip.

---

**Rule** — Keyboard and mouse are additive: no special hardware is assumed.

**Edge** — Space pauses and resumes during play; on the end card Space or Enter
deploys again; Escape asks the host to go back. A horizontal mouse wheel tilts the
aim ±120 px. Mouse side buttons: one skips the wave card, the other fires a
precision shot (smaller blast). Touch, mouse and keyboard all run the same rules;
a desktop merely gets "click" copy instead of "tap".

**Enforced by** — `App.tsx :: onKeyDown`, canvas `wheel` and `mousedown`
listeners, `FINE_POINTER`.

---

## 10. Pause and real alerts

**Rule** — Any pause freezes one game clock; every in-game deadline (spawns,
disruptions, cards, assists, blasts) is on that clock.

**Edge** — Holding the pause card aside peeks at the sky while the clock stays
stopped; releasing returns to pause, not play. Paused time is removed from the
run's splits, so a long pause never shows up as a slow wave.

**Enforced by** — `App.tsx` `gameClockRef`, `updatePhysics`, `timing.ts`.

---

**Rule** — A real air-raid alert is not a game pause: the run freezes under a
footer strip that links to Oko, with no ceasefire card and no music change.

**Edge** — The game pauses only on the edge of the alert becoming active, so an
hour-long alert cannot re-pause on every poll. Its own flag means the ordinary
pause still works while an alert holds the run, and neither silently unfreezes
the other. The opt-out switch appears only after the player has been interrupted
twice; the preference is stored and defaults to on. Opening the Oko detail card
also holds the run.

**Enforced by** — `App.tsx` `odesa:neptun` listener, `airPaused`, `alertSeen`,
`drones_alert_pref`, `drones_alert_seen`.

---

## 11. Sound and haptics

**Rule** — The host owns music; the game only asks it to pause, resume or sting.

**Edge** — The menu loops "Nich yaka misyachna"; committing to a run stops it. A
win posts an anthem sting. A paused game posts a music pause and resumes it only
if the game paused it. The MiG engine loops at low volume only while a jet is up
and fades out when the sky clears. The truck's drive-in uses the shared car-engine
sample. Sound effects obey the host's sfx flag; muting silences everything,
including the loops. Haptics fire only where the Vibration API exists (Chromium
on Android), with distinct patterns for shot, kill, combo, hit and leak.

**Enforced by** — `App.tsx :: playSound`, `playTruckEngine`, `triggerHaptic`,
`ODESAPLAY_PAUSE_MUSIC` / `ODESAPLAY_RESUME_MUSIC` / `ODESAPLAY_STING`.

---

## 12. Records, stats and sharing

**Rule** — Every finished run is kept on the device, up to 100, and outlier runs
are marked rather than hidden.

**Edge** — A run below 30% of the floor of the last 10 counted runs (minimum 5
prior runs) is stored with `counted: false` and shown with a "not counted" note,
because it was almost certainly a mis-tap. The form graph uses the last 21% of
runs, capped at 21. Best score per wave is recorded even if the player never
signs. The end card shows kills, accuracy, time, leaks, handicap, per-kind
accuracy, the last eight runs, and a history filtered by wave reached.

**Enforced by** — `history.ts :: loadRuns`, `saveRun`, `windowSize`,
`isOutlier`, `EndStats.tsx`.

---

**Rule** — A player may sign the run with three characters; the score saves
itself and stays editable.

**Edge** — Name is forced to A–Z/0–9 and padded with A. Typing is debounced 400 ms
before saving, so there is no OK button. The local top five are kept, and the
host stamps the initials onto the player's leaderboard record.
The share link carries initials,
score and wave (`r`, `beat`, `w`), and opening it shows "Beat X's score" on the
menu and end card.

**Enforced by** — `App.tsx :: signScore`, share props on `EndStats`, query parsing
on mount.

---

## 13. Persistence, sky and failure

**Rule** — Every local read fails quietly to a default; the game never blocks on
storage.

**Edge** — Keys and fallbacks: `drones_runs` (empty list), `drones_highscores`
(empty top five), `drones_best_by_level` (empty map), `drones_max_wave` (1),
`drones_comfort` (0), `drones_city` / cached lat-lon (Odesa, 46.4857/30.7438),
`drones_reminder_v1` (none), `drones_alert_pref` (on), `drones_alert_seen` (0),
`drones_admin` (locked), `drones_initials` (AAA), `drones_quality` (auto).
Corrupt JSON is ignored, never repaired in place. There is no geolocation lookup;
the sky and the all-clear always speak for Odesa unless an older cached city
says otherwise.

**Enforced by** — `city.ts`, `skill.ts`, `history.ts`, `reminder.ts`,
`engine/quality.ts`.

---

**Rule** — Satellites cross the sky only when one genuinely is over Ukraine.

**Edge** — TLEs come from Celestrak once a day and are cached; a failed fetch
falls back to stale cached elements, and with nothing cached the sky simply has
no pass. The country test is a generous bounding box around Ukraine. Starlinks are
counted, not named; a caption never claims a pass the numbers do not support. One
crossing per pass, 52 s on screen, no looping.

**Enforced by** — `satellites.ts :: satelliteOverUkraine`,
`starlinkCountOverUkraine`, `App.tsx` satellite effect.

---

**Rule** — A GPU or renderer crash recovers the scene instead of leaving a blank
canvas.

**Edge** — The renderer and its textures are rebuilt; a full-screen restore
overlay is delayed (a quick rebuild should not flash a trident) and a watchdog
clears it if the rebuild stalls. Suspicion signals never ban anyone and never
touch the global board; hard-mode soft drains ammo, hard cuts the inflated score
to 20% and halves ammo for 1.5 s.

**Enforced by** — `App.tsx` `engineVersion` recovery, `anticheat.ts`.

---

**Rule** — A newer deployed build is offered, never forced.

**Edge** — The page's HTML carries the version and build id; a cache-busting
fetch notices a difference and the menu offers NEW. Tapping counts the patch
number up and reloads. A reminder armed in an earlier visit still fires while the
tab is open, and shows as a banner if it came due while the tab was closed; the
reminder picker itself has been removed.

**Enforced by** — `App.tsx` version effect, `reminder.ts :: scheduleReminder`,
`armReminder`.

---

## Known gaps

- The wave rail is shown to everyone but only changes the starting wave with the
  admin unlock on; every normal run starts at wave 1. Comments in the code still
  describe retrying the wave just lost.
- Scores are written from the browser to the Firestore leaderboard, so a
  modified client can post any score; nothing replays or verifies a run.
- The real-alert interruption and the TLE satellite passes are built, not
  verified on a live feed here.
- The game's only automated coverage is `scripts/drones.test.mjs`: manifests, the
  wave-1 lesson, heavy withholding, ammo floor and multipliers, leak penalty,
  skill pressure, difficulty grades and new-type announcements. No UI or
  end-to-end tests.
- Anti-cheat is three heuristics with a decaying score, hard mode only; it is a
  nuisance filter, not enforcement.
