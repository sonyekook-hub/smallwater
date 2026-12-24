// Thin binding to the EPANET toolkit in WebAssembly. Node and the browser use the same code.
export function bind(M) {
  const p4 = M._malloc(8),
    p8 = M._malloc(8),
    s = M._malloc(64),
    str = (t) => {
      const b = new TextEncoder().encode(t),
        p = M._malloc(b.length + 1);
      for (let i = 0; i < b.length; i++) M.setValue(p + i, b[i], 'i8');
      M.setValue(p + b.length, 0, 'i8');
      return p;
    };
  const pp = M._malloc(8);
  M._EN_createproject(pp);
  const P = M.getValue(pp, 'i32');
  let warn = 0;
  const ck = (c, w) => {
    if (c > 100) throw new Error('EPANET ' + c + ' ' + w);
    if (c) warn++;
    return c;
  };
  return {
    P,
    text: str,
    warn: () => warn,
    open(inp) {
      M.FS.writeFile('n.inp', inp);
      ck(M._EN_open(P, str('n.inp'), str('n.rpt'), str('')), 'open');
    },
    count: (k) => {
      ck(M._EN_getcount(P, k, p4), 'count');
      return M.getValue(p4, 'i32');
    },
    nodeIndex(id) {
      const q = str(id);
      const c = M._EN_getnodeindex(P, q, p4);
      M._free(q);
      return c ? 0 : M.getValue(p4, 'i32');
    },
    linkIndex(id) {
      const q = str(id);
      const c = M._EN_getlinkindex(P, q, p4);
      M._free(q);
      return c ? 0 : M.getValue(p4, 'i32');
    },
    nodeId(i) {
      M._EN_getnodeid(P, i, s);
      return M.UTF8ToString(s);
    },
    linkId(i) {
      M._EN_getlinkid(P, i, s);
      return M.UTF8ToString(s);
    },
    nodeType(i) {
      M._EN_getnodetype(P, i, p4);
      return M.getValue(p4, 'i32');
    },
    linkType(i) {
      M._EN_getlinktype(P, i, p4);
      return M.getValue(p4, 'i32');
    },
    linkNodes(i) {
      M._EN_getlinknodes(P, i, p4, p8);
      return [M.getValue(p4, 'i32'), M.getValue(p8, 'i32')];
    },
    nv(i, k) {
      M._EN_getnodevalue(P, i, k, p8);
      return M.getValue(p8, 'double');
    },
    lv(i, k) {
      M._EN_getlinkvalue(P, i, k, p8);
      return M.getValue(p8, 'double');
    },
    snv: (i, k, v) => ck(M._EN_setnodevalue(P, i, k, v), 'setnode'),
    slv: (i, k, v) => ck(M._EN_setlinkvalue(P, i, k, v), 'setlink'),
    time: (k, v) => ck(M._EN_settimeparam(P, k, v), 'time'),
    qual: () => {
      const q = str('age');
      ck(M._EN_setqualtype(P, 2, q, q, q), 'qual');
    },
    openH: () => ck(M._EN_openH(P), 'openH'),
    initH: (f) => ck(M._EN_initH(P, f), 'initH'),
    runH() {
      ck(M._EN_runH(P, p4), 'runH');
      return M.getValue(p4, 'i32');
    },
    nextH() {
      ck(M._EN_nextH(P, p4), 'nextH');
      return M.getValue(p4, 'i32');
    },
    closeH: () => M._EN_closeH(P),
    openQ: () => ck(M._EN_openQ(P), 'openQ'),
    initQ: (f) => ck(M._EN_initQ(P, f), 'initQ'),
    runQ() {
      ck(M._EN_runQ(P, p4), 'runQ');
      return M.getValue(p4, 'i32');
    },
    nextQ() {
      ck(M._EN_nextQ(P, p4), 'nextQ');
      return M.getValue(p4, 'i32');
    },
    closeQ: () => M._EN_closeQ(P),
  };
}
