// How much does the reading of the tanks matter? The page counts a tank's working band and a tenth of the depth below it.
// Here the whole column counts as water, down to the ground, as EPANET does with the published files. Usage: node tools/tanks.mjs [names]
import { NAMES, load, read, put } from './common.mjs';

for (const name of process.argv.slice(2).length ? process.argv.slice(2) : NAMES) {
  const o = read(name),
    L = o.lv.find((l) => l.left === 0.5),
    say = [];
  for (const below of [0.1, 1]) {
    const T = await load(name, { below }),
      age = (left, groups) => {
        put(T, o.order, left, groups);
        return T.run(true, 4).r.home.toFixed(0);
      };
    say.push(`${age(0.5, [])} h to ${age(0.5, L.groups)} h (full town ${age(1, [])} h)`);
  }
  console.log(`${name}: ${say[0]} as on the page, ${say[1]} with the whole column`);
}
