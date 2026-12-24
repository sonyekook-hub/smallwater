// The obvious shortcut, for comparison: keep the shortest route to every lived-in block and tank, close the rest.
// Usage: node tools/shortcut.mjs [names]
import { FIRE } from '../src/core.mjs';
import { NAMES, load, shuffle, put, baseline, broken } from './common.mjs';

for (const name of process.argv.slice(2).length ? process.argv.slice(2) : NAMES) {
  const T = await load(name),
    order = shuffle(T.homes),
    base = baseline(T, order, 0.5),
    occ = T.homes.filter((i) => !T.vac[i]);
  const g = T.adj(new Uint8Array(T.L + 1)),
    dist = new Float64Array(T.N + 1).fill(Infinity),
    via = new Int32Array(T.N + 1),
    heap = [];
  const push = (v, d) => {
    heap.push([d, v]);
    heap.sort((a, b) => b[0] - a[0]);
  };
  for (const r of T.res) {
    dist[r] = 0;
    push(r, 0);
  }
  while (heap.length) {
    const [d, v] = heap.pop();
    if (d > dist[v]) continue;
    for (const l of g[v]) {
      const u = T.other(l, v),
        w = d + (T.lt[l] <= 1 ? T.len[l] : 0.01);
      if (w < dist[u]) {
        dist[u] = w;
        via[u] = l;
        push(u, w);
      }
    }
  }
  const keep = new Uint8Array(T.L + 1);
  for (const h of [...occ, ...T.tanks]) {
    let v = h;
    while (via[v] && !keep[via[v]]) {
      keep[via[v]] = 1;
      v = T.other(via[v], v);
    }
  }
  const closed = new Uint8Array(T.L + 1);
  for (let l = 1; l <= T.L; l++) if (T.lt[l] === 1 && !keep[l]) closed[l] = 1;
  const groups = [{ k: 'loop', p: [...closed.keys()].filter((l) => closed[l]) }];
  put(T, order, 0.5, groups);
  const r = T.run(true, 4).r,
    G = T.fire(base.fire);
  console.log(
    `${name}: ${(r.rest * 100).toFixed(0)}% closed, water age ${base.r.home.toFixed(0)} to ${r.home.toFixed(0)} h. Fire flow lost at ${base.fire.filter((i) => G[i] < FIRE).length} of ${base.fire.length} blocks, pressure below 30 psi at ${r.weak} of ${occ.length}. Broken: ${broken(T, base, r, groups).join(', ') || 'nothing'}`,
  );
}
