// Orders the closures of the half-empty plan so that a crew can stop after any step with all six promises kept.
// Usage: node tools/order.mjs [names]
import { NAMES, load, read, write, put, baseline, broken } from './common.mjs';

for (const name of process.argv.slice(2).length ? process.argv.slice(2) : NAMES) {
  const o = read(name),
    L = o.lv.find((l) => l.left === 0.5);
  if (!L.groups.length) {
    console.log(name, 'has no plan');
    continue;
  }
  const T = await load(name),
    base = baseline(T, o.order, 0.5);
  const test = (groups) => {
    put(T, o.order, 0.5, groups);
    return broken(T, base, T.run(true).r, groups).length;
  };
  const done = [],
    together = [];
  let left = [...L.groups];
  for (let pass = 0; left.length && pass < 9; pass++) {
    const later = [],
      before = done.length;
    for (const g of left) (test([...done, g]) ? later : done).push(g);
    left = later;
    if (done.length > before || !left.length) continue;
    // Nothing works alone: look for the shortest set that must be closed together, tanks first.
    const tank = (g) => g.k === 'tank' || g.k === 'trim',
      queue = [...left.filter(tank), ...left.filter((g) => !tank(g))];
    const k = [2, 3, 4, 6, 9, 13, 19, 28, 42, 63, 94, 140, 210].find(
      (k) => k <= queue.length && !test([...done, ...queue.slice(0, k)]),
    );
    if (!k) break;
    queue.slice(1, k).forEach((g) => (g.with = 1));
    done.push(...queue.slice(0, k));
    left = queue.slice(k);
    together.push(k);
  }
  L.groups = [...done, ...left];
  L.safe = left.length ? 0 : 1;
  L.tiedSets = together;
  write(name, o);
  console.log(
    `${name}: ${done.length} of ${done.length + left.length} closures are safe to stop after${together.length ? `, with sets of ${together.join(' and ')} closed together` : ''}`,
  );
}
