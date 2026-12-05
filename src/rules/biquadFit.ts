// Fitting a bank of fixed-frequency EQ filters (shelves or peaks) to a curve: the browser's own filter formulas (the Web Audio
// spec's, from the Audio EQ Cookbook) worked out here, and the gains that bring the bank's response to the wanted dB at each
// band, found by least squares (Gauss-Newton). Used for air absorption over distance and to level the binaural panner's
// response straight ahead (platform/audio/sequencerSpace.ts). Plain arithmetic: no Web Audio here.

export type EqKind = "highshelf" | "peaking";
export interface EqBand { kind: EqKind; frequency: number; gain: number; Q: number }

/** One filter's response (dB) at `f` Hz: highshelf (Q unused: the spec's slope 1) or peaking (Q as given). */
export function bandDb(b: EqBand, f: number, sampleRate: number): number {
  if (b.gain === 0) return 0;
  const A = Math.pow(10, b.gain / 40), w0 = (2 * Math.PI * Math.min(b.frequency, sampleRate / 2)) / sampleRate, c = Math.cos(w0), s = Math.sin(w0);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (b.kind === "highshelf") {
    const alpha = (s / 2) * Math.SQRT2, k = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 + (A - 1) * c + k); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - k);
    a0 = A + 1 - (A - 1) * c + k; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - k;
  } else {
    const alpha = s / (2 * b.Q);
    b0 = 1 + alpha * A; b1 = -2 * c; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * c; a2 = 1 - alpha / A;
  }
  const w = (2 * Math.PI * f) / sampleRate, cw = Math.cos(w), sw = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = b0 + b1 * cw + b2 * c2, ni = -(b1 * sw + b2 * s2), dr = a0 + a1 * cw + a2 * c2, di = -(a1 * sw + a2 * s2);
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}

/** The bank's response (dB) at `f`. */
export const bankDb = (bank: EqBand[], f: number, sampleRate: number) => bank.reduce((sum, b) => sum + bandDb(b, f, sampleRate), 0);

/** The bank's gains set so its response comes nearest `want` (dB) at the frequencies `at` (least squares, each point weighted by
 *  `weight`; a point marked `orLower` is met by anything at or below its want; gains kept within ±limit dB). The bank's
 *  frequencies, kinds and Qs stay as given. */
export function fitGains(bank: EqBand[], at: number[], want: number[], sampleRate: number, limit = 60, weight: number[] = at.map(() => 1), orLower: boolean[] = at.map(() => false)): EqBand[] {
  let g = bank.map(b => b.gain);
  const make = (gs: number[]) => bank.map((b, i) => ({ ...b, gain: Math.max(-limit, Math.min(limit, gs[i])) }));
  const resid = (gs: number[]) => { const m = make(gs); return at.map((f, j) => { const e = bankDb(m, f, sampleRate) - want[j]; return (orLower[j] ? Math.max(0, e) : e) * weight[j]; }); };
  for (let iter = 0; iter < 12; iter++) {
    const r = resid(g), h = 0.01;
    const J = at.map(() => new Array<number>(g.length).fill(0)); // (d response / d gain, by trying each gain a hair higher)
    for (let i = 0; i < g.length; i++) { const gi = [...g]; gi[i] += h; const ri = resid(gi); for (let j = 0; j < at.length; j++) J[j][i] = (ri[j] - r[j]) / h; }
    // (JᵀJ + λI) step = -Jᵀr
    const n = g.length, M = Array.from({ length: n }, () => new Array<number>(n).fill(0)), v = new Array<number>(n).fill(0);
    for (let j = 0; j < at.length; j++) for (let a = 0; a < n; a++) { v[a] -= J[j][a] * r[j]; for (let b = 0; b < n; b++) M[a][b] += J[j][a] * J[j][b]; }
    for (let a = 0; a < n; a++) M[a][a] += 1e-3;
    const step = solve(M, v);
    g = g.map((x, i) => Math.max(-limit, Math.min(limit, x + step[i])));
    if (Math.max(...step.map(Math.abs)) < 1e-3) break;
  }
  return make(g);
}

/** M x = v, by Gaussian elimination with partial pivoting (small systems). */
function solve(M: number[][], v: number[]): number[] {
  const n = v.length, A = M.map((row, i) => [...row, v[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    if (Math.abs(A[c][c]) < 1e-12) continue;
    for (let r = c + 1; r < n; r++) { const k = A[r][c] / A[c][c]; for (let k2 = c; k2 <= n; k2++) A[r][k2] -= k * A[c][k2]; }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = A[r][n]; for (let c = r + 1; c < n; c++) s -= A[r][c] * x[c]; x[r] = Math.abs(A[r][r]) < 1e-12 ? 0 : s / A[r][r]; }
  return x;
}
