// Two-phase solver for the 3x3x3 cube (rubiks-cube-solver-01).
// Written fresh for this entry: my own code, structure and search design around
// Kociemba's published two-phase algorithm. Coordinates are built at run time
// (no shipped tables), the search is budgeted by node count only -- never the
// clock -- so two runs write byte-identical answers.
//
// Search plan per cube:
//   1. Safety net: the first solution of at most 22 moves (phase 1 depth first,
//      phase 2 inside the subgroup), so every cube always gets an answer.
//   2. Improvement: phase 1 level by level (depth 0..12); at every subgroup
//      leaf, phase 2 is tried for any completion shorter than the best so
//      far, until the per-cube node budget is spent.

import { Cubie } from './cube-model.mjs';
import { mapMovesBack, relabelFacelets } from './rotate.mjs';

// ---------------------------------------------------------------- combinatorics

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];

function binom(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i > n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
}

/** Combinadic rank of sorted positions p[0..k-1] chosen from 0..n-1. */
function subsetRank(p) {
  let r = 0;
  for (let i = 0; i < p.length; i++) r += binom(p[i], i + 1);
  return r;
}

/** Inverse of subsetRank: the sorted k positions of the given rank. */
function subsetUnrank(rank, k) {
  const p = new Array(k);
  let r = rank;
  for (let i = k - 1; i >= 0; i--) {
    let v = i;
    while (binom(v + 1, i + 1) <= r) v++;
    p[i] = v;
    r -= binom(v, i + 1);
  }
  return p;
}

/** Lehmer rank of `order` (a permutation of 0..k-1). */
function permRank(order) {
  const k = order.length;
  let r = 0;
  for (let i = 0; i < k; i++) {
    let smaller = 0;
    for (let j = i + 1; j < k; j++) if (order[j] < order[i]) smaller++;
    r += smaller * FACT[k - 1 - i];
  }
  return r;
}

/** Inverse of permRank. */
function permUnrank(rank, k) {
  const pool = [];
  for (let i = 0; i < k; i++) pool.push(i);
  const out = new Array(k);
  let r = rank;
  for (let i = 0; i < k; i++) {
    const f = FACT[k - 1 - i];
    const take = (r / f) | 0;
    r -= take * f;
    out[i] = pool.splice(take, 1)[0];
  }
  return out;
}

/**
 * A subset coordinate: where the `values` sit in `perm` (n slots), and in what
 * order. Index = subsetRank(positions) * k! + permRank(values in position order).
 * With `mirror`, positions are counted from the far end (so the last k slots
 * rank 0) -- used for the slice edges, whose home slots are the last four.
 */
function subsetCoordOf(perm, values, mirror) {
  const n = perm.length;
  const k = values.length;
  const want = new Set(values);
  const positions = [];
  const order = [];
  for (let i = 0; i < n; i++) {
    if (want.has(perm[i])) {
      positions.push(i);
      order.push(perm[i] - values[0]);
    }
  }
  if (positions.length !== k) return -1;
  const ranked = mirror ? positions.map((p) => n - 1 - p).reverse() : positions;
  return subsetRank(ranked) * FACT[k] + permRank(order);
}

/** Inverse of subsetCoordOf: writes the values into `perm` (-1 elsewhere). */
function subsetCoordSet(perm, values, index, mirror) {
  const n = perm.length;
  const k = values.length;
  for (let i = 0; i < n; i++) perm[i] = -1;
  const posRank = (index / FACT[k]) | 0;
  const order = permUnrank(index % FACT[k], k);
  const ranked = subsetUnrank(posRank, k);
  const positions = mirror ? ranked.map((p) => n - 1 - p).reverse() : ranked;
  for (let i = 0; i < k; i++) perm[positions[i]] = values[order[i]];
}

// ---------------------------------------------------------------- coordinates

const N_TWIST = 2187; // 3^7
const N_FLIP = 2048; // 2^11
const N_SLICE = 495; // C(12,4)
const N_FRTBR = 11880; // 495 * 24
const N_URF = 20160; // C(8,6) * 6!
const N_URDF = 20160; // C(8,6) * 6!
const N_URUL = 1320; // C(12,3) * 3!
const N_UBDF = 1320; // C(12,3) * 3!
const N_SLICE24 = 24;

function twistOf(c) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + c.co[i];
  return v;
}
function setTwist(c, v) {
  let s = 0;
  for (let i = 6; i >= 0; i--) {
    const o = v % 3;
    v = (v / 3) | 0;
    c.co[i] = o;
    s += o;
  }
  c.co[7] = (3 - (s % 3)) % 3;
}
function flipOf(c) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + c.eo[i];
  return v;
}
function setFlip(c, v) {
  let s = 0;
  for (let i = 10; i >= 0; i--) {
    const o = v % 2;
    v = (v / 2) | 0;
    c.eo[i] = o;
    s += o;
  }
  c.eo[11] = (2 - (s % 2)) % 2;
}
const frToBrOf = (c) => subsetCoordOf(c.ep, [8, 9, 10, 11], true);
const setFrToBr = (c, v) => subsetCoordSet(c.ep, [8, 9, 10, 11], v, true);
const urfToDlfOf = (c) => subsetCoordOf(c.cp, [0, 1, 2, 3, 4, 5], false);
const setUrfToDlf = (c, v) => subsetCoordSet(c.cp, [0, 1, 2, 3, 4, 5], v, false);
const urToUlOf = (c) => subsetCoordOf(c.ep, [0, 1, 2], false);
const setUrToUl = (c, v) => subsetCoordSet(c.ep, [0, 1, 2], v, false);
const ubToDfOf = (c) => subsetCoordOf(c.ep, [3, 4, 5], false);
const setUbToDf = (c, v) => subsetCoordSet(c.ep, [3, 4, 5], v, false);

/** UR..DF edges among the eight U/D slots (only defined while they stay there). */
function urToDfOf(c) {
  const positions = [];
  const order = [];
  for (let i = 0; i < 8; i++) {
    if (c.ep[i] >= 0 && c.ep[i] <= 5) {
      positions.push(i);
      order.push(c.ep[i]);
    }
  }
  if (positions.length !== 6) return -1;
  return subsetRank(positions) * FACT[6] + permRank(order);
}
function setUrToDf(c, v) {
  const posRank = (v / FACT[6]) | 0;
  const order = permUnrank(v % FACT[6], 6);
  const positions = subsetUnrank(posRank, 6);
  for (let i = 0; i < 12; i++) c.ep[i] = -1;
  for (let i = 0; i < 6; i++) c.ep[positions[i]] = order[i];
}

/** Corner permutation parity (0 even, 1 odd). */
function cornerParityOf(c) {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
}

// ---------------------------------------------------------------- tables

/** Phase 2 moves: U, U2, U', R2, F2, D, D2, D', L2, B2 (the subgroup's moves). */
const G1_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_G1 = new Uint8Array(18);
for (const m of G1_MOVES) IN_G1[m] = 1;
const ALL_MOVES = Array.from({ length: 18 }, (_, m) => m);

/** Moves allowed after a move of face f (6 = start): never the same face twice,
 *  opposite faces only in the order U->D, R->L, F->B, which kills duplicates. */
function movesAfter(lastFace, pool) {
  return pool.filter((m) => {
    const f = (m / 3) | 0;
    return lastFace === 6 || (f !== lastFace && f !== lastFace - 3);
  });
}
const NEXT1 = Array.from({ length: 7 }, (_, last) => movesAfter(last, ALL_MOVES));
const NEXT2 = Array.from({ length: 7 }, (_, last) => movesAfter(last, G1_MOVES));

const T = {};

function copyCubie(dst, src) {
  dst.cp = src.cp.slice();
  dst.co = src.co.slice();
  dst.ep = src.ep.slice();
  dst.eo = src.eo.slice();
}

/** Builds a move table: for every coordinate value, what each move makes of it. */
function buildMoveTable(get, set, size, moves) {
  const table = new Int32Array(size * 18);
  const base = new Cubie();
  const probe = new Cubie();
  for (let i = 0; i < size; i++) {
    copyCubie(base, new Cubie());
    set(base, i);
    for (const m of moves) {
      copyCubie(probe, base);
      probe.applyMove(m);
      table[i * 18 + m] = get(probe);
    }
  }
  return table;
}

/** Breadth-first pruning table: shortest distance from index 0. */
function buildPrune(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  const queue = [0];
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    const d = table[i] + 1;
    for (const m of moves) {
      const j = next(i, m);
      if (j >= 0 && j < size && table[j] === 255) {
        table[j] = d;
        queue.push(j);
      }
    }
  }
  return table;
}

export function initTables() {
  if (T.ready) return;
  T.twistMove = buildMoveTable(twistOf, setTwist, N_TWIST, ALL_MOVES);
  T.flipMove = buildMoveTable(flipOf, setFlip, N_FLIP, ALL_MOVES);
  T.frToBrMove = buildMoveTable(frToBrOf, setFrToBr, N_FRTBR, ALL_MOVES);
  T.urfMove = buildMoveTable(urfToDlfOf, setUrfToDlf, N_URF, ALL_MOVES);
  T.urDfMove = buildMoveTable(urToDfOf, setUrToDf, N_URDF, G1_MOVES);
  T.urUlMove = buildMoveTable(urToUlOf, setUrToUl, N_URUL, ALL_MOVES);
  T.ubDfMove = buildMoveTable(ubToDfOf, setUbToDf, N_UBDF, ALL_MOVES);
  // Merge: two half-coordinates (UR..UL and UB..DF, each inside the U/D slots)
  // into the full UR..DF coordinate, or -1 when they share a slot.
  T.merge = new Int32Array(336 * 336);
  const a = new Cubie();
  const b = new Cubie();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      copyCubie(a, new Cubie());
      copyCubie(b, new Cubie());
      setUrToUl(a, x);
      setUbToDf(b, y);
      let clash = false;
      for (let i = 0; i < 12; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            clash = true;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = clash ? -1 : urToDfOf(b);
    }
  }
  const sliceAfter = (slice, m) => (T.frToBrMove[slice * N_SLICE24 * 18 + m] / N_SLICE24) | 0;
  T.pruneTwistSlice = buildPrune(N_SLICE * N_TWIST, ALL_MOVES, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return T.twistMove[twist * 18 + m] * N_SLICE + sliceAfter(slice, m);
  });
  T.pruneFlipSlice = buildPrune(N_SLICE * N_FLIP, ALL_MOVES, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return T.flipMove[flip * 18 + m] * N_SLICE + sliceAfter(slice, m);
  });
  const parityAfter = (parity, m) => parity ^ (m % 3 === 1 ? 0 : 1);
  T.pruneUrf = buildPrune(N_SLICE24 * N_URF * 2, G1_MOVES, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE24;
    const c = ((i / 2 / N_SLICE24) | 0);
    return (T.urfMove[c * 18 + m] * N_SLICE24 + T.frToBrMove[slice * 18 + m]) * 2 + parityAfter(parity, m);
  });
  T.pruneUrDf = buildPrune(N_SLICE24 * N_URDF * 2, G1_MOVES, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE24;
    const c = ((i / 2 / N_SLICE24) | 0);
    return (T.urDfMove[c * 18 + m] * N_SLICE24 + T.frToBrMove[slice * 18 + m]) * 2 + parityAfter(parity, m);
  });
  T.ready = true;
}

// ---------------------------------------------------------------- the search

// Budget knobs (node counts, never wall time -- the run must be deterministic).
export const SAFETY_NODES = 3000000; // first solution of at most 22 moves
export const IMPROVE_NODES = 9000000; // single improvement walk per cube
export const MAX_LEN = 22;

/**
 * Searches one cube on one axis. With doSafety it first finds any solution
 * of at most 22 moves; then it improves level by level, keeping only totals
 * shorter than limitLen. Returns { moves, nodes } (moves null when nothing
 * was found inside the budgets).
 */
function runSearch(cube, { doSafety, limitLen, improveNodes }) {
  initTables();
  const flip0 = flipOf(cube);
  const twist0 = twistOf(cube);
  const frToBr0 = frToBrOf(cube);
  const slice0 = (frToBr0 / N_SLICE24) | 0;
  const parity0 = cornerParityOf(cube);
  const urf0 = urfToDlfOf(cube);
  const urUl0 = urToUlOf(cube);
  const ubDf0 = ubToDfOf(cube);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = limitLen;
  let spent = 0;
  let cap = Infinity;
  let stop = false;

  const dist1 = (flip, twist, slice) =>
    Math.max(T.pruneFlipSlice[N_SLICE * flip + slice], T.pruneTwistSlice[N_SLICE * twist + slice]);
  const dist2 = (urDf, urf, slicePerm, parity) =>
    Math.max(
      T.pruneUrDf[(N_SLICE24 * urDf + slicePerm) * 2 + parity],
      T.pruneUrf[(N_SLICE24 * urf + slicePerm) * 2 + parity],
    );

  // Replays the phase-1 path to the subgroup coordinates it reaches.
  function subgroupCoords(d1) {
    let urf = urf0;
    let frToBr = frToBr0;
    let parity = parity0;
    let urUl = urUl0;
    let ubDf = ubDf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urf = T.urfMove[urf * 18 + m];
      frToBr = T.frToBrMove[frToBr * 18 + m];
      parity ^= m % 3 === 1 ? 0 : 1;
      urUl = T.urUlMove[urUl * 18 + m];
      ubDf = T.ubDfMove[ubDf * 18 + m];
    }
    return { urf, frToBr, parity, urDf: T.merge[urUl * 336 + ubDf] };
  }

  function phase2(depth, togo, urDf, urf, slicePerm, parity, lastFace) {
    if (++spent > cap) {
      stop = true;
      return false;
    }
    if (togo === 0) return urDf === 0 && urf === 0 && slicePerm === 0 && parity === 0;
    if (dist2(urDf, urf, slicePerm, parity) > togo) return false;
    for (const m of NEXT2[lastFace]) {
      path[depth] = m;
      if (
        phase2(
          depth + 1,
          togo - 1,
          T.urDfMove[urDf * 18 + m],
          T.urfMove[urf * 18 + m],
          T.frToBrMove[slicePerm * 18 + m],
          parity ^ (m % 3 === 1 ? 0 : 1),
          (m / 3) | 0,
        )
      ) {
        return true;
      }
      if (stop) return false;
    }
    return false;
  }

  // Tries phase 2 from a subgroup state reached after d1 phase-1 moves:
  // every completion depth from the lower bound up to the length limit.
  function tryPhase2(d1, lastFace, limit) {
    const s = subgroupCoords(d1);
    if (s.urDf < 0) return false;
    const d2min = dist2(s.urDf, s.urf, s.frToBr, s.parity);
    for (let d2 = d2min; d1 + d2 < bestLen && d1 + d2 <= limit; d2++) {
      if (phase2(d1, d2, s.urDf, s.urf, s.frToBr, s.parity, lastFace)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return true;
      }
      if (stop) return false;
    }
    return false;
  }

  // Safety net: phase 1 to an exact depth, first solution wins.
  function phase1Exact(depth, togo, flip, twist, slice, lastFace) {
    if (++spent > cap) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_G1[path[depth - 1]])) {
        tryPhase2(depth, lastFace, MAX_LEN);
      }
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    for (const m of NEXT1[lastFace]) {
      path[depth] = m;
      phase1Exact(
        depth + 1,
        togo - 1,
        T.flipMove[flip * 18 + m],
        T.twistMove[twist * 18 + m],
        (T.frToBrMove[slice * N_SLICE24 * 18 + m] / N_SLICE24) | 0,
        (m / 3) | 0,
      );
      if (stop || best !== null) return;
    }
  }

  function safetyNet() {
    cap = SAFETY_NODES;
    stop = false;
    for (let d1 = 0; d1 <= 12 && best === null && !stop; d1++) {
      phase1Exact(0, d1, flip0, twist0, slice0, 6);
    }
  }

  // Improvement: phase 1 level by level (depth 0, 1, 2, ... 12); at every
  // subgroup leaf, phase 2 is tried for any completion shorter than the best
  // so far. Level order matters: shallow subgroup states are covered
  // completely, and they are the ones with room for a short phase 2.
  function phase1Level(depth, togo, flip, twist, slice, lastFace) {
    if (++spent > cap) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_G1[path[depth - 1]])) {
        tryPhase2(depth, lastFace, bestLen - 1);
      }
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    for (const m of NEXT1[lastFace]) {
      path[depth] = m;
      phase1Level(
        depth + 1,
        togo - 1,
        T.flipMove[flip * 18 + m],
        T.twistMove[twist * 18 + m],
        (T.frToBrMove[slice * N_SLICE24 * 18 + m] / N_SLICE24) | 0,
        (m / 3) | 0,
      );
      if (stop) return;
    }
  }

  function improve() {
    cap = spent + improveNodes;
    stop = false;
    for (let d1 = 0; d1 <= 12 && !stop; d1++) {
      phase1Level(0, d1, flip0, twist0, slice0, 6);
    }
  }

  try {
    if (doSafety) safetyNet();
    if (best !== null || !doSafety) improve();
  } catch {
    // A failure mid-search keeps whatever best solution was already found.
  }
  return { moves: best, nodes: spent };
}

/**
 * Solves one cube on three axes (U/D, then F/B and L/R relabeled) and keeps
 * the shortest solution. Returns the move list (numbers 0..17), or null when
 * even the safety net found nothing inside its budget (should not happen).
 */
export function solveCube(cube) {
  initTables();
  const perAxis = [];
  let best = null;
  try {
    const main = runSearch(cube, { doSafety: true, limitLen: MAX_LEN + 1, improveNodes: IMPROVE_NODES });
    perAxis.push({ axis: 'UD', ...main });
    best = main.moves;
    if (best !== null) {
      for (const axis of ['FB', 'LR']) {
        const relabeled = Cubie.parseFacelets(relabelFacelets(cube.toFacelets(), axis));
        if (relabeled === null) continue;
        const found = runSearch(relabeled, { doSafety: false, limitLen: best.length, improveNodes: IMPROVE_NODES });
        perAxis.push({ axis, ...found });
        if (found.moves !== null && found.moves.length < best.length) {
          best = mapMovesBack(found.moves, axis);
        }
      }
    }
  } catch {
    // A failure on one axis keeps the best solution found so far.
  }
  lastStats = { bestLen: best === null ? null : best.length, perAxis };
  return best;
}

/** Diagnostics for the last solveCube call (lengths and nodes per axis). */
export let lastStats = null;
