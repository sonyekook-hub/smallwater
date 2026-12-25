// Shared by the command line tools: engine, files and small helpers.
import fs from 'fs';
import { Town, rng } from '../src/core.mjs';

export const ROOT = new URL('../', import.meta.url).pathname;
export const NAMES = ['ky2', 'ky4', 'ky5', 'ky6', 'ky7', 'ky8', 'L-TOWN', 'KL', 'Net3'];

/** Kentucky 5 and 7 use one-minute steps for water age, the others 15 minutes. The step is stored with the results. */
export async function load(name, opts, engine = 'epanet-2.2') {
  const dir = `${ROOT}vendor/${engine}/`;
  const make = (await import(dir + '_engine.mjs')).default;
  const M = await make({ wasmBinary: fs.readFileSync(dir + 'EpanetEngine.wasm'), print() {}, printErr() {} });
  const T = new Town(M, fs.readFileSync(`${ROOT}networks/${name}.inp`), { qstep: read(name).qstep ?? 900, ...opts });
  T.homeSet = new Set(T.homes);
  T.h0 = T.hoursStored(new Set()); // hours of stored water while everybody is still here
  return T;
}

export const read = (name) => JSON.parse(fs.readFileSync(`${ROOT}results/${name}.json`));
export const write = (name, o) => fs.writeFileSync(`${ROOT}results/${name}.json`, JSON.stringify(o));
export const round = (a) => Array.from(a, (v) => Math.round(v * 100) / 100);

/** Random order in which blocks empty. Seed 3 is used for all published results. */
export function shuffle(homes, seed = 3) {
  const R = rng(seed),
    o = [...homes];
  for (let i = o.length - 1; i > 0; i--) {
    const j = Math.floor(R() * (i + 1));
    [o[i], o[j]] = [o[j], o[i]];
  }
  return o;
}

/** Put the town into one state: share of blocks left and the closures (groups) of a plan. Every state starts from the tank levels in the file. */
export function put(T, order, left, groups = []) {
  T.setClosed(new Uint8Array(T.L + 1));
  T.setTrim(new Set());
  T.setVac(new Set(order.slice(0, Math.round(order.length * (1 - left)))));
  const closed = new Uint8Array(T.L + 1);
  for (const g of groups) for (const l of g.p) closed[l] = 1;
  T.setClosed(closed);
  T.setTrim(new Set(groups.filter((g) => g.k === 'trim').map((g) => g.t)));
  T.start = null;
  return closed;
}

/** What a plan is judged against: the same people with every pipe open. `can` holds what a fire crew can draw at each block for two hours. */
export function baseline(T, order, left) {
  put(T, order, left);
  const o = T.owe(T.run(true, 4));
  T.hot();
  T.most = T.backup();
  return { ...o, can: T.able() };
}

/** How many blocks can supply 500 and how many only 250 gallons a minute. */
export const count = (can) => [500, 250].map((q) => Object.values(can).filter((z) => z[0] === q).length);

/** Which of the six promises the state now in T breaks. `r` is its run. Tank ages may differ by 8% between runs that start differently. */
export function broken(T, base, r, groups, slack = 1.08) {
  const rest = new Set(groups.filter((g) => g.k === 'tank').map((g) => g.t));
  const low = new Set(groups.filter((g) => g.k === 'trim').map((g) => g.t));
  const out = [];
  if (!T.served(T.closed)) out.push('someone is cut off, or one break would cut off too many');
  if (r.weak) out.push(`low pressure at ${r.weak} blocks`);
  if (r.high) out.push(`high pressure at ${r.high} blocks`);
  T.hot();
  const lost = T.shorn(base.can).length;
  if (lost) out.push(`fire flow at ${lost} blocks`);
  if (T.tanks.length && T.hoursStored(rest, low) < T.h0 - 1e-6) out.push('reserve hours');
  if (r.home > base.r.home + 0.05 || r.o72 > base.r.o72 + 0.002) out.push('water age');
  if (T.tanks.some((t, j) => !rest.has(t) && Math.min(1440, r.tk[j]) > Math.max(72, base.r.tk[j] * slack + 1)))
    out.push('a tank goes stale');
  return out;
}
