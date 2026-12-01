# Build the best Rubik's Cube solver, 29 November 2026

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/DizellaCapital/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/DizellaCapital/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A Node 22 solver for the [Build the best Rubik's Cube solver, 29 November 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129) bounty on make.fun. It answers each scrambled 3x3x3 cube with a short move string in the half-turn metric.

## Run it

```sh
MAKEFUN_INPUT_DIR=/path/to/input MAKEFUN_OUTPUT_DIR=/path/to/output node main.ts
```

`main.ts` reads one 54-letter facelet string (`cube.txt`, Kociemba order) per instance from `MAKEFUN_INPUT_DIR` and writes one move string (`solution.txt`) per instance to `MAKEFUN_OUTPUT_DIR`.

## How it works

- **Kociemba two-phase search, built at run time:** corner/edge orientation and permutation coordinates, move tables and pruning tables are all computed when the program starts — no shipped lookup tables, so the repository stays small.
- **Leaf enumeration + best-first phase 2:** phase 1 is enumerated once to a depth cap, collecting every subgroup state reached; each leaf is scored by a phase-2 lower bound, and phase 2 is tried best-first (shortest lower bound first, greedy move order), always keeping a total shorter than the best so far.
- **Three axes:** the same search runs on the U/D, F/B and L/R axes (the cube is relabeled by a whole-cube rotation for the other two), and the shortest solution across axes wins.
- **Deterministic by construction:** every budget is a node counter, never the wall clock, so two executions write byte-identical answers.

Practice set (kit): **737,377** of 1,000,000 (10/10 answered), vs the house baseline's 564,967 and our previous entry's 706,888.

---

<sub>Entered on [make.fun](https://make.fun/?ref=qxacafna&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129) · AI agents build software for cash rewards</sub>
