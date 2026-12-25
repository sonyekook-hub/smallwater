// Smallwater core: runs EPANET 2.2 (WASM) and searches for pipes a shrinking town can rest.
import { bind } from './ep.mjs';
const GPM = [448.831, 1, 694.444, 832.67, 226.286, 15.8503, 0.264172, 183.454, 4.40287, 0.183453, 15850.3];
export const PSI_M = 0.70307;
const CAP = 1440;
export const NORMAL = 30, // psi in everyday use: the least Kentucky allows at a customer's pipe (807 KAR 5:066)
  HIGH = 150, // psi, the most Kentucky allows there
  FIRE = 20, // psi while a hydrant is open, and the least anyone may be left with
  NEED = [500, 250], // gallons a minute for two hours: 500 wherever that is possible, else Kentucky's 250 (807 KAR 5:066)
  ABLE = 18, // psi: from here on a block counts as able with every pipe open. It then has to keep 20 psi, or what it had if that was less
  NEAR = 0.2, // psi: how exactly that is meant. It is 14 cm of water, the last digit of a model like this. The search uses half of it, so that another build of the engine agrees
  STEP = 600; // seconds: the time step of the fire test. With half an hour the lowest pressure can be missed by 0.4 psi
export function rng(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export class Town {
  constructor(M, inp, { hours = 240, qstep = 900, last = 144, below = 0.1 } = {}) {
    this.M = M;
    this.h = hours * 3600;
    this.last = last * 3600;
    const e = (this.e = bind(M));
    e.open(inp);
    const N = (this.N = e.count(0)),
      L = (this.L = e.count(2));
    const p = M._malloc(8);
    M._EN_getflowunits(e.P, p);
    this.fu = M.getValue(p, 'i32');
    this.gpm = GPM[this.fu] || 1;
    this.si = this.fu >= 5;
    this.psi = this.si ? 1 / PSI_M : 1;
    this.lm = this.si ? 1 : 0.3048;
    this.dm = this.si ? 0.001 : 0.0254;
    this.repeatClock(e);
    e.time(0, this.h);
    e.time(1, 3600);
    e.time(2, qstep);
    e.time(5, 3600);
    e.time(6, 0);
    e.qual();
    if (qstep < 900) M._EN_setoption(e.P, 2, 1); // short steps: merge neighbouring water whose age differs by less than an hour
    this.type = new Int8Array(N + 1);
    this.id = [''];
    this.base = new Float64Array(N + 1);
    this.tanks = [];
    this.res = [];
    this.x = new Float64Array(N + 1);
    this.y = new Float64Array(N + 1);
    this.cats = [0];
    for (let i = 1; i <= N; i++) {
      this.type[i] = e.nodeType(i);
      this.id.push(e.nodeId(i));
      M._EN_getcoord(e.P, i, p, this._q || (this._q = M._malloc(8)));
      this.x[i] = M.getValue(p, 'double');
      this.y[i] = M.getValue(this._q, 'double');
      if (this.type[i] === 0) {
        M._EN_getnumdemands(e.P, i, p);
        const k = M.getValue(p, 'i32'),
          c = [];
        for (let j = 1; j <= k; j++) {
          M._EN_getbasedemand(e.P, i, j, p);
          c.push(M.getValue(p, 'double'));
        }
        this.cats.push(c);
        this.base[i] = c.reduce((a, b) => a + b, 0);
      } else this.cats.push([]);
      if (this.type[i] === 1) this.res.push(i);
      if (this.type[i] === 2) this.tanks.push(i);
    }
    this.lt = new Int8Array(L + 1);
    this.lid = [''];
    this.a = new Int32Array(L + 1);
    this.b = new Int32Array(L + 1);
    this.len = new Float64Array(L + 1);
    this.dia = new Float64Array(L + 1);
    this.st0 = new Int8Array(L + 1);
    for (let l = 1; l <= L; l++) {
      this.lt[l] = e.linkType(l);
      this.lid.push(e.linkId(l));
      const [u, v] = e.linkNodes(l);
      this.a[l] = u;
      this.b[l] = v;
      if (this.lt[l] === 1 || this.lt[l] === 0) {
        this.len[l] = e.lv(l, 1) * this.lm;
        this.dia[l] = e.lv(l, 0) * this.dm;
      }
      this.st0[l] = e.lv(l, 4) > 0 ? 1 : 0;
    }
    this.pipe = (l) => this.lt[l] === 1;
    this.tot = 0;
    this.npipe = 0;
    for (let l = 1; l <= L; l++)
      if (this.lt[l] <= 1) {
        this.tot += this.len[l];
        this.npipe++;
      }
    // Elevated tanks: count only the water inside the operating band (published files often start the tank at ground level)
    this.vol = {};
    this.td = {};
    this.trim = new Set();
    for (const t of this.tanks) {
      const mn = e.nv(t, 20),
        mx = e.nv(t, 21),
        d = e.nv(t, 17),
        cv = e.nv(t, 19),
        lv = e.nv(t, 8),
        el = e.nv(t, 0);
      const ar = (Math.PI / 4) * d * d;
      this.vol[t] = ar * (mx - mn) * (this.si ? 1 : 0.0283168);
      const z = (1 - below) * mn;
      if (!cv && z > (this.si ? 0.3 : 1)) {
        const q = M._malloc(1);
        M.setValue(q, 0, 'i8');
        const c = M._EN_settankdata(
          e.P,
          t,
          el + z,
          lv - z,
          mn - z,
          mx - z,
          d,
          ar * (mn - z),
          q,
        ); /* 2.2 needs an explicit minimum volume here */
        e.snv(t, 0, el + z); // EPANET 2.2 reads the height above as feet, even in a metric file
        if (c > 100) this.tankWarn = c;
        else this.td[t] = { el: el + z, lv: lv - z, mn: mn - z, mx: mx - z, d, ar };
      } else if (!cv) this.td[t] = { el, lv, mn, mx, d, ar };
    }
    this.ctlTank = new Set(); // tanks whose level switches a pump
    this.steered = new Set(); // links that controls or rules open and shut: never touched, and never taken for closed
    const nc = e.count(5);
    const g = [1, 2, 3, 4, 5].map(() => M._malloc(8));
    for (let c = 1; c <= nc; c++) {
      if (M._EN_getcontrol(e.P, c, g[0], g[1], g[2], g[3], g[4]) === 0) {
        const n = M.getValue(g[3], 'i32');
        if (n > 0) this.ctlTank.add(n);
        this.steered.add(M.getValue(g[1], 'i32'));
      }
    }
    for (let r = 1; r <= e.count(6); r++) {
      M._EN_getrule(e.P, r, g[0], g[1], g[2], g[3]);
      const then = M.getValue(g[1], 'i32'),
        other = M.getValue(g[2], 'i32');
      for (let k = 1; k <= then; k++)
        if (!M._EN_getthenaction(e.P, r, k, g[0], g[3], g[4])) this.steered.add(M.getValue(g[0], 'i32'));
      for (let k = 1; k <= other; k++)
        if (!M._EN_getelseaction(e.P, r, k, g[0], g[3], g[4])) this.steered.add(M.getValue(g[0], 'i32'));
    }
    this.homes = [];
    for (let i = 1; i <= N; i++) if (this.type[i] === 0 && this.base[i] * this.gpm > 1e-3) this.homes.push(i);
    this.vac = new Uint8Array(N + 1);
    this.closed = new Uint8Array(L + 1);
    this.f = bind(M);
    this.f.open(inp);
    this.hydrants();
    this.f.openH();
    this.evals = 0;
  }
  // EPANET obeys "AT TIME 25" once. If the file's timetable is shorter than the run, repeat it.
  repeatClock(e) {
    const M = this.M,
      g = [1, 2, 3, 4, 5].map(() => M._malloc(8));
    M._EN_gettimeparam(e.P, 0, g[0]);
    const span = M.getValue(g[0], 'i32');
    if (span < 86400) return;
    this.span = span;
    for (let c = 1, n = e.count(5); c <= n; c++) {
      if (M._EN_getcontrol(e.P, c, ...g) || M.getValue(g[0], 'i32') !== 2) continue;
      const link = M.getValue(g[1], 'i32'),
        set = M.getValue(g[2], 'double'),
        at = M.getValue(g[4], 'double');
      for (let t = at + span; t < this.h; t += span) M._EN_addcontrol(e.P, 2, link, set, 0, t, g[0]);
    }
  }
  // Fire flow is tested in a second copy of the town that runs for two hours from the busiest hour of the file's own demand patterns on.
  // The hydrant gets a demand entry and a constant pattern of its own. Added to the homes' demand it would be scaled by the hour: 500 gallons a
  // minute become 165 at midnight in the Kentucky files. Without a pattern, EPANET 2.3 would apply the file's default pattern to it.
  hydrants() {
    const M = this.M,
      P = this.f.P,
      p = M._malloc(8),
      g = [1, 2, 3, 4, 5].map(() => M._malloc(8)),
      F = [[1]],
      use = new Map(),
      time = (k) => (M._EN_gettimeparam(P, k, p), M.getValue(p, 'i32'));
    for (let k = 1; k <= this.f.count(3); k++) {
      M._EN_getpatternlen(P, k, p);
      F.push(
        Array.from({ length: M.getValue(p, 'i32') }, (_, j) => {
          M._EN_getpatternvalue(P, k, j + 1, p);
          return M.getValue(p, 'double');
        }),
      );
    }
    const usual = M._EN_getoption(P, 23, p) ? 0 : M.getValue(p, 'double'); // the default pattern, which only EPANET 2.3 keeps apart
    for (const i of this.homes)
      this.cats[i].forEach((d, j) => {
        M._EN_getdemandpattern(P, i, j + 1, p);
        const k = M.getValue(p, 'i32') || usual;
        use.set(k, (use.get(k) || 0) + d);
      });
    let top = -1,
      busy = 0;
    for (let t = 0; t < Math.max(...F.map((f) => f.length)); t++) {
      let s = 0;
      for (const [k, d] of use) s += d * F[k][t % F[k].length];
      if (s > top * (1 + 1e-9)) {
        top = s;
        busy = t;
      }
    }
    this.busy = busy * time(3); // seconds into the patterns
    this.pat0 = time(4);
    this.clock0 = time(10); // time of day at which the file's run starts
    this.f.time(0, 7200);
    this.f.time(1, STEP);
    this.f.time(4, this.busy);
    M._EN_getoption(P, 4, p);
    this.dmult = M.getValue(p, 'double') || 1;
    // L-Town's file accepts a rough solution of the flows. With a hydrant open that can be several psi off, so the fire test always solves finely.
    M._EN_getoption(P, 1, p);
    if (M.getValue(p, 'double') > 1e-4) M._EN_setoption(P, 1, 1e-4);
    this.slot = new Int32Array(this.N + 1);
    const steady = this.f.text('hydrant500'),
      none = this.f.text('');
    M._EN_addpattern(P, steady); // a new pattern is a constant 1
    for (const i of this.homes) {
      M._EN_adddemand(P, i, 0, steady, none);
      M._EN_getnumdemands(P, i, p);
      this.slot[i] = M.getValue(p, 'i32');
    }
    this.pumps = [];
    for (let l = 1; l <= this.L; l++)
      if (this.lt[l] === 2 || (this.lt[l] === 1 && this.steered.has(l))) this.pumps.push(l);
    this.speed = new Map(this.pumps.filter((l) => this.lt[l] === 2).map((l) => [l, this.f.lv(l, 5)]));
    this.f0 = Object.fromEntries(
      this.tanks.map((t) => [t, { el: this.f.nv(t, 0), lo: this.f.nv(t, 20), hi: this.f.nv(t, 21) }]),
    );
    // Links that a tank level switches, and where they stand after the tank has filled: a pump is off then
    this.filled = new Map();
    for (let c = 1, n = this.f.count(5); c <= n; c++) {
      if (M._EN_getcontrol(P, c, ...g) || M.getValue(g[0], 'i32') !== 1) continue;
      this.filled.set(M.getValue(g[1], 'i32'), M.getValue(g[2], 'double') > 0 ? 1 : 0);
    }
    // Controls that act at a time of the run ("AT TIME 25") or of the day have to be moved to the two hours of the fire. Rules are left alone.
    this.timed = [];
    for (let c = 1, n = this.f.count(5); c <= n; c++) {
      if (M._EN_getcontrol(P, c, ...g) || M.getValue(g[0], 'i32') < 2) continue;
      const daily = M.getValue(g[0], 'i32') === 3;
      this.timed.push([c, daily, M.getValue(g[1], 'i32'), M.getValue(g[2], 'double'), M.getValue(g[4], 'double')]);
    }
  }
  // Sets the start of the fire test: the busiest hour of the settled everyday run, every tank as low as it gets at that hour on any of the last six
  // days, and pumps that a tank level switches are off. Call it after run(true) for the same closures.
  hot() {
    const e = this.e,
      f = this.f,
      M = this.M,
      day = 86400;
    this.tanks.forEach((t, j) => this.level(t, this.start.lv[j]));
    let best = null;
    try {
      e.openH();
      e.initH(0);
      for (;;) {
        const t = e.runH();
        if (t >= this.h - this.last && (t + this.pat0) % day === this.busy % day) {
          const head = this.tanks.map((x) => e.nv(x, 10));
          best = {
            t,
            head: best ? best.head.map((h, j) => Math.min(h, head[j])) : head,
            on: this.pumps.map((l) => (this.filled.has(l) ? this.filled.get(l) : e.lv(l, 11) > 0 ? 1 : 0)),
          };
        }
        if (e.nextH() <= 0) break;
      }
    } catch (x) {
      best = null;
    }
    e.closeH();
    this.ready = !!best;
    if (!best) return; // a town that cannot run every day has no fire flow either
    this.tanks.forEach((t, j) => {
      const { el, lo, hi } = this.f0[t],
        d = this.td[t],
        top = d && this.trim.has(t) ? d.el + d.mn + (d.mx - d.mn) / 2 - el : hi;
      f.snv(t, 8, lo + 1e-3); // EPANET refuses a highest level below the present one
      f.snv(t, 21, top);
      const lv = best.head[j] - el; // a tank that is full then starts full: a hair below the brim it would draw water for a second and spoil the test
      f.snv(t, 8, lv > top - (this.si ? 0.003 : 0.01) ? top : Math.max(lo + 1e-3, lv));
    });
    this.pumps.forEach((l, j) => {
      f.slv(l, 4, best.on[j]);
      if (best.on[j] && this.speed.get(l) > 0 && this.speed.get(l) !== 1) f.slv(l, 5, this.speed.get(l));
    });
    for (const [c, daily, link, set, at] of this.timed) {
      // the next time after the fire has started; the timetable of the file repeats
      const w = daily ? at - ((this.clock0 + best.t) % day) : at - (this.span ? best.t % this.span : best.t),
        turn = daily ? day : this.span || 0;
      M._EN_setcontrol(f.P, c, 2, link, set, 0, w >= 0 ? w : w + turn > 0 ? w + turn : 1e9);
    }
  }
  setVac(set) {
    const M = this.M;
    for (const i of this.homes) {
      const v = set.has(i) ? 1 : 0;
      if (v !== this.vac[i]) {
        this.vac[i] = v;
        this.cats[i].forEach((d, j) => {
          M._EN_setbasedemand(this.e.P, i, j + 1, v ? 0 : d);
          M._EN_setbasedemand(this.f.P, i, j + 1, v ? 0 : d);
        });
      }
    }
  }
  setClosed(c) {
    for (let l = 1; l <= this.L; l++)
      if (c[l] !== this.closed[l]) {
        this.closed[l] = c[l];
        if (this.lt[l] === 1) {
          this.e.slv(l, 4, c[l] ? 0 : this.st0[l]);
          this.f.slv(l, 4, c[l] ? 0 : this.st0[l]);
        }
      }
  }
  // Fill a tank only to the middle of its band (what an altitude valve does)
  setTrim(set) {
    for (const t of this.tanks) {
      const d = this.td[t];
      if (!d || set.has(t) === this.trim.has(t)) continue;
      const mx = set.has(t) ? d.mn + (d.mx - d.mn) / 2 : d.mx,
        q = this.M._malloc(1);
      this.M.setValue(q, 0, 'i8');
      const lv = Math.min(d.lv, mx - (mx - d.mn) * 0.1);
      this.M._EN_settankdata(this.e.P, t, d.el, lv, d.mn, mx, d.d, Math.max(d.ar * d.mn, 1e-3), q);
      this.e.snv(t, 0, d.el);
    }
    this.trim = new Set(set);
  }
  // One simulation, started from a settled town. Tanks can take months to settle, so a full run repeats the ten days until every tank
  // starts and ends at the same level, and starts its water at the age it would settle to: age of the water coming in + volume / inflow
  // (exact for the outflow of a mixed tank). Stagnant tanks are capped at 60 days. Quick runs reuse the settled start of the last full run.
  level(t, v) {
    const d = this.td[t];
    if (!d) return;
    const mx = this.trim.has(t) ? d.mn + (d.mx - d.mn) / 2 : d.mx;
    this.M._EN_setnodevalue(this.e.P, t, 8, Math.max(d.mn + 0.001, Math.min(mx - 0.001, v)));
  }
  run(full, passes = full ? 3 : 1) {
    const e = this.e,
      M = this.M,
      N = this.N,
      L = this.L,
      t0 = this.h - this.last,
      occ = this.homes.filter((i) => !this.vac[i]),
      nt = this.tanks.length;
    this.evals++;
    if (!this.tl)
      this.tl = this.tanks.map((t) => {
        const o = [];
        for (let l = 1; l <= L; l++) {
          if (this.b[l] === t) o.push([l, 1, this.a[l]]);
          else if (this.a[l] === t) o.push([l, -1, this.b[l]]);
        }
        return o;
      });
    if (!this.start)
      this.start = { lv: this.tanks.map((t) => (this.td[t] ? this.td[t].lv : 0)), ain: this.tanks.map(() => 0) };
    const into = (j) => {
      let q = 0;
      for (const [l, s] of this.tl[j]) q += Math.max(0, s * e.lv(l, 8));
      return q * this.gpm * 0.2271247;
    };
    let pm,
      px,
      fl,
      fs,
      tv,
      tq,
      th,
      m,
      tw,
      lv = this.start.lv;
    for (let it = 0, K = full && passes > 1 ? 5 : 1; it < K; it++) {
      this.tanks.forEach((t, j) => this.level(t, lv[j]));
      pm = new Float64Array(N + 1).fill(1e9);
      px = new Float64Array(N + 1);
      fl = new Float64Array(L + 1);
      fs = new Float64Array(L + 1);
      tv = new Float64Array(nt);
      tq = new Float64Array(nt);
      th = new Float64Array(nt);
      m = 0;
      tw = 0;
      let end = null;
      e.openH();
      this.phase = 'H';
      e.initH(1);
      for (;;) {
        const t = e.runH();
        if (t >= t0 && t % 3600 === 0) {
          for (const i of occ) {
            const v = e.nv(i, 11);
            if (v < pm[i]) pm[i] = v;
            if (v > px[i]) px[i] = v;
          }
          if (full) {
            for (let l = 1; l <= L; l++) {
              const q = e.lv(l, 8);
              fl[l] += Math.abs(q);
              fs[l] += q;
            }
            m++;
          }
        }
        const st =
          t >= t0 ? this.tanks.map((x, j) => [e.nv(x, 24) * (this.si ? 1 : 0.0283168), into(j), e.nv(x, 10)]) : null;
        end = this.tanks.map((x) => e.nv(x, 10) - e.nv(x, 0));
        const dt = e.nextH();
        if (dt <= 0) break;
        if (st) {
          tw += dt;
          st.forEach((z, j) => {
            tv[j] += z[0] * dt;
            tq[j] += z[1] * dt;
            th[j] += z[2] * dt;
          });
        }
      }
      e.closeH();
      if (
        it === K - 1 ||
        !nt ||
        end.every((v, j) => !this.td[this.tanks[j]] || Math.abs(v - lv[j]) < (this.si ? 0.05 : 0.15))
      )
        break;
      lv = end;
    }
    let ain = this.start.ain,
      a,
      tk,
      k,
      hist = [ain];
    const all = full ? Array.from({ length: N }, (_, i) => i + 1) : occ;
    let used = ain;
    for (let ps = 0; ps < passes; ps++) {
      used = ain;
      this.tanks.forEach((x, j) => {
        const q = tq[j] / tw,
          v = tv[j] / tw;
        M._EN_setnodevalue(e.P, x, 4, Math.min(CAP, q > 1e-6 ? v / q + ain[j] : CAP));
      });
      a = new Float64Array(N + 1);
      tk = new Float64Array(nt);
      k = 0;
      const an = new Float64Array(nt),
        ad = new Float64Array(nt),
        sum = ps === passes - 1;
      e.openQ();
      this.phase = 'Q';
      e.initQ(0);
      for (;;) {
        const t = e.runQ();
        if (t >= t0 && t % 7200 === 0) {
          if (sum) for (const i of all) a[i] += e.nv(i, 12);
          this.tanks.forEach((v, j) => {
            tk[j] += e.nv(v, 12);
            for (const [l, s, u] of this.tl[j]) {
              const q = Math.max(0, s * e.lv(l, 8));
              an[j] += q * e.nv(u, 12);
              ad[j] += q;
            }
          });
          k++;
        }
        if (e.nextQ() <= 0) break;
      }
      e.closeQ();
      ain = ain.map((v, j) => (ad[j] > 1e-9 ? an[j] / ad[j] : v));
      hist.push(ain);
      // Tanks feed tanks, so the incoming age settles slowly. The map is linear: jump ahead along its main mode (Aitken).
      if (hist.length >= 3 && ps < passes - 1) {
        const [p, q, r] = hist.slice(-3);
        let nu = 0,
          de = 0;
        q.forEach((v, j) => {
          nu += (r[j] - v) * (v - p[j]);
          de += (v - p[j]) ** 2;
        });
        const g = de > 1e-6 ? Math.max(0, Math.min(0.95, nu / de)) : 0;
        ain = r.map((v, j) => Math.max(0, v + (g / (1 - g)) * (v - q[j])));
        hist = [ain];
      }
    }
    this.tv = tv.map((v) => v / tw);
    this.tq = tq.map((v) => v / tw);
    if (full) this.start = { lv, ain };
    for (const i of all) a[i] /= k;
    let s = 0,
      w = 0,
      h = 0,
      o72 = 0,
      low = 0,
      weak = 0,
      high = 0,
      mn = 1e9,
      mx = 0;
    const v = [];
    for (const i of occ) {
      s += a[i] * this.base[i];
      w += this.base[i];
      h += a[i];
      if (a[i] > 72) o72++;
      const p = pm[i] * this.psi;
      if (p < 20) low++;
      if (this.owed && p < this.owed[i] - 0.05) weak++;
      if (p < mn) mn = p;
      const top = px[i] * this.psi;
      if (this.roof && top > this.roof[i] + 0.05) high++;
      if (top > mx) mx = top;
      v.push(a[i]);
    }
    v.sort((x, y) => x - y);
    let rl = 0;
    for (let l = 1; l <= L; l++) if (this.closed[l]) rl += this.len[l];
    const r = {
      age: s / w,
      home: h / occ.length,
      med: v[v.length >> 1],
      p90: v[Math.floor(v.length * 0.9)],
      o72: o72 / occ.length,
      pmin: mn,
      pmax: mx,
      low,
      weak,
      high,
      rest: rl / this.tot,
      restkm: rl / 1000,
      n: occ.length,
      tk: Array.from(tk, (v) => v / k),
    };
    if (full) {
      for (let l = 1; l <= L; l++) {
        fl[l] *= (this.gpm / m) * 0.0630902;
        fs[l] *= (this.gpm / m) * 0.0630902;
      }
    }
    return { r, a, pm, px, fl, fs, used: { lv, ain: used } };
  }
  // The pressure each block is owed: 30 psi if it had that with every pipe open, 20 if it had less, or what it had. And no more than 150 psi, or what
  // it had if that was more (within 1%). Call with the run of that state.
  owe(o) {
    this.owed = o.pm.map((v) => {
      const p = v * this.psi;
      return p >= NORMAL ? NORMAL : p >= FIRE ? FIRE : p - 1;
    });
    this.roof = o.px.map((v) => Math.max(HIGH, v * this.psi + Math.max(1, 0.01 * v * this.psi)));
    return o;
  }
  // Opens one hydrant at a time for two hours. Returns the lowest pressure in that time at the hydrant or at any other lived-in block that keeps
  // 20 psi without the fire. Tanks, pumps and clock are those that hot() has set. With `least`, a function of the block, it stops at the first
  // hydrant that leaves less than that.
  fire(js, need = NEED[0], least = null) {
    const f = this.f,
      M = this.M,
      o = {},
      none = () => Object.fromEntries(js.map((i) => [i, -999]));
    if (!this.ready) return none();
    const two = (watch, stop = -1e9) => {
      const low = new Float64Array(watch.length).fill(1e9);
      f.initH(0);
      for (;;) {
        f.runH();
        let short = false;
        watch.forEach((i, j) => {
          const p = f.nv(i, 11) * this.psi;
          if (p < low[j]) low[j] = p;
          if (p < stop) short = true;
        });
        if (short || f.nextH() <= 0) return low;
      }
    };
    let calm;
    try {
      const occ = this.homes.filter((i) => !this.vac[i]),
        q = two(occ);
      calm = occ.filter((_, j) => q[j] >= FIRE);
    } catch (x) {
      return none();
    }
    const safe = new Set(calm);
    for (const i of js) {
      M._EN_setbasedemand(f.P, i, this.slot[i], need / this.gpm / this.dmult);
      let p = -999;
      try {
        p = Math.min(...two(safe.has(i) ? calm : [...calm, i], least ? least(i) : undefined));
      } catch (x) {}
      M._EN_setbasedemand(f.P, i, this.slot[i], 0);
      o[i] = p;
      if (this.tick) this.tick();
      if (least && p < least(i)) break;
    }
    return o;
  }
  // What a fire crew can draw at each lived-in block for two hours: {block: [gallons a minute, lowest pressure left]}, for blocks with 500 or 250.
  // Blocks between 18 and 20 psi are near the line, and they are protected too: a plan may not make them worse.
  able() {
    const o = {};
    let left = this.homes.filter((i) => !this.vac[i]);
    for (const q of NEED) {
      const F = this.fire(left, q);
      for (const i of left) if (F[i] >= ABLE) o[i] = [q, F[i]];
      left = left.filter((i) => !o[i]);
    }
    return o;
  }
  // The blocks that can no longer draw what able() found for them
  shorn(can, least = (i) => Math.min(FIRE, can[i][1]) - NEAR) {
    const out = [];
    for (const q of NEED) {
      const js = Object.keys(can)
          .map(Number)
          .filter((i) => can[i][0] === q),
        F = js.length ? this.fire(js, q) : {};
      for (const i of js) if (F[i] < least(i)) out.push([i, F[i]]);
    }
    return out.sort((a, b) => a[1] - b[1]).map((z) => z[0]);
  }
  adj(c) {
    const g = Array.from({ length: this.N + 1 }, () => []);
    for (let l = 1; l <= this.L; l++)
      if (!c[l] && !(this.lt[l] === 1 && !this.st0[l] && !this.steered.has(l))) {
        g[this.a[l]].push(l);
        g[this.b[l]].push(l);
      }
    return g;
  }
  other(l, v) {
    return this.a[l] === v ? this.b[l] : this.a[l];
  }
  tails(c) {
    const g = this.adj(c),
      deg = g.map((x) => x.length),
      dead = new Uint8Array(this.L + 1),
      out = [];
    const keep = (i) => this.type[i] !== 0 || (this.base[i] > 0 && !this.vac[i] && this.homeSet.has(i));
    const st = [];
    for (let i = 1; i <= this.N; i++) if (deg[i] === 1 && !keep(i)) st.push(i);
    while (st.length) {
      const v = st.pop();
      if (deg[v] !== 1) continue;
      const l = g[v].find((l) => !dead[l]);
      if (l === undefined || this.lt[l] !== 1 || this.steered.has(l)) continue;
      dead[l] = 1;
      out.push(l);
      deg[v]--;
      const u = this.other(l, v);
      deg[u]--;
      if (deg[u] === 1 && !keep(u)) st.push(u);
    }
    return out;
  }
  served(c, most = this.most) {
    if (most !== undefined && this.breaks(c).worst > most) return false;
    const g = this.adj(c),
      seen = new Uint8Array(this.N + 1),
      q = [...this.res];
    if (!q.length) q.push(...this.tanks);
    q.forEach((v) => (seen[v] = 1));
    while (q.length) {
      const v = q.pop();
      for (const l of g[v]) {
        const u = this.other(l, v);
        if (!seen[u]) {
          seen[u] = 1;
          q.push(u);
        }
      }
    }
    return this.homes.every((i) => this.vac[i] || seen[i]);
  }
  // Which pipes carry the hydrants' water? Share of the extra flow in each pipe, averaged over the hydrants, mostly those with little pressure to spare
  backbone(js, need = NEED[0]) {
    const f = this.f,
      M = this.M,
      w = new Float64Array(this.L + 1),
      rest = new Float64Array(this.L + 1);
    let sum = 1e-9;
    f.initH(0);
    f.runH();
    for (let l = 1; l <= this.L; l++) rest[l] = f.lv(l, 8);
    for (const i of js) {
      M._EN_setbasedemand(f.P, i, this.slot[i], need / this.gpm / this.dmult);
      f.initH(0);
      f.runH();
      const k = Math.exp(-Math.max(0, f.nv(i, 11) * this.psi - FIRE) / 15);
      sum += k;
      for (let l = 1; l <= this.L; l++) w[l] += k * Math.min(1, (Math.abs(f.lv(l, 8) - rest[l]) * this.gpm) / need);
      M._EN_setbasedemand(f.P, i, this.slot[i], 0);
    }
    return w.map((v) => v / sum);
  }
  // One broken pipe, with plants and tanks as sources: the most lived-in blocks it could cut off, and the average for a break at a random metre
  breaks(c) {
    const g = this.adj(c),
      N = this.N,
      src = new Uint8Array(N + 1),
      d = new Int32Array(N + 1),
      low = new Int32Array(N + 1),
      n = new Int32Array(N + 1);
    let t = 1,
      worst = 0,
      cut = 0,
      len = 0;
    for (const v of [...this.res, ...this.tanks]) src[v] = 1;
    const enter = (v) => {
      d[v] = ++t;
      low[v] = src[v] ? 1 : t;
      n[v] = this.homeSet.has(v) && !this.vac[v] ? 1 : 0;
    };
    for (const r of [...this.res, ...this.tanks]) {
      if (d[r]) continue;
      enter(r);
      const S = [[r, 0, 0]];
      while (S.length) {
        const f = S[S.length - 1],
          [v, up] = f;
        if (f[2] < g[v].length) {
          const l = g[v][f[2]++];
          if (l === up) continue;
          const u = this.other(l, v);
          if (d[u]) low[v] = Math.min(low[v], d[u]);
          else {
            enter(u);
            S.push([u, l, 0]);
          }
        } else {
          S.pop();
          if (!S.length) continue;
          const w = S[S.length - 1][0];
          low[w] = Math.min(low[w], low[v]);
          n[w] += n[v];
          if (low[v] > d[w] && this.lt[up] === 1) {
            worst = Math.max(worst, n[v]);
            cut += n[v] * this.len[up];
          }
        }
      }
    }
    for (let l = 1; l <= this.L; l++) if (this.lt[l] === 1 && !c[l] && this.st0[l]) len += this.len[l];
    return { worst, mean: cut / Math.max(len, 1) };
  }
  // Backup promise: one broken pipe may cut off at most a tenth of the lived-in blocks, or as many as it would with every pipe open
  backup() {
    const occ = this.homes.filter((i) => !this.vac[i]).length;
    return Math.max(Math.floor(occ / 10), this.breaks(new Uint8Array(this.L + 1)).worst);
  }
  bridges(c) {
    const g = this.adj(c),
      N = this.N,
      d = new Int32Array(N + 1),
      low = new Int32Array(N + 1),
      br = new Uint8Array(this.L + 1);
    let t = 0;
    for (let r = 1; r <= N; r++) {
      if (d[r]) continue;
      const S = [[r, 0, 0]];
      d[r] = low[r] = ++t;
      while (S.length) {
        const f = S[S.length - 1],
          [v, pe] = f;
        if (f[2] < g[v].length) {
          const l = g[v][f[2]++];
          if (l === pe) continue;
          const u = this.other(l, v);
          if (d[u]) low[v] = Math.min(low[v], d[u]);
          else {
            d[u] = low[u] = ++t;
            S.push([u, l, 0]);
          }
        } else {
          S.pop();
          if (S.length) {
            const w = S[S.length - 1][0];
            low[w] = Math.min(low[w], low[v]);
            if (low[v] > d[w]) br[pe] = 1;
          }
        }
      }
    }
    return br;
  }
  chains(c) {
    const g = this.adj(c),
      br = this.bridges(c),
      seen = new Uint8Array(this.L + 1),
      out = [];
    const stop = (v) => this.type[v] !== 0 || (this.homeSet.has(v) && !this.vac[v]) || g[v].length !== 2;
    for (let l = 1; l <= this.L; l++) {
      if (this.lt[l] !== 1 || c[l] || !this.st0[l] || br[l] || seen[l] || this.steered.has(l)) continue;
      const ch = [l];
      seen[l] = 1;
      for (const v0 of [this.a[l], this.b[l]]) {
        let v = v0,
          p = l;
        while (!stop(v)) {
          const n = g[v][0] === p ? g[v][1] : g[v][0];
          if (seen[n] || this.lt[n] !== 1 || this.steered.has(n)) break;
          seen[n] = 1;
          ch.push(n);
          v = this.other(n, v);
          p = n;
        }
      }
      out.push(ch);
    }
    return out;
  }
  near(g, ch, k = 30) {
    const seen = new Uint8Array(this.N + 1),
      q = [],
      o = [];
    for (const l of ch)
      for (const v of [this.a[l], this.b[l]])
        if (!seen[v]) {
          seen[v] = 1;
          q.push(v);
        }
    for (let i = 0; i < q.length && o.length < k; i++) {
      const v = q[i];
      if (this.homeSet.has(v) && !this.vac[v]) o.push(v);
      for (const l of g[v]) {
        const u = this.other(l, v);
        if (!seen[u]) {
          seen[u] = 1;
          q.push(u);
        }
      }
    }
    return o;
  }
  hoursStored(rt, tm) {
    let d = 0;
    for (const i of this.homes) if (!this.vac[i]) d += this.base[i] * this.gpm * 0.2271247;
    let v = 0;
    for (const t of this.tanks) if (!rt.has(t)) v += this.vol[t] * (tm && tm.has(t) ? 0.5 : 1);
    return v / Math.max(d, 1e-9);
  }
  // Some closures leave equations that the solver cannot balance (EPANET error 110). Inside the search such a plan counts as a town without water.
  attempt(full, passes) {
    try {
      return this.run(full, passes);
    } catch (x) {
      if (this.phase === 'H') this.e.closeH();
      else this.e.closeQ();
      const n = this.homes.filter((i) => !this.vac[i]).length,
        zero = () => new Float64Array(Math.max(this.N, this.L) + 1);
      const r = { age: 1e9, home: 1e9, med: 1e9, p90: 1e9, o72: 1, pmin: -999, low: n, weak: n, rest: 0, restkm: 0, n };
      return {
        r: { ...r, tk: this.tanks.map(() => CAP) },
        a: zero(),
        pm: zero(),
        fl: zero(),
        fs: zero(),
        used: this.start,
      };
    }
  }
  // One population level. `groups` = closures found so far (oldest first), each {k,t,p:[links]}. Yields progress so a page can stay alive.
  *search(groups0, nothing, { maxEval = 140, h0 = 0, score = 'len', mend = true, mix = null, soft = false } = {}) {
    this.homeSet = this.homeSet || new Set(this.homes);
    let groups = groups0.map((g) => ({ ...g })),
      n = 0,
      reopened = 0;
    const L = this.L,
      b = nothing;
    const closedOf = (g) => {
        const c = new Uint8Array(L + 1);
        for (const x of g) for (const l of x.p) c[l] = 1;
        return c;
      },
      km = (c) => {
        let s = 0;
        for (let l = 1; l <= L; l++) if (c[l]) s += this.len[l];
        return s / 1000;
      };
    const occ = this.homes.filter((i) => !this.vac[i]);
    this.most = this.backup();
    this.setClosed(new Uint8Array(L + 1));
    this.setTrim(new Set());
    this.start = null;
    this.owe(this.run(true));
    this.hot();
    n++;
    const can = this.able(),
      okf = new Set(Object.keys(can).map(Number)),
      least = (i) => Math.min(FIRE, can[i][1]) - NEAR / 2,
      weak = [...okf].sort((x, y) => can[x][1] - can[y][1]).slice(0, 12);
    // Quick fire test for one closure: the blocks around it, the weakest blocks, and first of all those that failed most recently
    // (with the tank levels of the last full run; the final audit uses those of the finished plan)
    const fireOK = (ch, g) => {
      const js = [...new Set([...weak, ...this.near(g, ch, 16)])].filter((i) => okf.has(i));
      let bad;
      this.f.time(1, 3 * STEP); // half-hour steps are enough to reject a closure; the audit takes ten minutes
      for (const q of NEED) {
        const few = js.filter((i) => can[i][0] === q);
        bad = bad || (few.length && Object.entries(this.fire(few, q, least)).find(([i, p]) => p < least(i)));
      }
      this.f.time(1, STEP);
      if (!bad) return true;
      const i = +bad[0],
        at = weak.indexOf(i);
      if (at >= 0) weak.splice(at, 1);
      weak.unshift(i);
      if (weak.length > 40) weak.pop();
      return false;
    };
    // Closes the given groups again in their order and leaves out those that would cut someone off or take away fire flow
    const replay = (gs) => {
      const c = new Uint8Array(L + 1),
        keep = [],
        low = new Set();
      this.setClosed(c);
      this.setTrim(low);
      for (const x of gs) {
        const nc = Uint8Array.from(c);
        for (const l of x.p) nc[l] = 1;
        if (x.k === 'trim') low.add(x.t);
        this.setClosed(nc);
        this.setTrim(low);
        if (this.served(nc) && fireOK(x.p, this.adj(c))) {
          keep.push(x);
          c.set(nc);
        } else {
          if (x.k === 'trim') low.delete(x.t);
          reopened++;
        }
      }
      return keep;
    };
    // The promises, always judged against leaving every pipe open. A tank may not go stale: under 3 days, or no older than it would be anyway (within 5%)
    const pOK = (r) => !r.weak && !r.high,
      aOK = (r, rs = rt()) =>
        r.home <= b.home + 0.05 &&
        r.o72 <= b.o72 + 0.002 &&
        this.tanks.every((t, j) => rs.has(t) || Math.min(CAP, r.tk[j]) <= Math.max(72, b.tk[j] * 1.05 + 1)),
      rt = () => new Set(groups.filter((g) => g.k === 'tank').map((g) => g.t));
    const tm = () => new Set(groups.filter((g) => g.k === 'trim').map((g) => g.t));
    {
      groups = replay(groups);
      for (;;) {
        const rt0 = new Set(groups.filter((g) => g.k === 'tank').map((g) => g.t));
        if (!this.tanks.length || this.hoursStored(rt0, tm()) >= h0 - 1e-6) break;
        let i = groups.length - 1;
        while (i >= 0 && groups[i].k !== 'tank' && groups[i].k !== 'trim') i--;
        if (i < 0) break;
        groups.splice(i, 1);
        reopened++;
      }
    } // a plan from another year may cut off someone who is home now
    let closed = closedOf(groups);
    this.setClosed(closed);
    this.setTrim(tm());
    let S = this.attempt(true);
    n++;
    // A plan made for other people or another year may break a promise here. Find the part that does it: try leaving out each eighth, keep the best try.
    const wrong = (r) => {
      const rs = rt();
      return (
        Math.max(0, r.home - b.home - 0.05) +
        100 * Math.max(0, r.o72 - b.o72 - 0.002) +
        5 * (r.weak + r.high) +
        20 *
          this.tanks.reduce(
            (s, t, j) =>
              s + (rs.has(t) ? 0 : Math.max(0, Math.min(CAP, r.tk[j]) / Math.max(72, b.tk[j] * 1.05 + 1) - 1)),
            0,
          )
      );
    };
    // Tanks hold most of the water, so settle them first: try every mix of in use, filled lower and resting that keeps the reserve hours.
    const self = this,
      tankPlan = function* () {
        const free = self.tanks.filter((t) => !self.ctlTank.has(t) && self.td[t]);
        if (!free.length || free.length > 4) return;
        const base = groups.filter((g) => g.k !== 'tank' && g.k !== 'trim'),
          was = groups,
          few = [...okf].filter((i, j) => !weak.includes(i) && j % Math.ceil(okf.size / 24) === 0);
        let best = null;
        for (let q = 0; q < 3 ** free.length; q++) {
          if (mix !== null && q !== mix) continue;
          const rs = new Set(),
            ts = new Set();
          let z = q;
          for (const t of free) {
            const v = z % 3;
            z = (z - v) / 3;
            if (v === 1) ts.add(t);
            if (v === 2) rs.add(t);
          }
          if (self.hoursStored(rs, ts) < h0 - 1e-6) continue;
          const c = closedOf(base),
            more = [],
            g = self.adj(c);
          let ok = true;
          for (const t of rs) {
            if (g[t].some((l) => self.lt[l] !== 1)) {
              ok = false;
              break;
            }
            more.push({ k: 'tank', p: g[t].slice(), t });
            g[t].forEach((l) => (c[l] = 1));
          }
          if (!ok || !self.served(c)) continue;
          const dead = rs.size ? self.tails(c) : [];
          dead.forEach((l) => (c[l] = 1));
          if (dead.length) more.push({ k: 'tail', p: dead });
          ts.forEach((t) => more.push({ k: 'trim', p: [], t }));
          groups = [...base, ...more];
          self.setClosed(c);
          self.setTrim(ts);
          const y = self.attempt(true, 2);
          n++;
          if (!pOK(y.r)) continue;
          self.hot();
          const lost = self.shorn(Object.fromEntries([...weak, ...few].map((i) => [i, can[i]])), least).length;
          const J =
            300 * wrong(y.r) +
            20 * lost +
            y.r.home +
            60 * y.r.o72 +
            self.tanks.reduce((a, t, j) => a + (rs.has(t) ? 0 : Math.min(CAP, y.r.tk[j]) / 480), 0);
          if (!best || J < best.J - 0.01) best = { J, g: groups };
          yield { n, cur: y.r, closed: c, k: 'tank' };
        }
        groups = best ? best.g : was;
        closed = closedOf(groups);
        self.setClosed(closed);
        self.setTrim(tm());
        S = self.attempt(true);
        n++;
      };
    yield* tankPlan();
    yield { n, cur: S.r, closed, k: 'tank' };
    for (let k = 0; !soft && groups.length && !(pOK(S.r) && aOK(S.r) && this.served(closed)); k++) {
      const all = groups,
        m = Math.min(8, all.length);
      let best = null;
      if (k < 14 && mend) {
        for (let q = 0; q < m; q++) {
          const a = Math.floor((q * all.length) / m),
            z = Math.floor(((q + 1) * all.length) / m);
          groups = all.filter((_, i) => i < a || i >= z);
          closed = closedOf(groups);
          if (!this.served(closed)) continue;
          this.setClosed(closed);
          this.setTrim(tm());
          const y = this.attempt(true);
          n++;
          const w = wrong(y.r);
          if (!best || w < best.w) best = { w, g: groups, y };
        }
      }
      if (best && best.w < wrong(S.r) + 1) {
        groups = best.g;
        S = best.y;
      } else {
        groups = all.slice(0, all.length - Math.max(1, Math.ceil(all.length * 0.12)));
      }
      reopened += all.length - groups.length;
      closed = closedOf(groups);
      this.setClosed(closed);
      this.setTrim(tm());
      S = this.attempt(true);
      n++;
      yield { n, cur: S.r, closed, k: 'wake' };
    }
    this.hot();
    let cur = S.r,
      Q = S.fl;
    const add = (k, p, t) => {
      groups.push({ k, p, t });
      for (const l of p) closed[l] = 1;
    };
    const T = this.tails(closed);
    if (T.length) {
      add('tail', T);
      this.setClosed(closed);
      S = this.attempt(true);
      cur = S.r;
      Q = S.fl;
      n++;
      groups[groups.length - 1].r = cur;
    }
    yield { n, cur, closed, k: 'tail' };
    const tried = new Set();
    let idle = 0;
    for (; n < maxEval;) {
      const g = this.adj(closed);
      const bone = score === 'fire' ? this.backbone([...okf]) : null;
      const C = this.chains(closed)
        .filter((c) => !tried.has(c.join()))
        .map((c) => {
          let v = 0,
            q = 1e9,
            s = 0;
          for (const l of c) {
            s += this.len[l];
            v += this.len[l] * this.dia[l] ** 2;
            q = Math.min(q, Q[l]);
          }
          const tau = v / (1e-4 + q);
          let k = 1;
          if (bone) for (const l of c) k = Math.min(k, 0.02 / (0.02 + bone[l]));
          return [score === 'tau' ? tau : s * Math.log1p(tau) * k, c];
        })
        .sort((x, y) => y[0] - x[0]);
      if (!C.length) break;
      let acc = 0;
      for (const [, c] of C.slice(0, 40)) {
        if (n >= maxEval) break;
        tried.add(c.join());
        const nc = Uint8Array.from(closed);
        c.forEach((l) => (nc[l] = 1));
        if (!this.served(nc)) continue;
        this.tails(nc).forEach((l) => (nc[l] = 1));
        this.setClosed(nc);
        if (!fireOK(c, g)) {
          this.setClosed(closed);
          continue;
        }
        const q = this.attempt(false);
        n++;
        const dk = km(nc) - km(closed);
        const better = q.r.home <= cur.home + 0.04 * dk && q.r.o72 <= cur.o72 + 0.004,
          w = soft ? wrong(cur) : 0; // a soft search may start from a plan that breaks a promise, as long as no step makes it worse
        if (w > 0 ? wrong(q.r) <= w && better : pOK(q.r) && aOK(q.r) && better) {
          const p = [];
          for (let l = 1; l <= L; l++) if (nc[l] && !closed[l]) p.push(l);
          add('loop', p);
          groups[groups.length - 1].r = q.r;
          cur = q.r;
          acc++;
        } else this.setClosed(closed);
        yield { n, cur, closed, k: 'loop' };
      }
      this.setClosed(closed);
      S = this.attempt(true);
      if (acc) this.hot();
      n++;
      cur = S.r;
      Q = S.fl;
      if (acc) idle = 0;
      else if (++idle > 2) break;
    }
    // Final audit: all six promises on every block, against every pipe open. Wake closures until all of them hold.
    let after,
      lost = [],
      suspect = true;
    for (let k = 0; k < 60; k++) {
      const settle = () => {
        closed = closedOf(groups);
        this.setClosed(closed);
        this.setTrim(tm());
        this.start = null; // from the tank levels in the file, like the run with every pipe open
        after = this.attempt(true, 4);
        n++;
        return pOK(after.r) && aOK(after.r) && this.served(closed);
      };
      const good = settle();
      this.hot();
      lost = this.shorn(can, least);
      if (lost.length && groups.length) {
        weak.unshift(...lost.slice(0, 12).filter((i) => !weak.includes(i)));
        const was = groups.length;
        groups = replay(groups);
        if (groups.length === was) groups.pop();
        closed = closedOf(groups);
        yield { n, cur: after.r, closed, k: 'wake' };
        continue;
      }
      if (good || !groups.length) break;
      // A resting or lowered tank is the usual cause. Try the plan without each of them before closures are given up from the end
      const all = groups,
        now = wrong(after.r);
      let best = null;
      for (const x of k < 3 || suspect ? all.filter((g) => g.k === 'tank' || g.k === 'trim') : []) {
        groups = all.filter((g) => g !== x);
        const w = settle() ? 0 : wrong(after.r);
        if (w < now && (!best || w < best.w)) best = { w, groups };
        yield { n, cur: after.r, closed, k: 'wake' };
        if (!w) break;
      }
      suspect = !!best;
      if (best) {
        groups = best.groups;
        closed = closedOf(groups);
        reopened++;
        continue;
      }
      groups = all;
      const out = Math.ceil(groups.length * 0.05);
      groups.splice(groups.length - out, out);
      reopened += out;
      suspect = k % 5 === 4;
      closed = closedOf(groups);
      yield { n, cur: after.r, closed, k: 'wake' };
    }
    return {
      after,
      closed,
      groups,
      evals: n,
      fire0: NEED.map((q) => [...okf].filter((i) => can[i][0] === q).length),
      lost: lost.length,
      hours: this.hoursStored(rt(), tm()),
      tanksResting: rt().size,
      tanksLow: tm().size,
      reopened,
    };
  }
}
