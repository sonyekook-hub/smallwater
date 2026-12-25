// Looks for a better plan at one stage of shrinking, starting from the stored plan and from nothing.
// Usage: node tools/search.mjs ky5 [blocks left, default 0.5] [simulations, default 200]
import { load, read, write, put, round, baseline, broken } from './common.mjs';

const [name = 'ky5', left = '0.5', max = '200'] = process.argv.slice(2);
// The search takes 15-minute steps for speed. The result is recomputed at the end with the step stored for this network.
const o = read(name),
  T = await load(name, { qstep: 900 });
const L = o.lv.find((l) => l.left === +left),
  from = baseline(T, o.order, +left),
  value = (r, open) => 100 * r.rest + 100 * (1 - r.home / open.home);
let best = null;
for (const start of [L.groups, []]) {
  const it = T.search(
    start.map((g) => ({ k: g.k, t: g.t, p: g.p })),
    from.r,
    { maxEval: +max, h0: T.h0 },
  );
  let z;
  do {
    z = it.next();
    if (!z.done)
      process.stdout.write(
        `\r${z.value.n} simulations, ${(z.value.cur.rest * 100).toFixed(0)}% resting, ${z.value.cur.home.toFixed(1)} h   `,
      );
  } while (!z.done);
  const r = z.value.after.r;
  console.log(
    `\n${start.length ? 'from the stored plan' : 'from nothing'}: ${(r.rest * 100).toFixed(0)}% resting, ${from.r.home.toFixed(1)} h to ${r.home.toFixed(1)} h`,
  );
  if (!best || value(r, from.r) > value(best.after.r, from.r)) best = z.value;
}
const U = await load(name),
  base = baseline(U, o.order, +left);
put(U, o.order, +left, best.groups);
const after = U.run(true, 4),
  bad = broken(U, base, after.r, best.groups);
console.log(
  `Best: ${(after.r.rest * 100).toFixed(0)}% resting, ${base.r.home.toFixed(1)} h to ${after.r.home.toFixed(1)} h. ${bad.length ? 'BROKEN: ' + bad.join(', ') : 'All six promises hold.'}`,
);
if (!bad.length && value(after.r, base.r) > value(L.rest, L.nothing) + 0.5) {
  Object.assign(L, {
    nothing: base.r,
    rest: after.r,
    nA: round(base.a),
    nQ: round(base.fs),
    rA: round(after.a),
    rQ: round(after.fs),
    groups: best.groups.map((g) => ({ k: g.k, t: g.t, p: g.p })),
    hours: best.hours,
    fire0: best.fire0[0],
    fire1: best.fire0[1],
    lost: best.lost,
    cut0: U.breaks(new Uint8Array(U.L + 1)),
    cut: U.breaks(best.closed),
    safe: 0,
  });
  write(name, o);
  console.log('Stored. Now run tools/order.mjs and src/build.mjs.');
} else console.log('The stored plan is still the best one.');
