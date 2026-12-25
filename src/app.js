{
  const $ = (i) => document.getElementById(i),
    D = JSON.parse($('data').textContent),
    reduce = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const bin = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
    u16 = (s) => new Uint16Array(bin(s).buffer),
    i16 = (s) => new Int16Array(bin(s).buffer);
  const WARN = 72,
    STOPS = [
      [0, 255, 255, 255],
      [30, 255, 255, 255],
      [52, 255, 238, 170],
      [72, 255, 204, 41],
      [104, 255, 150, 30],
      [144, 255, 98, 38],
    ];
  const col = (h) => {
    h = Math.min(144, Math.max(0, h));
    let i = 1;
    while (h > STOPS[i][0]) i++;
    const a = STOPS[i - 1],
      b = STOPS[i],
      t = (h - a[0]) / (b[0] - a[0]);
    return `rgb(${[1, 2, 3].map((k) => Math.round(a[k] + (b[k] - a[k]) * t))})`;
  };
  $('ramp').style.background = `linear-gradient(90deg,${Array.from({ length: 13 }, (_, i) => col(i * 12)).join()})`;

  // ---- networks -------------------------------------------------------------
  const nets = D.nets.map((n) => ({
    ...n,
    lid: n.lid.split('|'),
    x: u16(n.x),
    y: u16(n.y),
    a: u16(n.a),
    b: u16(n.b),
    dia: bin(n.dia),
    pipe: bin(n.pipe),
    len: u16(n.len),
    order: u16(n.order),
    fA: bin(n.fA),
    fQ: i16(n.fQ),
    vo: u16(n.vo),
    vx: u16(n.vx),
    vy: u16(n.vy),
    lv: n.lv.map((l) => ({ ...l, nA: bin(l.nA), nQ: i16(l.nQ), rA: bin(l.rA), rQ: i16(l.rQ) })),
  }));
  const S = { net: nets.find((n) => n.id === D.first) || nets[0], left: 100, rest: false, prog: 1 };
  const lvl = () => S.net.lv.find((l) => l.left === S.left);
  const cv = $('cv'),
    ctx = cv.getContext('2d');
  let W = 0,
    H = 0,
    dpr = 1,
    view = null,
    layer = null,
    old = null,
    fade = 1,
    flows = [],
    signs = null,
    dirty = true,
    clock = 0,
    last = 0;

  function fit() {
    const r = cv.getBoundingClientRect();
    if (!r.width) return;
    dpr = Math.min(2, devicePixelRatio || 1);
    W = r.width;
    H = r.height;
    cv.width = W * dpr;
    cv.height = H * dpr;
    const n = S.net,
      top = Math.max($('say').offsetHeight, (W < 620 ? 4 : 3) * parseFloat(getComputedStyle($('say')).lineHeight)) + 24,
      bot = W < 620 ? 62 : 16,
      pad = 14;
    // Fits a box of the network into a rectangle of the screen
    const lay = ([x0, x1, y0, y1], left, up, w, h) => {
      const k = Math.min(w / (x1 - x0 || 1), h / (y1 - y0 || 1)),
        ox = left + (w - k * (x1 - x0)) / 2,
        oy = up + (h - k * (y1 - y0)) / 2;
      return { k, X: (x) => ox + (x - x0) * k, Y: (y) => oy + (y1 - y) * k };
    };
    const inside = [pad, top, W - 2 * pad, H - top - bot],
      whole = lay(n.box, ...inside),
      town = lay(n.town, ...inside);
    view = whole;
    // A long main to a far plant makes the town tiny. Show the town then, and the whole network in the emptiest corner.
    if (town.k > 1.3 * whole.k) {
      const tiny = W < 640,
        w = tiny ? 92 : Math.min(210, W * 0.25),
        h = tiny ? 88 : Math.min(190, H * 0.3),
        at = [
          [6, H - h - 6],
          [6, top],
          [W - w - 6, top],
        ],
        near = ([x, y]) =>
          n.order.reduce((s, i) => {
            const p = town.X(n.x[i]),
              q = town.Y(n.y[i]);
            return s + (p > x - 14 && p < x + w + 14 && q > y - 14 && q < y + h + 14 ? 1 : 0);
          }, 0),
        best = at.map((c) => [near(c), c]).sort((p, q) => p[0] - q[0])[0][1],
        small = tiny
          ? lay(n.box, best[0] + 6, best[1] + 6, w - 12, h - 12)
          : lay(n.box, best[0] + 12, best[1] + 28, w - 24, h - 40),
        s = small.k / town.k;
      view = {
        ...town,
        top: top - 14,
        // data-plain on the page leaves the small map and the labels out, for pictures
        inset: document.documentElement.dataset.plain
          ? null
          : { x: best[0], y: best[1], w, h, s, dx: small.X(0) - town.X(0) * s, dy: small.Y(0) - town.Y(0) * s },
      };
    }
    old = null;
    paint();
  }
  // Keeps the drawing of the town out of the headline and out of the small map
  function frameOf(g) {
    const i = view.inset;
    if (!view.top) return;
    g.beginPath();
    g.rect(0, view.top, W, H - view.top);
    if (i) g.rect(i.x, i.y, i.w, i.h);
    g.clip('evenodd');
  }
  nets.forEach(prep);
  function prep(n) {
    n.used = new Uint8Array(n.x.length);
    for (let l = 1; l < n.a.length; l++) {
      n.used[n.a[l]] = 1;
      n.used[n.b[l]] = 1;
    }
    const all = Array.from(n.used.keys()).filter((i) => n.used[i]),
      span = (v, ids, cut) => {
        const a = ids.map((i) => v[i]).sort((p, q) => p - q),
          at = (p) => a[Math.round((a.length - 1) * p)];
        return [at(cut), at(1 - cut)];
      };
    n.box = [...span(n.x, all, 0), ...span(n.y, all, 0)];
    // the town: where 96 of 100 blocks are, and every tank
    const [a, b] = span(n.x, Array.from(n.order), 0.02),
      [c, d] = span(n.y, Array.from(n.order), 0.02),
      tx = n.tanks.map((t) => n.x[t]),
      ty = n.tanks.map((t) => n.y[t]),
      m = 0.03 * Math.max(b - a, d - c);
    n.town = [Math.min(a, ...tx) - m, Math.max(b, ...tx) + m, Math.min(c, ...ty) - m, Math.max(d, ...ty) + m];
  }

  const days = (h) => (h >= 1400 ? '60+ days' : h >= 36 ? Math.round(h / 24) + ' days' : Math.round(h) + ' h');
  function state() {
    // what the map shows now: ages, flows, closed pipes, empty blocks
    const n = S.net,
      L = lvl(),
      gone = new Set(L ? Array.from(n.order.subarray(0, Math.round(n.order.length * (1 - S.left / 100)))) : []);
    if (!L)
      return {
        A: n.fA,
        Q: n.fQ,
        closed: new Uint8Array(n.a.length),
        gone,
        trim: new Set(),
        tank: new Set(),
        tk: n.full.tk,
      };
    const closed = new Uint8Array(n.a.length),
      trim = new Set(),
      tank = new Set();
    if (!S.rest) return { A: L.nA, Q: L.nQ, closed, gone, trim, tank, tk: L.n.tk };
    const k = Math.round(L.g.length * S.prog);
    L.g.slice(0, k).forEach((g) => {
      g.p.forEach((l) => (closed[l] = 1));
      if (g.k === 'trim') trim.add(g.t);
      if (g.k === 'tank') tank.add(g.t);
    });
    let A = L.rA;
    if (S.prog < 1) A = L.nA.map((v, i) => v + (L.rA[i] - v) * S.prog);
    return { A, Q: S.prog < 1 ? L.nQ : L.rQ, closed, gone, trim, tank, tk: S.prog < 1 ? L.n.tk : L.r.tk };
  }
  function cutOff() {
    // lived-in blocks with no open path to a plant, counted from what the map shows
    const n = S.net,
      st = state(),
      N = n.x.length,
      g = Array.from({ length: N }, () => []),
      seen = new Uint8Array(N),
      q = [...(n.res.length ? n.res : n.tanks)],
      shut = new Set(n.shut);
    for (let l = 1; l < n.a.length; l++)
      if (!st.closed[l] && !shut.has(l)) {
        g[n.a[l]].push(n.b[l]);
        g[n.b[l]].push(n.a[l]);
      }
    q.forEach((v) => (seen[v] = 1));
    while (q.length)
      for (const u of g[q.pop()])
        if (!seen[u]) {
          seen[u] = 1;
          q.push(u);
        }
    let k = 0;
    n.order.forEach((i) => {
      if (!st.gone.has(i) && !seen[i]) k++;
    });
    return k;
  }
  function paint() {
    // static layer: pipes by age, resting pipes, blocks, tanks
    if (!view) return;
    const n = S.net,
      st = state(),
      c = document.createElement('canvas');
    c.width = cv.width;
    c.height = cv.height;
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    g.lineCap = g.lineJoin = 'round';
    const { X, Y, inset } = view,
      sc = Math.min(W, 900) / 900;
    g.save();
    frameOf(g);
    const bins = new Map(),
      idle = new Path2D();
    flows = [0, 1, 2, 3].map(() => new Path2D());
    const line = (p, l, rev) => {
      const pts = [[n.x[n.a[l]], n.y[n.a[l]]]];
      for (let k = n.vo[l]; k < n.vo[l + 1]; k++) pts.push([n.vx[k], n.vy[k]]);
      pts.push([n.x[n.b[l]], n.y[n.b[l]]]);
      if (rev) pts.reverse();
      pts.forEach((q, i) => (i ? p.lineTo(X(q[0]), Y(q[1])) : p.moveTo(X(q[0]), Y(q[1]))));
    };
    for (let l = 1; l < n.a.length; l++) {
      if (st.closed[l]) {
        line(idle, l);
        continue;
      }
      const h = (st.A[n.a[l]] + st.A[n.b[l]]) / 2,
        b = Math.min(12, Math.round(h / 12)),
        d = n.dia[l] * 5,
        w = !n.pipe[l] ? 1 : d > 380 ? 3 : d > 230 ? 2 : d > 120 ? 1 : 0,
        key = b * 4 + w;
      if (!bins.has(key)) bins.set(key, new Path2D());
      line(bins.get(key), l);
      const q = st.Q[l] / 50,
        v = Math.abs(q) / 1000 / ((Math.PI / 4) * (d / 1000) ** 2 || 1);
      if (d > 0 && Math.abs(q) > 0.02) line(flows[v > 0.3 ? 3 : v > 0.1 ? 2 : v > 0.03 ? 1 : 0], l, q < 0);
    }
    g.strokeStyle = 'rgba(255,255,255,.42)';
    g.lineWidth = 1.1;
    g.setLineDash([1.5, 4.5]);
    g.stroke(idle);
    g.setLineDash([]);
    [...bins.keys()]
      .sort((p, q) => p - q)
      .forEach((k) => {
        g.strokeStyle = col((k >> 2) * 12);
        g.lineWidth = [2, 2.8, 4, 5.6][k & 3] * (0.62 + 0.38 * sc);
        g.stroke(bins.get(k));
      });
    const r = (n.order.length > 600 ? 1.9 : 2.7) * (0.7 + 0.3 * sc),
      full = new Path2D(),
      empty = new Path2D();
    n.order.forEach((i) => {
      const x = X(n.x[i]),
        y = Y(n.y[i]);
      if (st.gone.has(i)) {
        empty.moveTo(x + r, y);
        empty.arc(x, y, r, 0, 7);
      } else {
        full.moveTo(x + r + 1, y);
        full.arc(x, y, r + 1, 0, 7);
      }
    });
    g.fillStyle = '#0e55a7';
    g.fill(empty);
    g.strokeStyle = 'rgba(255,255,255,.55)';
    g.lineWidth = 0.9;
    g.stroke(empty);
    g.fillStyle = '#fff';
    g.fill(full);
    g.strokeStyle = '#0a3f7e';
    g.lineWidth = 1;
    g.stroke(full);
    g.restore();
    if (inset) {
      const { x, y, w, h, s, dx, dy } = inset;
      g.fillStyle = '#0a4a94';
      g.strokeStyle = 'rgba(255,255,255,.7)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.roundRect(x, y, w, h, 10);
      g.fill();
      g.stroke();
      g.save();
      g.clip();
      g.translate(dx, dy);
      g.scale(s, s);
      g.strokeStyle = 'rgba(255,255,255,.4)';
      g.lineWidth = 0.8 / s;
      g.stroke(idle);
      [...bins.keys()]
        .sort((p, q) => p - q)
        .forEach((k) => {
          g.strokeStyle = col((k >> 2) * 12);
          g.lineWidth = [0.9, 1.1, 1.6, 2.2][k & 3] / s;
          g.stroke(bins.get(k));
        });
      g.strokeStyle = '#ffc72c';
      g.lineWidth = 1.6 / s;
      g.strokeRect(2 / s, view.top, W - 4 / s, H - view.top - 2 / s);
      g.fillStyle = '#fff';
      n.res.forEach((i) => g.fillRect(X(n.x[i]) - 4 / s, Y(n.y[i]) - 4 / s, 8 / s, 8 / s));
      g.restore();
      g.font = '700 13px Overpass,sans-serif';
      g.textBaseline = 'middle';
      g.textAlign = 'left';
      g.fillStyle = '#fff';
      if (w > 150) g.fillText('Whole network', x + 12, y + 16);
    }
    // names go on a sheet of their own, above the moving water
    signs = document.createElement('canvas');
    signs.width = cv.width;
    signs.height = cv.height;
    const boxes = [...n.tanks, ...n.res].map((i) => [X(n.x[i]) - 10, X(n.x[i]) + 10, Y(n.y[i]), i]);
    if (inset) boxes.push([inset.x, inset.x + inset.w, inset.y + inset.h / 2, 0]);
    const tag = (i, t, fill) => {
      const g = signs.getContext('2d'),
        x = X(n.x[i]),
        y = Y(n.y[i]);
      if (x < 0 || x > W || y < (view.top || 0) || y > H) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.font = '700 14px Overpass,sans-serif';
      g.textBaseline = 'middle';
      g.fillStyle = '#0e55a7';
      g.strokeStyle = '#fff';
      g.lineWidth = 2;
      g.beginPath();
      g.roundRect(x - 8, y - 9, 16, 18, 3);
      g.fill();
      g.stroke();
      g.fillStyle = '#fff';
      g.fillRect(x - 6, y + 7 - 14 * fill, 12, 14 * fill);
      const w = g.measureText(t).width;
      const box = (r) => (r ? [x - 15 - w, x - 11] : [x + 11, x + 15 + w]),
        hit = (r) =>
          box(r)[1] > W ||
          box(r)[0] < 0 ||
          boxes.some((b) => b[3] !== i && Math.abs(b[2] - y) < 18 && b[0] < box(r)[1] && b[1] > box(r)[0]);
      const right = hit(false);
      if (right && hit(true)) return;
      boxes.push([...box(right), y]);
      g.textAlign = right ? 'right' : 'left';
      g.lineWidth = 5;
      g.strokeStyle = '#0e55a7';
      g.strokeText(t, x + (right ? -13 : 13), y + 1);
      g.fillText(t, x + (right ? -13 : 13), y + 1);
    };
    n.tanks.forEach((t, j) =>
      tag(
        t,
        st.tank.has(t) ? 'Tank resting' : `Tank, ${st.trim.has(t) ? 'filled lower, ' : ''}${days(st.tk[j])}`,
        st.tank.has(t) ? 0 : st.trim.has(t) ? 0.42 : 0.85,
      ),
    );
    n.res.forEach((t) => tag(t, 'Plant', 1));
    if (layer && old !== false) {
      old = layer;
      fade = reduce ? 1 : 0;
    }
    layer = c;
    dirty = true;
  }
  function frame(t) {
    requestAnimationFrame(frame);
    const dt = Math.min(60, t - last);
    last = t;
    if (!layer || document.hidden) return;
    if (fade < 1) {
      fade = Math.min(1, fade + dt / 420);
      dirty = true;
    }
    if (reduce && !dirty) return;
    clock += dt / 1000;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (fade < 1 && old) {
      ctx.globalAlpha = 1 - fade;
      ctx.drawImage(old, 0, 0);
    }
    ctx.globalAlpha = fade < 1 ? fade : 1;
    ctx.drawImage(layer, 0, 0);
    ctx.globalAlpha = 1;
    if (!reduce) {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      frameOf(ctx);
      ctx.strokeStyle = 'rgba(14,85,167,.6)';
      ctx.lineWidth = 1.3;
      ctx.lineCap = 'butt';
      [8, 16, 30, 54].forEach((v, i) => {
        ctx.setLineDash([3, 17]);
        ctx.lineDashOffset = -clock * v;
        ctx.stroke(flows[i]);
      });
      ctx.setLineDash([]);
      ctx.restore();
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (signs && !document.documentElement.dataset.plain) ctx.drawImage(signs, 0, 0);
    dirty = false;
  }

  // ---- words and numbers ----------------------------------------------------
  const pct = (v) => Math.round(v * 100),
    hr = (v) => Math.round(v),
    one = (v) => (Math.round(v * 10) / 10).toFixed(1),
    set = (id, html, warn) => {
      $(id).firstElementChild.innerHTML = html;
      $(id).classList.toggle('warn', !!warn);
    };
  const resting = (L) => new Set(L.g.filter((g) => g.k === 'tank').map((g) => g.t));
  function words() {
    const n = S.net,
      L = lvl(),
      f = n.full;
    let r = f,
      rest = 0,
      say;
    const gone = 100 - S.left;
    if (!L) say = `The town is full. Water reaches the average block in ${hr(f.home)} hours.`;
    else if (!S.rest) {
      r = L.n;
      const k = (r.tk || []).filter((v) => v > 240).length;
      say =
        (r.home > f.home * 1.06
          ? `${gone}% of the blocks are empty, but every pipe is still open. Water now waits ${hr(r.home)} hours.`
          : `${gone}% of the blocks are empty and every pipe is still open.`) +
        (k
          ? ` ${['', 'One tank holds', 'Two tanks hold', 'Three tanks hold', 'Four tanks hold', 'Five tanks hold'][k]} water older than ten days.`
          : '');
    } else {
      r =
        S.prog < 1
          ? { ...L.n, home: L.n.home + (L.r.home - L.n.home) * S.prog, o72: L.n.o72 + (L.r.o72 - L.n.o72) * S.prog }
          : L.r;
      let km = 0;
      L.g.slice(0, Math.round(L.g.length * S.prog)).forEach((g) => g.p.forEach((l) => (km += n.len[l])));
      rest = km / 1000;
      const p = Math.round((rest / n.km) * 100);
      const back = r.home <= f.home * 1.03 && L.n.home > f.home * 1.03;
      say = !L.g.length
        ? 'No closure here kept all six promises, so every pipe stays open.'
        : S.prog < 1
          ? `Closing one pipe at a time. ${p}% is resting so far.`
          : `${p}% of the pipe is resting. Water reaches the average block in ${hr(r.home)} hours${back ? ', as fresh as when the town was full' : hr(r.home) === hr(L.n.home) ? ', the same as with every pipe open' : ` instead of ${hr(L.n.home)}`}. Nobody is cut off.`;
    }
    $('say').textContent = say;
    set('r1', `${hr(r.home)}<i>h</i>`, r.home > f.home * 1.2 && r.home > 24);
    set('r2', `${pct(r.o72)}<i>%</i>`, r.o72 > f.o72 + 0.02);
    set('r3', `${Math.round(n.km - rest)}<i>km</i>`);
    $('r3').lastElementChild.textContent = `of pipe in use, out of ${Math.round(n.km)} km`;
    {
      const k = cutOff();
      set('r4', k, k > 0);
    }
    {
      // the promises in numbers, same rows in every state so the page never jumps
      const P = L && S.rest && S.prog === 1,
        q = P ? L.r : L ? L.n : f,
        use = P ? resting(L) : new Set(),
        tk = (q.tk || []).filter((v, j) => !use.has(n.tanks[j])),
        li = [['Lowest pressure, needs 30', `${Math.round(q.pmin)} psi`]],
        had = L ? L.fire0 + L.fire1 : n.fire + n.fire1,
        fire = P ? `${had - L.lost} of ${had}` : had,
        cut = P ? L.cut : L ? L.cut0 : n.cut;
      if (L || n.fire !== undefined)
        li.push([L && L.once ? 'Blocks with fire flow for one moment' : 'Blocks with fire flow for two hours', fire]);
      if (cut !== undefined) li.push(['Cut off if one pipe breaks', cut ? `up to ${cut}` : 0]);
      if (n.h0)
        li.push([
          L ? `Stored water, full town ${Math.round(n.h0)} h` : 'Stored water',
          `${Math.round(P ? L.hours : L ? L.hn : n.h0)} h`,
        ]);
      if (tk.length) li.push(['Oldest tank in use', days(Math.max(...tk))]);
      $('prom').innerHTML = li.map((z) => `<li><span>${z[0]}</span><b>${z[1]}</b></li>`).join('');
    }
    $('leftv').textContent = `${S.left}%`;
    $('left').value = S.left;
    $('left').setAttribute('aria-valuetext', S.left + ' percent');
    $('br').disabled = S.left === 100;
    $('bo').setAttribute('aria-pressed', !S.rest);
    $('br').setAttribute('aria-pressed', S.rest);
    const c = n.cust;
    $('netnote').textContent = c
      ? `${Math.round((c * S.left) / 100).toLocaleString('en')} of ${c.toLocaleString('en')} customers left. ${Math.round(((n.km - rest) * 1000) / ((c * S.left) / 100))} m of pipe in use for each.`
      : n.note;
    $('chko').textContent = 'Nothing has been run yet.';
  }
  const show = () => {
    words();
    paint();
    list();
  };
  const pick = () => {
    $('net').innerHTML = '';
    nets.forEach((n, i) => {
      const o = document.createElement('option');
      o.value = i;
      o.textContent = n.name;
      $('net').append(o);
    });
    $('net').value = nets.indexOf(S.net);
  };
  pick();
  let play = 0;
  const stop = () => {
    play++;
    S.prog = 1;
    $('play').textContent = 'Play the story';
  };
  $('net').onchange = (e) => {
    stop();
    S.net = nets[+e.target.value];
    if (S.left < 100 && !lvl()) {
      S.left = 100;
      S.rest = false;
    }
    layer = null;
    words();
    fit();
    list();
  };
  $('left').oninput = (e) => {
    stop();
    const v = +e.target.value;
    S.left = v;
    if (v === 100) S.rest = false;
    if (S.net.own && !lvl() && v < 100) {
      S.rest = false;
      ask(v);
      return;
    }
    show();
  };
  $('bo').onclick = () => {
    stop();
    S.rest = false;
    show();
  };
  $('br').onclick = () => {
    stop();
    if (S.net.own && !lvl()) return ask(S.left);
    S.rest = true;
    run();
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function run(me = ++play) {
    if (reduce) {
      S.prog = 1;
      return show();
    }
    const L = lvl(),
      T = Math.min(3600, 900 + L.g.length * 45),
      t0 = performance.now();
    old = null;
    for (;;) {
      const p = Math.min(1, (performance.now() - t0) / T);
      S.prog = p;
      fade = 1;
      words();
      const k = layer;
      layer = null;
      paint();
      if (!layer) layer = k;
      if (p >= 1) break;
      await wait(70);
      if (me !== play) return;
    }
  }
  $('play').onclick = async () => {
    if ($('play').textContent !== 'Play the story') {
      stop();
      return show();
    }
    const me = ++play;
    $('play').textContent = 'Stop';
    const ok = () => me === play;
    S.rest = false;
    S.prog = 1;
    S.left = 100;
    show();
    await wait(2600);
    if (!ok()) return;
    for (const v of [90, 80, 70, 60, 50]) {
      S.left = v;
      if (!lvl()) break;
      show();
      await wait(650);
      if (!ok()) return;
    }
    await wait(2600);
    if (!ok()) return;
    if (!lvl()) return stop();
    S.rest = true;
    await run(me);
    if (ok()) $('play').textContent = 'Play the story';
  };

  // ---- the closing list ----------------------------------------------------
  const KIND = { tail: 'dead end', loop: 'ring', tank: 'tank', trim: 'tank filled lower' };
  function list() {
    const n = S.net,
      L = lvl() || n.lv.find((l) => l.left === 50);
    if (!L) {
      $('listp').textContent = 'The list appears here when the search is done.';
      $('plates').innerHTML = '';
      $('copy').hidden = $('save').hidden = true;
      return;
    }
    let km = 0,
      no = 0;
    const rows = [];
    L.g.forEach((g) => {
      if (g.k === 'trim') {
        rows.push([++no, n.nid[g.t] || 'Tank', 'fill to half of its band', 0, km]);
        return;
      }
      const v = g.p.filter((l) => n.len[l] > 0);
      if (!v.length) return;
      if (g.k === 'tail') {
        [...v]
          .sort((p, q) => n.len[q] - n.len[p])
          .forEach((l) => {
            km += n.len[l];
            rows.push([++no, n.lid[l], KIND.tail, n.len[l], km]);
          });
      } else {
        const s = v.reduce((p, l) => p + n.len[l], 0);
        km += s;
        rows.push([
          ++no,
          n.lid[v[0]] + (v.length > 1 ? ` and ${v.length - 1} more` : ''),
          KIND[g.k],
          s,
          km,
          v.map((l) => n.lid[l]).join(' '),
        ]);
      }
    });
    S.rows = rows;
    S.plan = { n, L };
    $('copy').hidden = $('save').hidden = !rows.length;
    const show = [...rows]
      .sort((p, q) => q[3] - p[3])
      .slice(0, 12)
      .sort((p, q) => p[0] - q[0]);
    $('listp').textContent = !rows.length
      ? `${n.name} with ${L.left}% of its blocks lived in: no closure kept all six promises, so there is nothing to close.`
      : `${n.name} with ${L.left}% of its blocks lived in: ${rows.length} steps, ${Math.round(km / 1000)} km. ${L.safe ? 'A crew can stop after any step. I simulated the town after each one, with dead ends taken together because they carry no flow, and all six promises held every time. ' : L.once ? 'At this stage fire flow was tested for one moment, not for two hours. The steps on the way have not been tested one by one. ' : 'The finished plan keeps all six promises. The steps on the way have not been tested one by one. '}${rows.length > 12 ? 'These are the twelve longest.' : ''}`;
    $('plates').innerHTML = show
      .map(
        (r) =>
          `<li><div><b>${r[0]}</b><strong></strong><span>${r[3] ? (r[3] >= 1000 ? (r[3] / 1000).toFixed(1) + ' km' : r[3] + ' m') + ', ' : ''}${r[2]}. ${Math.round(r[4] / 10 / n.km)}% resting</span></div></li>`,
      )
      .join('');
    [...$('plates').querySelectorAll('strong')].forEach((e, i) => (e.textContent = show[i][1]));
  }
  $('copy').onclick = async (e) => {
    const s =
      'step\tpipes\twhy\tlength m\ttotal resting m\n' +
      S.rows.map((r) => [r[0], r[5] || r[1], r[2], r[3], r[4]].join('\t')).join('\n');
    try {
      await navigator.clipboard.writeText(s);
      e.target.textContent = 'Copied';
    } catch {
      e.target.textContent = 'This viewer blocks copying';
    }
    setTimeout(() => (e.target.textContent = 'Copy the whole list'), 1800);
  };

  // ---- nine networks --------------------------------------------------------
  const at = nets.map((n) => ({ n, L: n.lv.find((l) => l.left === 50) })).filter((z) => z.L),
    top = Math.ceil(Math.max(...at.map((z) => z.L.n.home)) / 10) * 10 + 4,
    px = (v) => (v / top) * 100;
  const WORD = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'],
    yes = at.filter((z) => z.L.r.rest > 0.005),
    no = at.filter((z) => z.L.r.rest <= 0.005),
    gain = yes.map((z) => 1 - z.L.r.home / z.L.n.home),
    big = gain.filter((v) => v >= 0.095),
    flat = yes.filter((z, i) => gain[i] < 0.095).map((z) => z.n.name),
    and = (v) => (v.length > 1 ? `${v.slice(0, -1).join(', ')} and ${v[v.length - 1]}` : v[0]);
  $('nineh').textContent =
    `Half empty, ${no.length ? '' : 'all '}${WORD[yes.length]}${no.length ? ' of ' + WORD[at.length] : ''} networks can rest ${Math.min(...yes.map((z) => pct(z.L.r.rest)))} to ${Math.max(...yes.map((z) => pct(z.L.r.rest)))}% of their pipe`;
  $('short').textContent = D.short;
  $('ninep').innerHTML = [
    `The water gets ${Math.round(Math.min(...big) * 100)} to ${Math.round(Math.max(...big) * 100)}% fresher in ${flat.length ? WORD[big.length] + ' of them' : 'all ' + WORD[big.length]}. ${flat.length ? `In ${and(flat)} pipe can rest, but the water age hardly changes. ` : ''}${D.back} No block is cut off and none loses fire flow.`,
    D.price,
    D.tanks,
    no.length
      ? `In ${no.map((z) => z.n.name).join(' and ')} the search found no plan that kept all six promises, so it left every pipe open.`
      : '',
    D.seeds,
  ]
    .filter(Boolean)
    .map((t) => `<span style="display:block;margin-bottom:12px">${t}</span>`)
    .join('');
  $('rows').innerHTML =
    `<div class="row h"><span>Network</span><span class="d">Water age at the average block, hours</span><span class="v" style="font:inherit">Pipe resting</span><span class="v" style="font:inherit">Older than 3 days</span></div>` +
    at
      .map(({ n, L }) => {
        const f = n.full.home,
          a = L.n.home,
          b = L.r.home;
        return `<div class="row"><div><b>${n.name}</b><small>${n.sub}</small></div><div class="d dumb" role="img" aria-label="Full ${hr(f)} hours, half empty ${hr(a)}, resting ${hr(b)}"><u style="left:${px(Math.min(f, a, b))}%;width:${px(Math.max(f, a, b) - Math.min(f, a, b))}%"></u><i class="f" style="left:${px(f)}%"></i><i class="o${Math.abs(px(a) - px(b)) < 1.2 ? ' wide' : ''}" style="left:${px(a)}%"></i><i class="s" style="left:${px(b)}%"></i><em class="o" style="left:${px(a)}%">${hr(a)}</em><em class="s" style="left:${px(b)}%">${hr(b)}</em></div><div class="v">${pct(L.r.rest)}%</div><div class="v">${pct(L.n.o72)} → ${pct(L.r.o72)}%</div></div>`;
      })
      .join('');

  // ---- the empty column -----------------------------------------------------
  $('gapp').textContent = D.gap.text;
  const mx = Math.max(...D.gap.rows.map((r) => r[1]));
  $('bars').innerHTML = D.gap.rows
    .map(
      (r) =>
        `<div class="${r[2] ? 'me' : ''}"><span>${r[0]}</span><u style="--w:${r[1] / mx}">${r[1].toLocaleString('en')}</u></div>`,
    )
    .join('');

  // ---- live engine ----------------------------------------------------------
  let wk = null,
    busy = false;
  const worker = () => {
    if (!wk) {
      wk = new Worker(URL.createObjectURL(new Blob([$('worker').textContent], { type: 'text/javascript' })));
      wk.onmessage = got;
      wk.onerror = (e) => {
        busy = false;
        $('chk').disabled = false;
        $('chko').textContent = $('own').textContent =
          'This viewer blocks the engine. Open the page in a normal browser tab.';
      };
    }
    return wk;
  };
  const unzip = async (b64) =>
    new Response(new Blob([bin(b64)]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const job = async (cmd, n, L, rest) => ({
    cmd,
    step: n.step,
    inp: n.own ? n.text : await unzip(n.inp),
    vac: L ? Array.from(n.order.subarray(0, Math.round(n.order.length * (1 - L.left / 100)))) : [],
    groups: L && rest ? L.g : [],
  });
  const SAVE = 'Save as an EPANET file';
  const saved = (t) => {
    $('save').textContent = t;
    setTimeout(() => ($('save').textContent = SAVE), 2400);
  };
  $('save').onclick = async () => {
    if (busy) return;
    busy = true;
    S.saving = S.plan;
    $('save').textContent = 'Writing the file…';
    try {
      worker().postMessage(await job('save', S.plan.n, S.plan.L, true));
    } catch {
      busy = false;
      saved('This viewer blocks the engine');
    }
  };
  $('chk').onclick = async () => {
    if (busy) return;
    const n = S.net,
      L = lvl();
    busy = true;
    $('chk').disabled = true;
    $('chko').textContent = 'Simulating ten days of flow, then a hydrant at every block…';
    S.prog = 1;
    try {
      worker().postMessage(await job('check', n, L, S.rest));
    } catch (e) {
      busy = false;
      $('chk').disabled = false;
      $('chko').textContent = 'This browser could not start the engine: ' + e.message;
    }
  };
  const ask = (left) => {
    if (busy) return;
    busy = true;
    $('ownbar').hidden = false;
    $('own').textContent = 'Searching…';
    $('say').textContent = `Searching for pipes to rest with ${left}% of the blocks lived in…`;
    worker().postMessage({ cmd: 'search', left: left / 100, maxEval: 120 });
  };
  $('inp').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f || busy) return;
    busy = true;
    $('own').textContent = `Reading ${f.name}…`;
    const text = await f.text();
    S.pending = { name: f.name, text };
    worker().postMessage({ cmd: 'open', inp: text });
  };
  function got({ data: d }) {
    if (d.cmd === 'progress') {
      $('ownbar').firstElementChild.style.width = Math.min(100, (d.n / d.of) * 100) + '%';
      $('own').textContent = `${d.n} simulations. ${pct(d.rest)}% resting, water age ${hr(d.home)} hours.`;
      return;
    }
    if (d.cmd === 'hydrant') {
      $('chko').textContent = `Ten days of flow are done. ${d.n} hydrants opened for two hours so far…`;
      return;
    }
    busy = false;
    if (d.cmd === 'error') {
      $('chk').disabled = false;
      $('ownbar').hidden = true;
      if (d.from === 'check') $('chko').textContent = 'The engine stopped. ' + d.msg;
      else if (d.from === 'save') saved('The engine stopped');
      else $('own').textContent = `EPANET could not use this file. It needs a network saved as .inp text. (${d.msg})`;
      return;
    }
    if (d.cmd === 'save') {
      const { n, L } = S.saving,
        a = document.createElement('a'),
        head = [
          `${n.name}, ${L.left}% of its blocks lived in. The pipes that rest are closed. Written by Smallwater.`,
          'Run it as it is. The water age on the page is the average of the last 144 of the 240 hours, over all blocks with a demand.',
          'Tanks: each has its working band and a tenth of the depth below it, at its old height. The published file counts them down to the ground, which gives larger ages.',
        ];
      a.href = URL.createObjectURL(
        new Blob([head.map((t) => ';' + t + '\n').join('') + d.text], { type: 'text/plain' }),
      );
      a.download = `${n.name.replace(/^Your file: |\.inp$/gi, '').replace(/[^\p{L}\p{N}]+/gu, '-')}-${L.left}pct-resting.inp`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 9000);
      return saved('Saved');
    }
    if (d.cmd === 'check') {
      const L = lvl(),
        r = !L ? S.net.full : S.rest ? L.r : L.n;
      $('chk').disabled = false;
      $('chko').textContent =
        `Your device: ${one(d.r.home)} hours at the average block, ${Math.round(d.r.o72 * d.r.n)} blocks past 3 days, lowest pressure ${Math.round(d.r.pmin)} psi, fire flow at ${d.fire[0]} of ${d.fire[1]} blocks, in ${(d.ms / 1000).toFixed(1)} s. Shown on the map: ${one(r.home)} hours, ${Math.round(r.o72 * d.r.n)} blocks, ${Math.round(r.pmin)} psi.`;
      return;
    }
    if (d.cmd === 'open') {
      const g = d.geo,
        N = g.x.length,
        L = g.a.length,
        q = (v, lo, k) => Uint16Array.from(v, (z) => Math.max(0, Math.min(65535, (z - lo) * k)));
      const xs = Array.from(g.x).slice(1),
        ys = Array.from(g.y).slice(1),
        x0 = Math.min(...xs),
        y0 = Math.min(...ys),
        k = 65000 / Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0, 1e-9);
      const n = {
        own: 1,
        name: 'Your file: ' + S.pending.name,
        sub: '',
        note: `${d.order.length} blocks, ${Math.round(d.km)} km of pipe.`,
        text: S.pending.text,
        km: d.km,
        full: d.full,
        x: q(g.x, x0, k),
        y: q(g.y, y0, k),
        a: Uint16Array.from(g.a),
        b: Uint16Array.from(g.b),
        dia: Uint8Array.from(g.dia, (v) => Math.min(255, v * 200)),
        pipe: Uint8Array.from(g.lt, (v) => (v <= 1 ? 1 : 0)),
        len: g.len,
        order: Uint16Array.from(d.order),
        fA: Uint8Array.from(d.fA, (v) => Math.min(255, v)),
        fQ: Int16Array.from(d.fQ, (v) => Math.max(-32767, Math.min(32767, v * 50))),
        vo: new Uint16Array(L + 1),
        vx: [],
        vy: [],
        tanks: d.tanks,
        res: d.res,
        shut: d.shut,
        lid: d.lid,
        nid: d.nid,
        cut: d.cut,
        h0: d.h0,
        lv: [],
      };
      prep(n);
      const i = nets.findIndex((z) => z.own);
      if (i >= 0) nets[i] = n;
      else nets.push(n);
      S.net = n;
      S.left = 50;
      S.rest = false;
      pick();
      layer = null;
      words();
      fit();
      scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
      return ask(50);
    }
    if (d.cmd === 'search') {
      const n = S.net,
        c = (v) => Uint8Array.from(v, (z) => Math.min(255, z)),
        i = (v) => Int16Array.from(v, (z) => Math.max(-32767, Math.min(32767, z * 50)));
      const left = Math.round(d.left * 100);
      n.lv = n.lv.filter((l) => l.left !== left);
      n.lv.push({
        left,
        n: d.n,
        r: d.r,
        nA: c(d.nA),
        nQ: i(d.nQ),
        rA: c(d.rA),
        rQ: i(d.rQ),
        g: d.g,
        hours: d.hours,
        hn: d.hn,
        fire0: d.fire0,
        fire1: d.fire1,
        lost: d.lost,
        cut: d.cut,
        cut0: d.cut0,
      });
      $('ownbar').hidden = true;
      $('own').textContent =
        `Done after ${d.evals} simulations. With ${left}% of the blocks lived in, ${pct(d.r.rest)}% of the pipe can rest and water age goes from ${hr(d.n.home)} to ${hr(d.r.home)} hours.`;
      S.left = left;
      S.rest = true;
      words();
      list();
      run();
    }
  }
  S.left = 50;
  S.rest = true;
  words();
  fit();
  list();
  new ResizeObserver(() => fit()).observe(cv.parentElement);
  document.fonts && document.fonts.ready.then(fit);
  requestAnimationFrame(frame);
}
