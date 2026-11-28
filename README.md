[![make.fun · turkey-run-game-01](https://make.fun/badge/turkey-run-game-01.svg)](https://make.fun/bounty/turkey-run-game-01?utm_source=github&utm_medium=readme&utm_campaign=turkey-run-game-01)
[![rank](https://make.fun/badge/turkey-run-game-01/fahrezigalib-hue/turkey-run/rank.svg)](https://make.fun/bounty/turkey-run-game-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=turkey-run-game-01)
[![reward](https://make.fun/badge/turkey-run-game-01/fahrezigalib-hue/turkey-run/reward.svg)](https://make.fun/bounty/turkey-run-game-01?utm_source=github&utm_medium=readme&utm_campaign=turkey-run-game-01)

# Turkey Run — The Great Escape

Entry for the make.fun bounty **turkey-run-game-01**
("Make the best turkey escape game").

You are the turkey. Thanksgiving is coming, the farmer is behind you
with a carving fork, and the farm gate — freedom — is 1,200 metres
ahead. A complete canvas runner in one JS module, drawn entirely from
code (no assets, no network):

- **The chase**: the farmer runs behind you the whole way. Every
  stumble lets him lunge closer; if he closes the gap, you are caught.
  Run clean and you slowly pull away again.
- **Obstacles**: ovens, fences and knife blocks to jump; hanging
  cleavers to duck under. Speed and spawn pressure ramp with distance.
- **Corn** trails and arcs worth 25 points each, with a HUD showing
  score, corn, distance, a freedom-gate progress bar and a live
  farmer-gap warning.
- **Complete arc**: animated title screen, pause, caught and escaped
  end screens with restart, a persistent best score, feather-burst and
  spark particles, screen shake, and tiny WebAudio sound effects
  synthesized in code.
- **Controls**: Space / ↑ / W / click / tap to jump, ↓ / S to duck
  (and fast-fall), P to pause, Enter to start or restart.
- **Deterministic**: obstacle spawning runs on a seeded RNG, and the
  game supports the kit's screenshot protocol — `?shot=start|play|end
  &seed=N` renders one fixed scene (see `shots.json`).

`main.ts` is the hand-in program: it copies `game/` and
`screenshots/` to the output folder and writes `dossier.json` with the
vendored make.fun library (`vendor/makefun-game.ts`, copied unchanged
from the competition kit, as the bounty requires).

## License

MIT — see `LICENSE`.
