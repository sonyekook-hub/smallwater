// Recomputes stored plans and checks all six promises. Also repeats the half-empty case over 40 days.
// Usage: node tools/check.mjs [names]
import { NAMES, load, read, put, baseline, broken, count } from './common.mjs';

for (const name of process.argv.slice(2).length ? process.argv.slice(2) : NAMES) {
  const o = read(name),
    T = await load(name);
  put(T, o.order, 1);
  console.log(`\n${name}: full town ${T.run(true, 4).r.home.toFixed(1)} h`);
  for (const L of o.lv) {
    const base = baseline(T, o.order, L.left),
      had = count(base.can);
    put(T, o.order, L.left, L.groups);
    const r = T.run(true, 4).r,
      bad = broken(T, base, r, L.groups);
    console.log(
      `  ${(L.left * 100).toFixed(0)}% lived in: ${base.r.home.toFixed(1)} h with every pipe open, ${r.home.toFixed(1)} h with ${(r.rest * 100).toFixed(0)}% of pipe resting. Lowest pressure ${r.pmin.toFixed(0)} psi, For two hours 500 gpm at ${had[0]} blocks and 250 at ${had[1]} more, before and after. ${bad.length ? 'BROKEN: ' + bad.join(', ') : 'All six promises hold.'}`,
    );
  }
  const L = o.lv.find((l) => l.left === 0.5),
    U = await load(name, { hours: 960, last: 480 });
  put(U, o.order, 0.5);
  const a = U.run(true, 3).r;
  put(U, o.order, 0.5, L.groups);
  const b = U.run(true, 3).r;
  console.log(
    `  40-day run, half empty: ${a.home.toFixed(1)} h with every pipe open, ${b.home.toFixed(1)} h with pipes resting`,
  );
}
