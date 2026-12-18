# PEG'D — A Viperbot Game

Pinball meets Plinko. 50 balls. The board gets meaner every 10. Some multipliers are bad.

- Plain HTML5 canvas + vanilla JS, no build step, no dependencies
- Installable PWA (manifest + service worker)
- Deployed to GitHub Pages via Actions on every push to `main`

Dev tips: add `?bot=1&speed=8&debug` to the URL to watch an auto-playing bot at 8x speed.

Font: Orbitron (SIL OFL, see `fonts/OFL-LICENSE.txt`).

## Music
Three looping songs, streamed and crossfaded by game state (no playlist):

| File | Plays when |
|---|---|
| `assets/music/menu.mp3` | title menu and results screen |
| `assets/music/waiting.mp3` | idle: ball sliding, bank/continue prompts |
| `assets/music/drop.mp3` | from the drop until the ball has landed |

Starts on the title-screen tap, as iOS/Safari requires, and obeys the SFX toggle. Each song keeps its place while another plays. A missing file falls back to the nearest song; with none the game stays on synthesized effects.
