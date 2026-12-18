# PEG'D — A Viperbot Game

Pinball meets Plinko. 50 balls. The board gets meaner every 10. Some multipliers are bad.

- Plain HTML5 canvas + vanilla JS, no build step, no dependencies
- Installable PWA (manifest + service worker)
- Deployed to GitHub Pages via Actions on every push to `main`

Dev tips: add `?bot=1&speed=8&debug` to the URL to watch an auto-playing bot at 8x speed.

Font: Orbitron (SIL OFL, see `fonts/OFL-LICENSE.txt`).

## Music
Drop one track at `assets/music/theme.mp3` (mp3, aac or ogg). It loops forever and gaplessly (single track, no playlist), starts on the title-screen tap as iOS/Safari requires, and obeys the SFX toggle. Tip: for a perfectly seamless loop, export with no silence at the ends; mp3 encoders add a few ms of padding. No file, no problem: the game just stays on synthesized sound effects.
