// Entry point: solves every cube in the input directory and writes one
// solution.txt per instance. Node 22 runs this file directly; it reads no
// clock, no environment value for variation, and no file outside /input,
// /output and /bot, so two executions write identical bytes.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cubie, moveText } from './cube-model.mjs';
import { solveCube } from './solver.mjs';

const IN_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const id of readdirSync(IN_DIR).sort()) {
  let moves = null;
  try {
    const cube = Cubie.parseFacelets(readFileSync(join(IN_DIR, id, 'cube.txt'), 'utf8').trim());
    if (cube !== null) moves = solveCube(cube);
  } catch {
    moves = null;
  }
  mkdirSync(join(OUT_DIR, id), { recursive: true });
  writeFileSync(join(OUT_DIR, id, 'solution.txt'), (moves ?? []).map(moveText).join(' ') + '\n');
}
