// Whole-cube relabeling for the multi-axis search (rubiks-cube-solver-01).
// Written fresh for this entry. A two-phase search is tied to one axis
// (the U/D pair defines the subgroup); a cube whose shortest decomposable
// solution is long on that axis may decompose well on another. Relabeling the
// cube by a whole-cube rotation makes another pair of faces the U/D pair, so
// the same solver searches a different decomposition space. The relabeling
// permutes facelet positions by the rotation AND renames the face letters by
// the same rotation, so centers stay matched and the result still parses.
//
// A facelet is located by its 3D position (x: L=-1..R=+1, y: D=-1..U=+1,
// z: B=-1..F=+1) and its outward normal. A rotation is a linear map on both.

const FACES = 'URFDLB';

// Outward normal of each face.
const NORMALS = [
  [0, 1, 0], [1, 0, 0], [0, 0, 1],
  [0, -1, 0], [-1, 0, 0], [0, 0, -1],
];

/** 3D position of facelet (face, row, col), rows/cols as the face is seen from outside. */
function positionOf(face, row, col) {
  switch (face) {
    case 0: return [col - 1, 1, row - 1];
    case 1: return [1, 1 - row, 1 - col];
    case 2: return [col - 1, 1 - row, 1];
    case 3: return [col - 1, -1, 1 - row];
    case 4: return [-1, 1 - row, col - 1];
    default: return [1 - col, 1 - row, -1];
  }
}

/** Which face a normal points out of. */
function faceOfNormal(nx, ny, nz) {
  if (ny === 1) return 0;
  if (nx === 1) return 1;
  if (nz === 1) return 2;
  if (ny === -1) return 3;
  if (nx === -1) return 4;
  return 5;
}

/** (row, col) of a 3D position on the given face. */
function rowColOf(face, x, y, z) {
  switch (face) {
    case 0: return [z + 1, x + 1];
    case 1: return [1 - y, 1 - z];
    case 2: return [1 - y, x + 1];
    case 3: return [1 - z, x + 1];
    case 4: return [1 - y, z + 1];
    default: return [1 - y, 1 - x];
  }
}

/**
 * Builds one relabeling from a coordinate rotation. Returns:
 *   perm: facelet positions, new string's slot perm[i] holds old slot i's letter
 *   rho:  letter renaming, old face index -> new face index
 *   back: move-face mapping, new face index -> old face index
 */
function buildRelabeling(turn) {
  const perm = new Array(54);
  for (let f = 0; f < 6; f++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const i = f * 9 + r * 3 + c;
        const [x, y, z] = positionOf(f, r, c);
        const [nx, ny, nz] = turn([x, y, z]);
        const [nnx, nny, nnz] = turn(NORMALS[f]);
        const nf = faceOfNormal(nnx, nny, nnz);
        const [nr, nc] = rowColOf(nf, nx, ny, nz);
        perm[i] = nf * 9 + nr * 3 + nc;
      }
    }
  }
  // The letter renaming is the face map of the same rotation.
  const rho = new Array(6);
  const back = new Array(6);
  for (let f = 0; f < 6; f++) {
    const [nnx, nny, nnz] = turn(NORMALS[f]);
    rho[f] = faceOfNormal(nnx, nny, nnz);
    back[rho[f]] = f;
  }
  return { perm, rho, back };
}

// Two rotations that change the U/D axis:
//   FB: about the R/L axis, U -> F -> D -> B -> U (F/B becomes the new U/D pair)
//   LR: about the F/B axis, U -> R -> D -> L -> U (L/R becomes the new U/D pair)
const AXES = {
  FB: buildRelabeling(([x, y, z]) => [x, -z, y]),
  LR: buildRelabeling(([x, y, z]) => [y, -x, z]),
};

/** The cube's facelet string relabeled to the given axis ('FB' or 'LR'). */
export function relabelFacelets(faceletString, axis) {
  const { perm, rho } = AXES[axis];
  const out = new Array(54);
  for (let i = 0; i < 54; i++) {
    out[perm[i]] = FACES[rho[FACES.indexOf(faceletString[i])]];
  }
  return out.join('');
}

/** Maps a move list found on the relabeled cube back to the original cube. */
export function mapMovesBack(moves, axis) {
  const { back } = AXES[axis];
  return moves.map((m) => back[(m / 3) | 0] * 3 + (m % 3));
}
