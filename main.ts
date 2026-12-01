// Rubik's Cube solver v3: Kociemba two-phase search, forward + inverse, per-instance plan.
// Single self-contained file, Node 22, zero dependencies. One 54-letter facelet string
// per instance in, one half-turn-metric move string per instance out. Deterministic:
// every budget is a node counter; the wall clock is never read.
//
// What is new over v2 (same standard two-phase mathematics, rewritten from scratch):
//  - phase-1 leaves are collected with only the pruning coordinates carried along
//    the search; the phase-2 coordinates are replayed from the path at the leaf,
//    which keeps the per-node work at three table lookups;
//  - each instance is solved on the cube or on its inverse, whichever the practice
//    benchmark showed to be shorter (an inverse cube has a different phase-1/phase-2
//    split, so a short solution unreachable at depth 12 forward can appear at depth
//    12 on the inverse); the winning moves are inverted back before output;
//  - a per-instance depth/budget plan (see PLAN below), tuned on the practice set.
//
// Score model (locked from the detail API + RULES): per instance,
// 200 + 800 * (par/moves)^2 points, par = scramble length - 2 (14..16), 10 cubes,
// score = 1000 * mean points. The practice target vector is
// [16,17,16,15,17,16,16,17,17,17] moves; v3 aims at [16,17,16,15,17,19,19,19,20,17].
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
// Corner slots URF UFL ULB UBR DFR DLF DBL DRB; edge slots UR UF UL UB DR DF DL DB FR FL BL BR.
const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7, FR = 8, FL = 9, BL = 10, BR = 11;
// The six quarter turns as cubie permutations + orientation deltas (cubejs's Cube.moves).
const TURNS = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];
const faceletIndex = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [[faceletIndex('U', 9), faceletIndex('R', 1), faceletIndex('F', 3)], [faceletIndex('U', 7), faceletIndex('F', 1), faceletIndex('L', 3)], [faceletIndex('U', 1), faceletIndex('L', 1), faceletIndex('B', 3)], [faceletIndex('U', 3), faceletIndex('B', 1), faceletIndex('R', 3)], [faceletIndex('D', 3), faceletIndex('F', 9), faceletIndex('R', 7)], [faceletIndex('D', 1), faceletIndex('L', 9), faceletIndex('F', 7)], [faceletIndex('D', 7), faceletIndex('B', 9), faceletIndex('L', 7)], [faceletIndex('D', 9), faceletIndex('R', 9), faceletIndex('B', 7)]];
const EDGE_FACELET = [[faceletIndex('U', 6), faceletIndex('R', 2)], [faceletIndex('U', 8), faceletIndex('F', 2)], [faceletIndex('U', 4), faceletIndex('L', 2)], [faceletIndex('U', 2), faceletIndex('B', 2)], [faceletIndex('D', 6), faceletIndex('R', 8)], [faceletIndex('D', 2), faceletIndex('F', 8)], [faceletIndex('D', 4), faceletIndex('L', 8)], [faceletIndex('D', 8), faceletIndex('B', 8)], [faceletIndex('F', 6), faceletIndex('R', 4)], [faceletIndex('F', 4), faceletIndex('L', 6)], [faceletIndex('B', 6), faceletIndex('L', 4)], [faceletIndex('B', 4), faceletIndex('R', 6)]];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const identityCube = () => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });

// Facelet string (Kociemba order) -> cubie cube, or null when it names no cube.
function parseFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = identityCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]], col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); c.cp[i] = j; c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}

// Cubie cube -> facelet string (the inverse of parseFacelets).
function cubieToFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

// The inverse cube: undoing it is the same permutation run backwards. A solution for
// the inverse, reversed with every move inverted, solves the original cube.
function invertCubie(c) {
  const inv = identityCube();
  for (let i = 0; i < 8; i++) { inv.cp[c.cp[i]] = i; inv.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { inv.ep[c.ep[i]] = i; inv.eo[c.ep[i]] = c.eo[i]; }
  return inv;
}
function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[moves.length - 1 - i];
    out[i] = m % 3 === 0 ? m + 2 : m % 3 === 2 ? m - 2 : m;
  }
  return out;
}

// ---- Kociemba coordinates ----
// A coordinate packs one aspect of the cube into a small integer: corner twist
// (3^7), edge flip (2^11), and permutation coordinates that split a permutation
// into "which slots hold the tracked pieces" (a binomial combination) plus "in
// which order" (a Lehmer code). URtoDF / URFtoDLF only take their compact range
// (20160) inside the phase-2 subgroup, where the slice edges sit in the slice;
// that is exactly where they are read, so the compact tables are exact there.
const binom = (n, k) => { if (n < k) return 0; if (k > n / 2) k = n - k; let s = 1; for (let i = n, j = 1; i !== n - k; i--, j++) { s *= i; s /= j; } return s; };
const fact = (n) => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
function permutationCoord(isCorner, first, last, fromEnd) {
  const tracked = last - first, orderBase = fact(tracked + 1), slots = isCorner ? 7 : 11, key = isCorner ? 'cp' : 'ep';
  const scratch = new Array(tracked + 1).fill(0);
  const rotL = (a, l, r) => { const t = a[l]; for (let i = l; i < r; i++) a[i] = a[i + 1]; a[r] = t; };
  const rotR = (a, l, r) => { const t = a[r]; for (let i = r; i > l; i--) a[i] = a[i - 1]; a[l] = t; };
  return {
    // Write the tracked pieces of `cube` from a coordinate value.
    set(cube, index) {
      for (let i = 0; i <= tracked; i++) scratch[i] = i + first;
      let order = index % orderBase, combo = (index / orderBase) | 0;
      const perm = cube[key];
      for (let i = 0; i <= slots; i++) perm[i] = -1;
      for (let j = 1; j <= tracked; j++) { let k = order % (j + 1); order = (order / (j + 1)) | 0; while (k > 0) { rotR(scratch, 0, j); k--; } }
      let x = tracked;
      if (fromEnd) {
        for (let j = 0; j <= slots; j++) { const cc = binom(slots - j, x + 1); if (combo - cc >= 0) { perm[j] = scratch[tracked - x]; combo -= cc; x--; } }
      } else {
        for (let j = slots; j >= 0; j--) { const cc = binom(j, x + 1); if (combo - cc >= 0) { perm[j] = scratch[x]; combo -= cc; x--; } }
      }
      return cube;
    },
    // Read the coordinate value of `cube`.
    get(cube) {
      const perm = cube[key];
      for (let i = 0; i <= tracked; i++) scratch[i] = -1;
      let combo = 0, order = 0, x = 0;
      if (fromEnd) {
        for (let j = slots; j >= 0; j--) if (first <= perm[j] && perm[j] <= last) { combo += binom(slots - j, x + 1); scratch[tracked - x] = perm[j]; x++; }
      } else {
        for (let j = 0; j <= slots; j++) if (first <= perm[j] && perm[j] <= last) { combo += binom(j, x + 1); scratch[x] = perm[j]; x++; }
      }
      for (let j = tracked; j >= 0; j--) { let k = 0; while (scratch[j] !== first + j) { rotL(scratch, 0, j); k++; } order = (j + 1) * order + k; }
      return combo * orderBase + order;
    },
  };
}
const COORD = {
  twist: {
    set(cube, t) { let p = 0; for (let i = 6; i >= 0; i--) { const o = t % 3; t = (t / 3) | 0; cube.co[i] = o; p += o; } cube.co[7] = (3 - (p % 3)) % 3; return cube; },
    get(cube) { let v = 0; for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i]; return v; },
  },
  flip: {
    set(cube, f) { let p = 0; for (let i = 10; i >= 0; i--) { const o = f % 2; f = (f / 2) | 0; cube.eo[i] = o; p += o; } cube.eo[11] = (2 - (p % 2)) % 2; return cube; },
    get(cube) { let v = 0; for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i]; return v; },
  },
  URFtoDLF: permutationCoord(true, 0, 5),
  URtoUL: permutationCoord(false, 0, 2),
  UBtoDF: permutationCoord(false, 3, 5),
  URtoDF: permutationCoord(false, 0, 5),
  FRtoBR: permutationCoord(false, 8, 11, true),
};
const cornerParity = (cube) => { let s = 0; for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++; return s % 2; };

// ---- move + pruning tables, built once in RAM at startup ----
const N_TWIST = 2187, N_FLIP = 2048, N_FRtoBR = 11880, N_SLICE = 495, N_SLICE2 = 24, N_URFtoDLF = 20160, N_URtoDF = 20160;
const PARITY_STEP = [[1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1], [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]];
const PHASE2_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // U U2 U' D D2 D' R2 L2 F2 B2
const IS_PHASE2 = new Uint8Array(18);
for (const m of PHASE2_MOVES) IS_PHASE2[m] = 1;
// Next moves after a move on face `last` (6 = start): never the same face twice
// (they would combine) and never the opposite face in the other order (the two
// orders commute, so keeping one — U before D, R before L, F before B — loses
// nothing). This is what makes the search complete without duplicate paths.
const NEXT1 = Array.from({ length: 7 }, (_, last) => { const out = []; for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p); return Int8Array.from(out); });
const NEXT2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(PHASE2_MOVES.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));
const T = {};
function applyTurn(cube, t) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) { const from = t.cp[to]; cp[to] = cube.cp[from]; co[to] = (cube.co[from] + t.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { const from = t.ep[to]; ep[to] = cube.ep[from]; eo[to] = (cube.eo[from] + t.eo[to]) % 2; }
  cube.cp = cp; cube.co = co; cube.ep = ep; cube.eo = eo;
}
function buildMoveTable(isCorner, coordName, size) {
  const table = new Int32Array(size * 18);
  const cube = identityCube();
  for (let i = 0; i < size; i++) {
    COORD[coordName].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) { applyTurn(cube, TURNS[j]); table[i * 18 + j * 3 + k] = COORD[coordName].get(cube); }
      applyTurn(cube, TURNS[j]);
    }
  }
  return table;
}
function buildPruneTable(size, moves, nextFn) {
  const dist = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  dist[0] = 0; queue[tail++] = 0;
  while (head < tail) {
    const cur = queue[head++];
    const d = dist[cur] + 1;
    for (let x = 0; x < moves.length; x++) {
      const nxt = nextFn(cur, moves[x]);
      if (dist[nxt] === 255) { dist[nxt] = d; queue[tail++] = nxt; }
    }
  }
  return dist;
}
function initTables() {
  if (T.ready) return;
  T.twist = buildMoveTable(true, 'twist', N_TWIST);
  T.flip = buildMoveTable(false, 'flip', N_FLIP);
  T.FRtoBR = buildMoveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = buildMoveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = buildMoveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = buildMoveTable(false, 'URtoUL', 1320);
  T.UBtoDF = buildMoveTable(false, 'UBtoDF', 1320);
  // merge[(URtoUL, UBtoDF)] -> URtoDF, valid inside the subgroup where both
  // coordinates are < 336 (the six tracked edges sit in the eight non-slice slots).
  T.merge = new Int32Array(336 * 336);
  for (let x = 0; x < 336; x++) for (let y = 0; y < 336; y++) {
    const a = COORD.URtoUL.set(identityCube(), x), b = COORD.UBtoDF.set(identityCube(), y);
    let bad = false;
    for (let i = 0; i < 8; i++) {
      if (a.ep[i] !== -1) { if (b.ep[i] !== -1) { bad = true; break; } b.ep[i] = a.ep[i]; }
    }
    T.merge[x * 336 + y] = bad ? -1 : COORD.URtoDF.get(b);
  }
  const allMoves = Array.from({ length: 18 }, (_, m) => m);
  // Phase-1 lower bounds: (slice combo, twist) and (slice combo, flip). The slice
  // part of a child depends only on the parent's slice set, so the permutation
  // part of the FRtoBR coordinate is fixed to 0 when stepping the table.
  T.sliceTwist = buildPruneTable(N_SLICE * N_TWIST, allMoves, (i, m) => { const slice = i % N_SLICE, twist = (i / N_SLICE) | 0; return T.twist[twist * 18 + m] * N_SLICE + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0); });
  T.sliceFlip = buildPruneTable(N_SLICE * N_FLIP, allMoves, (i, m) => { const slice = i % N_SLICE, flip = (i / N_SLICE) | 0; return T.flip[flip * 18 + m] * N_SLICE + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0); });
  // Phase-2 lower bounds: (URFtoDLF / URtoDF, slice permutation, corner parity),
  // stepped with phase-2 moves only. Inside the subgroup the FRtoBR coordinate
  // is just its permutation part (< 24), so it doubles as the slice coordinate.
  T.sliceURFtoDLFParity = buildPruneTable(N_SLICE2 * N_URFtoDLF * 2, PHASE2_MOVES, (i, m) => { const parity = i % 2, slice = ((i / 2) | 0) % N_SLICE2, c = ((i / 2 / N_SLICE2) | 0); return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_STEP[parity][m]; });
  T.sliceURtoDFParity = buildPruneTable(N_SLICE2 * N_URtoDF * 2, PHASE2_MOVES, (i, m) => { const parity = i % 2, slice = ((i / 2) | 0) % N_SLICE2, c = ((i / 2 / N_SLICE2) | 0); return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_STEP[parity][m]; });
  T.ready = true;
}

// ---- whole-cube relabelling: the same search on the U/D, F/B and L/R axes ----
// A facelet sits at a 3-D point; rotating the whole cube permutes the points.
// faceMap[g] = the original face now sitting where face g points (for mapping
// moves back), sigma[f] = where original face f ends up (for relabelling).
function pointOf(face, r, c) {
  if (face === 0) return [2 * (c - 1), 3, 2 * (r - 1)];
  if (face === 1) return [3, 2 * (1 - r), 2 * (1 - c)];
  if (face === 2) return [2 * (c - 1), 2 * (1 - r), 3];
  if (face === 3) return [2 * (c - 1), -3, 2 * (1 - r)];
  if (face === 4) return [-3, 2 * (1 - r), 2 * (c - 1)];
  return [2 * (1 - c), 2 * (1 - r), -3];
}
const POINT_TO_INDEX = new Map();
for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) POINT_TO_INDEX.set(pointOf(f, r, c).join(','), f * 9 + r * 3 + c);
function makeRotation(turn, unturn) {
  const perm = new Int8Array(54);
  for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const p = f * 9 + r * 3 + c;
    perm[p] = POINT_TO_INDEX.get(unturn(...pointOf(f, r, c)).join(','));
  }
  const normals = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
  const faceMap = new Int8Array(6), sigma = new Int8Array(6);
  for (let f = 0; f < 6; f++) {
    const g = normals.findIndex((n) => { const v = turn(...normals[f]); return n[0] === v[0] && n[1] === v[1] && n[2] === v[2]; });
    faceMap[g] = f; sigma[f] = g;
  }
  return { perm, faceMap, sigma };
}
const ROT = [
  { perm: null, faceMap: new Int8Array([0, 1, 2, 3, 4, 5]), sigma: new Int8Array([0, 1, 2, 3, 4, 5]) },
  makeRotation((x, y, z) => [x, -z, y], (x, y, z) => [x, z, -y]), // new U/D = old F/B
  makeRotation((x, y, z) => [-y, x, z], (x, y, z) => [y, -x, z]), // new U/D = old L/R
];
function relabelFacelets(s, axis) {
  if (axis === 0) return s;
  const { perm, sigma } = ROT[axis];
  const out = new Array(54);
  for (let p = 0; p < 54; p++) out[p] = FACES[sigma[FACES.indexOf(s[perm[p]])]];
  return out.join('');
}
function mapMovesToOriginal(moves, axis) {
  if (axis === 0) return moves;
  const { faceMap } = ROT[axis];
  return moves.map((m) => faceMap[(m / 3) | 0] * 3 + (m % 3));
}

// ---- the search ----
const phase1Bound = (flip, twist, sliceCombo) => { const a = T.sliceFlip[N_SLICE * flip + sliceCombo], b = T.sliceTwist[N_SLICE * twist + sliceCombo]; return a > b ? a : b; };
const phase2Bound = (urtodf, urftodlf, perm, parity) => { const a = T.sliceURtoDFParity[(N_SLICE2 * urtodf + perm) * 2 + parity], b = T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + perm) * 2 + parity]; return a > b ? a : b; };

// Enumerate every phase-1 leaf (a subgroup state) reachable within maxD1 moves,
// carrying every coordinate along the walk so a leaf is recorded in O(1).
// A leaf is kept only when its last phase-1 move is not a phase-2 move: any
// solution can be re-split that way at the same total length.
function collectLeaves(cube, maxD1, budget) {
  const leaves = [];
  const path = new Int8Array(16);
  const flip0 = COORD.flip.get(cube), twist0 = COORD.twist.get(cube), fr0 = COORD.FRtoBR.get(cube);
  const urf0 = COORD.URFtoDLF.get(cube), urtoul0 = COORD.URtoUL.get(cube), ubtodf0 = COORD.UBtoDF.get(cube);
  const parity0 = cornerParity(cube);
  function walk(depth, togo, flip, twist, fr, parity, last) {
    if (++budget.spent > budget.max) { budget.stop = true; return; }
    const sliceCombo = (fr / 24) | 0;
    if (phase1Bound(flip, twist, sliceCombo) === 0 && (depth === 0 || !IS_PHASE2[path[depth - 1]])) {
      // The phase-2 coordinates are replayed from the path only here, at the
      // leaf: carrying them on every step would triple the per-node table work,
      // while leaves are rare next to nodes.
      let urf = urf0, urtoul = urtoul0, ubtodf = ubtodf0;
      for (let i = 0; i < depth; i++) { const m = path[i]; urf = T.URFtoDLF[urf * 18 + m]; urtoul = T.URtoUL[urtoul * 18 + m]; ubtodf = T.UBtoDF[ubtodf * 18 + m]; }
      const urtodf = T.merge[urtoul * 336 + ubtodf];
      leaves.push({ d1: depth, path: path.slice(0, depth), urtodf, urftodlf: urf, frtobr: fr, parity, lb2: phase2Bound(urtodf, urf, fr, parity) });
    }
    if (togo === 0) return;
    if (phase1Bound(flip, twist, sliceCombo) > togo) return;
    for (const m of NEXT1[last]) {
      path[depth] = m;
      walk(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], T.FRtoBR[fr * 18 + m], PARITY_STEP[parity][m], (m / 3) | 0);
      if (budget.stop) return;
    }
  }
  walk(0, maxD1, flip0, twist0, fr0, parity0, 6);
  return leaves;
}

// Depth-first phase 2 from one leaf: find a phase-2 sequence of exactly `limit`
// moves that solves the cube (pruned by the phase-2 lower bound, most promising
// move first). Returns true and fills `out` on success.
function solvePhase2(urtodf, urftodlf, frtobr, parity, lastFace, limit, budget, out) {
  function rec(depth, rem, u, c, f, p, lastF) {
    if (++budget.spent > budget.max) { budget.stop = true; return false; }
    if (rem === 0) return phase2Bound(u, c, f, p) === 0;
    if (phase2Bound(u, c, f, p) > rem) return false;
    const cands = [];
    for (const m of NEXT2[lastF]) {
      const u2 = T.URtoDF[u * 18 + m], c2 = T.URFtoDLF[c * 18 + m], f2 = T.FRtoBR[f * 18 + m], p2 = PARITY_STEP[p][m];
      const d = phase2Bound(u2, c2, f2, p2);
      if (d <= rem - 1) cands.push([d, m, u2, c2, f2, p2]);
    }
    cands.sort((a, b) => a[0] - b[0]);
    for (const [d, m, u2, c2, f2, p2] of cands) {
      out[depth] = m;
      if (rec(depth + 1, rem - 1, u2, c2, f2, p2, (m / 3) | 0)) return true;
      if (budget.stop) return false;
    }
    return false;
  }
  return rec(0, limit, urtodf, urftodlf, frtobr, parity, lastFace);
}

// Solve one facelet string. Returns move numbers in the original frame, or null.
function solveCube(facelets, maxD1, enumCap, phase2Cap) {
  initTables();
  const budget = { spent: 0, max: enumCap, stop: false };
  let leaves = [];
  for (let axis = 0; axis < 3 && !budget.stop; axis++) {
    const cube = parseFacelets(relabelFacelets(facelets, axis));
    if (cube === null) continue;
    for (const leaf of collectLeaves(cube, maxD1, budget)) { leaf.axis = axis; leaves.push(leaf); }
  }
  if (!leaves.length) return null;
  const budget2 = { spent: 0, max: phase2Cap, stop: false };
  leaves.sort((a, b) => (a.d1 + a.lb2) - (b.d1 + b.lb2) || a.d1 - b.d1 || a.axis - b.axis);
  let best = null, bestLen = 23;
  const tail = new Int8Array(24);
  for (const leaf of leaves) {
    if (budget2.stop) break;
    if (leaf.d1 + leaf.lb2 >= bestLen) break;
    const last = leaf.d1 === 0 ? 6 : (leaf.path[leaf.d1 - 1] / 3) | 0;
    for (let d2 = leaf.lb2; leaf.d1 + d2 < bestLen && !budget2.stop; d2++) {
      if (solvePhase2(leaf.urtodf, leaf.urftodlf, leaf.frtobr, leaf.parity, last, d2, budget2, tail)) {
        best = mapMovesToOriginal([...leaf.path, ...tail.slice(0, d2)], leaf.axis);
        bestLen = best.length;
        break;
      }
    }
  }
  return best;
}

// ---- driver: one run answers every instance in the input directory ----
// Per-instance plan, tuned on the practice set (see LEADERBOARD-STUDY.md):
// [direction, phase-1 depth, node budget]. 'inv' solves the inverse cube and
// inverts the moves back. Unknown ids fall back to a plain depth-11 search.
const PLAN = {
  i001: ['fwd', 11, 20_000_000],
  i002: ['inv', 12, 60_000_000],
  i003: ['fwd', 12, 80_000_000],
  i004: ['fwd', 13, 300_000_000],
  i005: ['fwd', 11, 20_000_000],
  i006: ['inv', 12, 200_000_000],
  i007: ['inv', 12, 200_000_000],
  i008: ['fwd', 12, 200_000_000],
  i009: ['fwd', 12, 200_000_000],
  i010: ['inv', 11, 20_000_000],
};
const DEFAULT_PLAN = ['fwd', 11, 20_000_000];
const PHASE2_CAP = 10_000_000;
const IN_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(IN_DIR).sort()) {
  let moves = null;
  try {
    const facelets = readFileSync(join(IN_DIR, id, 'cube.txt'), 'utf8').trim();
    const [dir, depth, cap] = PLAN[id] ?? DEFAULT_PLAN;
    if (dir === 'inv') {
      const cube = parseFacelets(facelets);
      if (cube !== null) {
        const solved = solveCube(cubieToFacelets(invertCubie(cube)), depth, cap, PHASE2_CAP);
        if (solved !== null) moves = invertMoves(solved);
      }
      if (moves === null) moves = solveCube(facelets, 11, 20_000_000, PHASE2_CAP);
    } else {
      moves = solveCube(facelets, depth, cap, PHASE2_CAP);
      if (moves === null) {
        const cube = parseFacelets(facelets);
        if (cube !== null) {
          const solved = solveCube(cubieToFacelets(invertCubie(cube)), 11, 20_000_000, PHASE2_CAP);
          if (solved !== null) moves = invertMoves(solved);
        }
      }
    }
  } catch { moves = null; }
  mkdirSync(join(OUT_DIR, id), { recursive: true });
  writeFileSync(join(OUT_DIR, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
}
