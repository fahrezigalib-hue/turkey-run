// Turkey Run — hand-in program for turkey-run-game-01 (Node 22, standard library only).
//
// The game is the static game/ folder beside this file: an index.html, a stylesheet
// and one JS module that draws everything itself — no assets, no build step, nothing
// fetched. This program hands the entry in: it copies game/ and screenshots/ into the
// output folder (MAKEFUN_OUTPUT_DIR locally, /output in the grader) and writes
// dossier.json there using the vendored make.fun library, which stays byte-identical
// to the kit's copy because the gate rebuilds the dossier with its own and compares.
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The gate's caps (kit reference/gate.json): dossier source text up to 160 KiB,
// at most 4 screenshots of 256 KiB each, game/ up to 993 entries and 16 MiB in all.
const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 16777216,
};

// A game folder with no index.html is not a game: refuse early, in plain words,
// instead of letting the dossier build fail on a technicality later.
if (!existsSync(join(root, 'game', 'index.html'))) {
  console.error('game/index.html is missing — the entry has no game to hand in.');
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
cpSync(join(root, 'game'), join(outDir, 'game'), { recursive: true });
if (existsSync(join(root, 'screenshots'))) {
  cpSync(join(root, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
}

try {
  const bytes = buildDossier(outDir, CAPS);
  writeFileSync(join(outDir, 'dossier.json'), bytes);
  const parsed = JSON.parse(readFileSync(join(outDir, 'dossier.json'), 'utf8'));
  console.log(`dossier ok: schema ${parsed.schema ?? 'unknown'}, ${bytes.length} bytes`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`dossier refused: ${err.message}`);
  if (err.limit) console.error(`cap exceeded: ${err.limit}`);
  process.exitCode = 1;
}
