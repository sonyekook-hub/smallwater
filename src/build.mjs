import fs from 'fs';
import zlib from 'zlib';
import { Town } from './core.mjs';
const ROOT = new URL('../', import.meta.url).pathname;
const E = ROOT + 'vendor/epanet-2.2/',
  mk = (await import(E + '_engine.mjs')).default,
  wasm = fs.readFileSync(E + 'EpanetEngine.wasm');
const META = {
  ky2: ['Kentucky system 2', '5,010 customers, 3 tanks, a street grid', 5010],
  ky4: ['Kentucky system 4', '9,020 customers, 4 tanks, long loops', 9020],
  ky5: ['Kentucky system 5', '2,579 customers, 3 tanks, 9 pumps', 2579],
  ky6: ['Kentucky system 6', '2,850 customers, 3 tanks', 2850],
  ky7: ['Kentucky system 7', '3,479 customers, 3 tanks', 3479],
  ky8: ['Kentucky system 8', '11,712 customers, 5 tanks. One pump in the file can never start', 11712],
  'L-TOWN': [
    'L-Town',
    'test network built for a 2020 leak contest, 1 tank',
    0,
    'Test network published for the BattLeDIM 2020 contest.',
  ],
  KL: [
    'KL network',
    'large published test network, no tanks',
    0,
    'Large published test network fed by gravity, no tanks.',
  ],
  Net3: [
    'EPANET example 3',
    'two sources, 3 tanks, sample file of the US EPA',
    0,
    'Sample network that comes with EPANET. Two sources, 3 tanks.',
  ],
};
const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64'),
  u16 = (a) => b64(Uint16Array.from(a)),
  u8 = (a) => b64(Uint8Array.from(a, (v) => Math.max(0, Math.min(255, Math.round(v))))),
  i16 = (a) => b64(Int16Array.from(a, (v) => Math.max(-32767, Math.min(32767, Math.round(v * 50)))));
const rr = (r) => ({
  home: +r.home.toFixed(3),
  o72: +r.o72.toFixed(4),
  pmin: +r.pmin.toFixed(3),
  rest: +r.rest.toFixed(4),
  tk: (r.tk || []).map((v) => Math.round(v)),
});
const nets = [];
const order = (process.argv[2] || 'ky2,ky4,ky5,ky6,ky7,ky8,L-TOWN,KL,Net3').split(',');
for (const id of order) {
  const f = `${ROOT}results/${id}.json`;
  if (!fs.existsSync(f)) {
    console.log('missing', id);
    continue;
  }
  const o = JSON.parse(fs.readFileSync(f));
  const inp = fs.readFileSync(`${ROOT}networks/${id}.inp`);
  const M = await mk({ wasmBinary: wasm, print: () => {}, printErr: () => {} }),
    T = new Town(M, inp);
  const xs = [...T.x].slice(1),
    ys = [...T.y].slice(1);
  const vx = [],
    vy = [],
    vo = [0, 0];
  const p = M._malloc(8),
    q = M._malloc(8);
  for (let l = 1; l <= T.L; l++) {
    M._EN_getvertexcount(T.e.P, l, p);
    const k = M.getValue(p, 'i32');
    for (let i = 1; i <= k; i++) {
      M._EN_getvertex(T.e.P, l, i, p, q);
      vx.push(M.getValue(p, 'double'));
      vy.push(M.getValue(q, 'double'));
    }
    vo.push(vx.length);
  }
  const X0 = Math.min(...xs, ...vx),
    Y0 = Math.min(...ys, ...vy),
    K = 65000 / Math.max(Math.max(...xs, ...vx) - X0, Math.max(...ys, ...vy) - Y0);
  const nx = (v) => Math.round((v - X0) * K),
    ny = (v) => Math.round((v - Y0) * K);
  const [name, sub, cust, note] = META[id],
    soft = id === 'ky5' ? 1 : 0;
  T.homeSet = new Set(T.homes);
  const hn = (left) => {
    T.setVac(new Set(o.order.slice(0, Math.round(o.order.length * (1 - left)))));
    const h = T.hoursStored(new Set());
    T.setVac(new Set());
    return +h.toFixed(3);
  };
  nets.push({
    id,
    step: o.qstep || 900,
    name,
    sub,
    cust,
    note,
    soft,
    fire: o.fire,
    fire1: o.fire1,
    cut: o.cut.worst,
    h0: T.tanks.length ? +o.h0.toFixed(3) : 0,
    km: +o.km.toFixed(2),
    full: rr(o.full),
    x: u16([0, ...xs.map(nx)]),
    y: u16([0, ...ys.map(ny)]),
    a: u16(T.a),
    b: u16(T.b),
    dia: u8([...T.dia].map((v) => v * 200)),
    pipe: u8([...T.lt].map((v, i) => (i && v <= 1 ? 1 : 0))),
    len: u16([...T.len].map((v) => Math.min(65535, Math.round(v)))),
    order: u16(o.order),
    fA: u8(o.fullA),
    fQ: i16(o.fullQ),
    vo: u16(vo),
    vx: u16(vx.map(nx)),
    vy: u16(vy.map(ny)),
    tanks: T.tanks,
    res: T.res,
    shut: [...T.st0].flatMap((v, l) => (l && T.lt[l] === 1 && !v ? [l] : [])),
    nid: Object.fromEntries(T.tanks.map((t) => [t, T.id[t]])),
    lid: T.lid.join('|'),
    lv: o.lv.map((l) => ({
      left: Math.round(l.left * 100),
      n: rr(l.nothing),
      r: rr(l.rest),
      nA: u8(l.nA),
      nQ: i16(l.nQ),
      rA: u8(l.rA),
      rQ: i16(l.rQ),
      g: l.groups.map((g) => ({ k: g.k, t: g.t, p: g.p })),
      hours: +l.hours.toFixed(3),
      hn: hn(l.left),
      evals: l.evals,
      fire0: l.fire0,
      fire1: l.fire1 || 0,
      ...(l.fire1 === undefined || l.draft ? { once: 1 } : {}),
      lost: l.lost,
      cut0: l.cut0.worst,
      cut: l.cut.worst,
      ...(l.safe ? { safe: 1 } : {}),
    })),
    inp: zlib.gzipSync(inp, { level: 9 }).toString('base64'),
  });
  console.log(id, o.lv.length, 'stages');
}
const gap = JSON.parse(fs.readFileSync(ROOT + 'src/gap.json'));
const texts = JSON.parse(fs.readFileSync(ROOT + 'src/texts.json'));
const data = JSON.stringify({ nets, gap, ...texts });
const eng = fs
    .readFileSync(E + '_engine.mjs', 'utf8')
    .replace(/export \{[^}]*\};?/, '')
    .replace(/import\.meta\.url/g, 'self.location.href'),
  strip = (s) => s.replace(/^import .*$/gm, '').replace(/^export (?=(function|class|const))/gm, '');
const worker = `const WASM_B64="${wasm.toString('base64')}";\n${eng}\n${strip(fs.readFileSync(ROOT + 'src/ep.mjs', 'utf8'))}\n${strip(fs.readFileSync(ROOT + 'src/core.mjs', 'utf8'))}\n${fs.readFileSync(ROOT + 'src/glue.mjs', 'utf8')}`;
if (/<\/script/i.test(worker + data)) throw new Error('data would close the script tag');
const F = ROOT + 'vendor/overpass/overpass-latin-';
const fonts = [400, 700, 800, 900]
  .map(
    (w) =>
      `@font-face{font-family:Overpass;font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${fs.readFileSync(F + w + '-normal.woff2').toString('base64')}) format("woff2")}`,
  )
  .join('');
let h = fs.readFileSync(ROOT + 'src/template.html', 'utf8');
const put = (k, v) => {
  h = h.split('/*' + k + '*/').join(v);
};
put('FONTS', fonts);
put('DATA', data);
put('WORKER', worker);
put('APP', fs.readFileSync(ROOT + 'src/app.js', 'utf8'));
fs.writeFileSync(ROOT + 'index.html', h);
console.log('index.html', (h.length / 1024).toFixed(0) + ' KB');
