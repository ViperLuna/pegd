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

Starts on the title-screen tap, as iOS/Safari requires, and obeys the SFX toggle. Each song restarts from its beginning every time it plays again (muting or backgrounding the app just pauses/resumes). A missing file falls back to the nearest song; with none the game stays on synthesized effects.

### Landing stingers
`assets/sfx/land-{jackpot,good,zero,bad}.wav` play the instant a ball lands, cutting the song; when one ends the music returns to the current mood (normally Waiting). Jackpot = center slot, Zero = ×0, Bad = negative or ×0.5 slots, Good = everything else. All are loudness-matched to the songs (-14.3 LUFS).

## Board length
The board grows each stage: 14 rows in stage 1, then +5 per stage (19, 24, 29, 34). A camera follows the ball down while the slot bar, HUD and header stay fixed; special-peg counts scale with length. Try other growth rates with `?rowgain=N` (0 keeps every stage at 14 rows). Test-only: `?debug&skipto=41` starts a run at ball 41.

## Bankrupt
From ball 45 on, one of the two x0 slots turns into BANKRUPT (random position, reshuffled every ball). Landing it ends the run on the spot and you keep only the cash locked in after stage 1 (stage 1's Bank window has no bank button, just an explanation of the guarantee). A bankrupt run goes on the Losers board with its take-home amount. The Bank window announces it before ball 45 and reminds in every window after. All Bank window text (board growth, jackpot, slot swaps, new pegs) is generated from the stage data, so retuning a stage updates the warnings automatically.

## Leaderboards
Three local boards: **Survived**, **Banked**, and **Losers**. Any run that ends below zero (banked, survived, or bankrupt while in debt) goes only on the Losers board, ranked most negative first.
