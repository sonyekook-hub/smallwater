// Repeats the half-empty results with a newer engine release.
// Usage: node tools/engines.mjs [names]
import { NAMES, load, read, put } from './common.mjs';

for (const name of process.argv.slice(2).length ? process.argv.slice(2) : NAMES) {
  const o = read(name),
    L = o.lv.find((l) => l.left === 0.5),
    out = [];
  for (const engine of ['epanet-2.2', 'epanet-2.3.5']) {
    const T = await load(name, {}, engine);
    put(T, o.order, 0.5);
    const a = T.run(true, 4).r;
    put(T, o.order, 0.5, L.groups);
    const b = T.run(true, 4).r;
    out.push(`${engine}: ${a.home.toFixed(1)} h open, ${b.home.toFixed(1)} h resting`);
  }
  console.log(name, '|', out.join(' | '));
}
