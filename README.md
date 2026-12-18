# PEG'D — A Viperbot Game

Pinball meets Plinko. 50 balls. The board gets meaner every 10. Some multipliers are bad.

- Plain HTML5 canvas + vanilla JS, no build step, no dependencies
- Installable PWA (manifest + service worker)
- Deployed to GitHub Pages via Actions on every push to `main`

Dev tips: add `?bot=1&speed=8&debug` to the URL to watch an auto-playing bot at 8x speed.

Font: Orbitron (SIL OFL, see `fonts/OFL-LICENSE.txt`).

## Music
Two looping tracks, crossfaded by game state (no playlist):

| File | Plays when |
|---|---|
| `assets/music/aim.mp3` | title screen, ball sliding, bank/continue prompts, results |
| `assets/music/drop.mp3` | the ball is in flight |

Both run in sync and loop forever (gapless buffer loop). Starts on the title-screen tap, as iOS/Safari requires, and obeys the SFX toggle. If only one file exists it plays everywhere; with neither the game stays on synthesized effects.
