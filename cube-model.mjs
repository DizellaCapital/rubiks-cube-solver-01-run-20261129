// Cubie model for the 3x3x3 cube (rubiks-cube-solver-01).
// Written fresh for this entry. Faces U R F D L B, in that order.
// Corner slots: 0 URF, 1 UFL, 2 ULB, 3 UBR, 4 DFR, 5 DLF, 6 DBL, 7 DRB.
// Edge slots:   0 UR, 1 UF, 2 UL, 3 UB, 4 DR, 5 DF, 6 DL, 7 DB, 8 FR, 9 FL, 10 BL, 11 BR.
// A quarter turn is stored as the cubie that moves INTO each slot (cp[to] / ep[to])
// plus the orientation change added at that slot (co / eo).

export const FACE_LETTERS = 'URFDLB';

// Six clockwise quarter turns, derived from the cube geometry:
// a clockwise turn cycles the four face cubies top -> right -> bottom -> left
// as the face is seen from outside.
const QUARTER = [
  // U: corners URF<-UBR<-ULB<-UFL, edges UR<-UB<-UL<-UF; no twist/flip.
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R: corners URF<-DFR<-DRB<-UBR, edges UR<-FR<-DR<-BR; corners at URF/DRB twist +2, at UBR/DFR +1.
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F: corners URF<-UFL<-DLF<-DFR, edges UF<-FL<-DF<-FR; corners URF/DLF +1, UFL/DFR +2; edges UF/FR/DF/FL flip.
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D: corners DFR<-DLF<-DBL<-DRB, edges DR<-DF<-DL<-DB; no twist/flip.
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L: corners UFL<-ULB<-DBL<-DLF, edges UL<-BL<-DL<-FL; corners UFL/DBL +1, ULB/DLF +2.
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B: corners ULB<-UBR<-DRB<-DBL, edges UB<-BR<-DB<-BL; corners ULB/DBL +1, UBR/DRB +2; edges UB/BR/DB/BL flip.
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet positions (face * 9 + 1..9, row by row as the face is seen from outside,
// U up for R/F/L/B, F at the bottom of U and at the top of D).
// Corner slots list their three facelets with the U/D facelet first.
const CORNER_SPOTS = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_SPOTS = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_NAMES = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_NAMES = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** A cube as four plain arrays: corner pieces, corner twists, edge pieces, edge flips. */
export class Cubie {
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }

  /** Applies one basic quarter turn (face 0..5) to the corners, in place. */
  twistCorners(q) {
    const cp = this.cp;
    const co = this.co;
    const ncp = new Array(8);
    const nco = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = q.cp[to];
      ncp[to] = cp[from];
      nco[to] = (co[from] + q.co[to]) % 3;
    }
    this.cp = ncp;
    this.co = nco;
    return this;
  }

  /** Applies one basic quarter turn (face 0..5) to the edges, in place. */
  twistEdges(q) {
    const ep = this.ep;
    const eo = this.eo;
    const nep = new Array(12);
    const neo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = q.ep[to];
      nep[to] = ep[from];
      neo[to] = (eo[from] + q.eo[to]) % 2;
    }
    this.ep = nep;
    this.eo = neo;
    return this;
  }

  /** Applies move m (0..17: face * 3 + power, power 0 quarter, 1 half, 2 counter-quarter). */
  applyMove(m) {
    const q = QUARTER[(m / 3) | 0];
    const times = (m % 3) + 1;
    for (let k = 0; k < times; k++) this.twistCorners(q).twistEdges(q);
    return this;
  }

  /** Applies a list of moves. */
  applyMoves(moves) {
    for (const m of moves) this.applyMove(m);
    return this;
  }

  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  /** Renders the 54-letter facelet string. */
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACE_LETTERS[i];
    for (let i = 0; i < 8; i++) {
      for (let n = 0; n < 3; n++) {
        out[CORNER_SPOTS[i][(n + this.co[i]) % 3]] = CORNER_NAMES[this.cp[i]][n];
      }
    }
    for (let i = 0; i < 12; i++) {
      for (let n = 0; n < 2; n++) {
        out[EDGE_SPOTS[i][(n + this.eo[i]) % 2]] = EDGE_NAMES[this.ep[i]][n];
      }
    }
    return out.join('');
  }

  /** Parses a 54-letter facelet string, or null when it names no reachable cube. */
  static parseFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACE_LETTERS[i]) return null;
    const c = new Cubie();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_SPOTS[i][ori]] !== 'U' && s[CORNER_SPOTS[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_SPOTS[i][(ori + 1) % 3]];
      const col2 = s[CORNER_SPOTS[i][(ori + 2) % 3]];
      const j = CORNER_NAMES.findIndex(
        (cc) => cc[0] === s[CORNER_SPOTS[i][ori]] && cc[1] === col1 && cc[2] === col2,
      );
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_SPOTS[i][0]];
      const b = s[EDGE_SPOTS[i][1]];
      let j = EDGE_NAMES.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_NAMES.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

/** The text of move m: U, U2, U', R, ... */
export const moveText = (m) => FACE_LETTERS[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** Parses a move string (moves separated by white space) into move numbers, or null. */
export function parseMoveText(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACE_LETTERS.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}
