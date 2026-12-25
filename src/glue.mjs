// Worker glue: keeps the page responsive while EPANET runs.
const wasmBytes = Uint8Array.from(atob(WASM_B64), (c) => c.charCodeAt(0));
const quiet = { print: () => {}, printErr: () => {}, locateFile: () => 'epanet.wasm' };
const makeTown = async (text, step = 900) => {
  const M = await EpanetEngine({ wasmBinary: wasmBytes, ...quiet });
  const T = new Town(M, text, { qstep: step });
  T.homeSet = new Set(T.homes);
  return T;
};
const sum = (r) => ({
  home: r.home,
  o72: r.o72,
  pmin: r.pmin,
  low: r.low,
  rest: r.rest,
  restkm: r.restkm,
  n: r.n,
  tk: r.tk.map((v) => Math.round(v)),
});
// A town with its empty blocks, closed pipes and lowered tanks
const planned = async (d) => {
  const T = await makeTown(d.inp, d.step),
    c = new Uint8Array(T.L + 1);
  T.setVac(new Set(d.vac));
  for (const g of d.groups) for (const l of g.p) c[l] = 1;
  T.setClosed(c);
  T.setTrim(new Set(d.groups.filter((g) => g.k === 'trim').map((g) => g.t)));
  return T;
};
let own = null;
onmessage = async ({ data: d }) => {
  try {
    if (d.cmd === 'check') {
      const t0 = performance.now(),
        T = await planned(d);
      let told = 0,
        n = 0;
      T.tick = () => {
        n++;
        if (performance.now() - told < 400) return;
        told = performance.now();
        postMessage({ cmd: 'hydrant', n });
      };
      const o = T.run(true, 4);
      // Fire flow: what each block can supply for two hours with every pipe open, and at how many blocks it still can
      const now = Uint8Array.from(T.closed),
        low = T.trim,
        start = T.start;
      T.setClosed(new Uint8Array(T.L + 1));
      T.setTrim(new Set());
      T.start = null;
      T.run(true, 4);
      T.hot();
      const can = T.able(),
        had = Object.keys(can).length;
      T.setClosed(now);
      T.setTrim(low);
      T.start = start;
      T.hot();
      postMessage({
        cmd: 'check',
        r: sum(o.r),
        fire: [had - T.shorn(can).length, had],
        ms: performance.now() - t0,
        L: T.L,
      });
    }
    if (d.cmd === 'save') {
      // Saved after a full run, so tank levels and tank ages are the settled ones: one more ten-day run in any EPANET gives the numbers of the page
      const T = await planned(d);
      T.run(true, 4);
      const c = T.M._EN_saveinpfile(T.e.P, T.e.text('plan.inp'));
      if (c > 100) throw new Error('EPANET ' + c);
      postMessage({ cmd: 'save', text: T.M.FS.readFile('plan.inp', { encoding: 'utf8' }) });
    }
    if (d.cmd === 'open') {
      const T = await makeTown(d.inp);
      if (!T.homes.length) throw new Error('No block in this file uses water.');
      const full = T.run(true, 4),
        R = rng(3),
        o = [...T.homes];
      for (let i = o.length - 1; i > 0; i--) {
        const j = Math.floor(R() * (i + 1));
        [o[i], o[j]] = [o[j], o[i]];
      }
      own = { T, order: o, h0: T.hoursStored(new Set()) };
      postMessage({
        cmd: 'open',
        geo: { x: T.x, y: T.y, a: T.a, b: T.b, len: T.len, dia: T.dia, lt: T.lt },
        km: T.tot / 1000,
        tanks: T.tanks,
        res: T.res,
        lid: T.lid,
        nid: Object.fromEntries(T.tanks.map((t) => [t, T.id[t]])),
        cut: T.breaks(new Uint8Array(T.L + 1)).worst,
        h0: T.tanks.length ? own.h0 : 0,
        shut: Array.from(T.st0).flatMap((v, l) => (l && T.lt[l] === 1 && !v ? [l] : [])),
        order: o,
        full: sum(full.r),
        fA: full.a,
        fQ: full.fs,
      });
    }
    if (d.cmd === 'search') {
      const { T, order, h0 } = own;
      T.setVac(new Set(order.slice(0, Math.round(order.length * (1 - d.left)))));
      T.setClosed(new Uint8Array(T.L + 1));
      T.setTrim(new Set());
      T.start = null;
      const non = T.run(true, 4),
        it = T.search([], non.r, { maxEval: d.maxEval, h0 });
      let z,
        t = 0;
      do {
        z = it.next();
        if (!z.done && performance.now() - t > 250) {
          t = performance.now();
          postMessage({ cmd: 'progress', n: z.value.n, of: d.maxEval, rest: z.value.cur.rest, home: z.value.cur.home });
        }
      } while (!z.done);
      const o = z.value;
      postMessage({
        cmd: 'search',
        left: d.left,
        n: sum(non.r),
        r: sum(o.after.r),
        nA: non.a,
        nQ: non.fs,
        rA: o.after.a,
        rQ: o.after.fs,
        g: o.groups.map((g) => ({ k: g.k, t: g.t, p: g.p, h: g.r && g.r.home })),
        hours: o.hours,
        hn: T.hoursStored(new Set()),
        fire0: o.fire0[0],
        fire1: o.fire0[1],
        lost: o.lost,
        cut: T.breaks(o.closed).worst,
        cut0: T.breaks(new Uint8Array(T.L + 1)).worst,
        evals: o.evals,
      });
    }
  } catch (e) {
    postMessage({ cmd: 'error', from: d.cmd, msg: String((e && e.message) || e) });
  }
};
