"""Checks a stored plan with the EPA's own build of EPANET 2.2, which ships with the Python package WNTR.

It shares no code with src/. It reads a network file and the list of closures, and measures again:
who is still joined to a source, lowest and highest everyday pressure, and what a hydrant can draw at every lived-in block.

    pip install wntr
    python tools/native.py                # all nine towns, half of the blocks empty
    python tools/native.py ky6            # one town
    python tools/native.py ky6 0.3        # 30% of the blocks lived in
"""
import json, os, sys, tempfile
from ctypes import byref, c_double, c_int, c_long

from wntr.epanet.toolkit import ENepanet

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
GPM = [448.831, 1, 694.444, 832.67, 226.286, 15.8503, 0.264172, 183.454, 4.40287, 0.183453, 15850.3]
NORMAL, HIGH, FIRE, NEED = 30.0, 150.0, 20.0, 500.0  # psi, psi, psi, gallons a minute


class Net:
    """One copy of the network inside the EPA engine."""

    def __init__(self, name, empty, plan):
        self.en = ENepanet()
        out = tempfile.mktemp()
        self.en.ENopen(f"{ROOT}/networks/{name}.inp", out + ".rpt", out + ".bin")
        self.lib, self.P = self.en.ENlib, self.en._project
        self.N, self.L, patterns = self.count(0), self.count(2), self.count(3)
        units = c_int()
        self.call("getflowunits", byref(units))
        self.gpm = GPM[units.value]
        self.psi = 1 if units.value < 5 else 1 / 0.70307
        self.junctions = [i for i in range(1, self.N + 1) if self.kind(i) == 0]
        self.homes = [i for i in self.junctions if self.base(i) * self.gpm > 1e-3]
        self.factors = [[self.value("getpatternvalue", k, t) for t in range(1, self.length(k) + 1)] for k in range(1, patterns + 1)]
        self.busiest = self.busiest_period()
        for i in empty:
            for d in range(1, self.demands(i) + 1):
                self.call("setbasedemand", i, d, c_double(0))
        for g in plan:
            for link in g["p"]:
                self.call("setlinkvalue", link, 4, c_double(0))  # initial status: closed
            if g["k"] == "trim":  # a tank filled to half of its band
                low, top, level = (self.value("getnodevalue", g["t"], k) for k in (20, 21, 8))
                half = low + (top - low) / 2
                self.call("setnodevalue", g["t"], 8, c_double(min(level, half - (half - low) * 0.1)))
                self.call("setnodevalue", g["t"], 21, c_double(half))

    def call(self, name, *args):
        code = getattr(self.lib, "EN_" + name)(self.P, *args)
        if code > 100:
            raise RuntimeError(f"EPANET error {code} in {name}")

    def value(self, name, *args):
        v = c_double()
        self.call(name, *args, byref(v))
        return v.value

    def integer(self, name, *args):
        v = c_int()
        self.call(name, *args, byref(v))
        return v.value

    count = lambda self, k: self.integer("getcount", k)
    kind = lambda self, i: self.integer("getnodetype", i)
    demands = lambda self, i: self.integer("getnumdemands", i)
    length = lambda self, k: self.integer("getpatternlen", k)
    base = lambda self, i: sum(self.value("getbasedemand", i, d) for d in range(1, self.demands(i) + 1))
    pressure = lambda self, i: self.value("getnodevalue", i, 11) * self.psi

    def busiest_period(self):
        use = {}
        for i in self.homes:
            for d in range(1, self.demands(i) + 1):
                k = self.integer("getdemandpattern", i, d)
                use[k] = use.get(k, 0) + self.value("getbasedemand", i, d)
        total = lambda t: sum(q * (self.factors[k - 1][t % len(self.factors[k - 1])] if k else 1) for k, q in use.items())
        return max(range(max([1] + [len(f) for f in self.factors])), key=lambda t: round(total(t), 6))

    def everyday(self, blocks, days=10, window=6):
        """Lowest and highest hourly pressure at each block over the last days of a run, repeated until every tank starts and ends at the same level."""
        tanks = [i for i in range(1, self.N + 1) if self.kind(i) == 2]
        for k, v in ((0, days * 86400), (1, 3600), (5, 3600), (6, 0)):
            self.call("settimeparam", k, c_long(v))
        for _ in range(5):
            start = [self.value("getnodevalue", k, 8) for k in tanks]
            low, top, t, step = dict.fromkeys(blocks, 1e9), dict.fromkeys(blocks, 0), c_long(), c_long(1)
            self.call("openH"), self.call("initH", 0)
            while step.value > 0:
                self.call("runH", byref(t))
                if t.value >= (days - window) * 86400 and t.value % 3600 == 0:
                    for i in blocks:
                        p = self.pressure(i)
                        low[i], top[i] = min(low[i], p), max(top[i], p)
                end = [self.value("getnodevalue", k, 10) - self.value("getnodevalue", k, 0) for k in tanks]
                self.call("nextH", byref(step))
            self.call("closeH")
            if all(abs(a - b) < 0.1 for a, b in zip(start, end)):
                break
            for k, v in zip(tanks, end):
                bottom, brim = (self.value("getnodevalue", k, j) for j in (20, 21))
                self.call("setnodevalue", k, 8, c_double(min(brim - 0.001, max(bottom + 0.001, v))))
        return low, top

    def hydrants(self, blocks):
        """Draws 500 gallons a minute at one block after another. Returns the lowest pressure left at any lived-in block, and the water drawn."""
        for k, f in enumerate(self.factors, 1):
            self.call("setpatternvalue", k, 1, c_double(f[self.busiest % len(f)]))
        self.call("settimeparam", 0, c_long(0))
        self.call("setoption", 1, c_double(1e-4))  # solve the flows finely: L-Town's file accepts errors of several psi
        slot, t, left, drawn = {}, c_long(), {}, {}
        self.call("addpattern", b"hydrant500")  # a new pattern is a constant 1
        for i in blocks:  # an entry of its own, so that no pattern scales the hydrant
            self.call("adddemand", i, c_double(0), b"hydrant500", b"")
            slot[i] = self.demands(i)
        self.call("openH"), self.call("initH", 0), self.call("runH", byref(t))
        before = {i: self.value("getnodevalue", i, 9) * self.gpm for i in blocks}
        for i in blocks:
            self.call("setbasedemand", i, slot[i], c_double(NEED / self.gpm))
            self.call("initH", 0), self.call("runH", byref(t))
            left[i] = min(self.pressure(j) for j in blocks)
            drawn[i] = self.value("getnodevalue", i, 9) * self.gpm - before[i]
            self.call("setbasedemand", i, slot[i], c_double(0))
        self.call("closeH")
        return left, drawn

    def joined(self, blocks):
        """Blocks that an open path still joins to a reservoir."""
        near = {}
        for l in range(1, self.L + 1):
            a, b = c_int(), c_int()
            self.call("getlinknodes", l, byref(a), byref(b))
            if self.integer("getlinktype", l) > 1 or self.value("getlinkvalue", l, 4) > 0:
                near.setdefault(a.value, []).append(b.value), near.setdefault(b.value, []).append(a.value)
        queue = [i for i in range(1, self.N + 1) if self.kind(i) == 1]
        seen = set(queue)
        for i in queue:
            for j in near.get(i, []):
                if j not in seen:
                    seen.add(j), queue.append(j)
        return [i for i in blocks if i in seen]


def main(name, left):
    stored = json.load(open(f"{ROOT}/results/{name}.json"))
    level = min(stored["lv"], key=lambda l: abs(l["left"] - left))
    order = stored["order"]
    gone = int(len(order) * (1 - level["left"]) + 0.5)
    empty, blocks = order[:gone], order[gone:]
    print(f"{name}, {level['left']:.0%} of the blocks lived in: {len(blocks)} blocks, {level['rest']['rest']:.0%} of the pipe resting")
    make = lambda plan: Net(name, empty, plan)
    plan = level["groups"]
    joined = len(make(plan).joined(blocks))
    (was, was_top), (now, now_top) = make([]).everyday(blocks), make(plan).everyday(blocks)
    owed = {i: NORMAL if p >= NORMAL else FIRE if p >= FIRE else p - 1 for i, p in was.items()}
    weak = [i for i in blocks if now[i] < owed[i] - 0.05]
    high = [i for i in blocks if now_top[i] > max(HIGH, was_top[i] + max(1, 0.01 * was_top[i])) + 0.05]
    (a, _), (b, drawn) = make([]).hydrants(blocks), make(plan).hydrants(blocks)
    had = [i for i in blocks if a[i] >= FIRE]
    lost = [i for i in had if b[i] < FIRE]
    print(f"  joined to a source: {joined} of {len(blocks)}")
    print(f"  lowest everyday pressure: {min(was.values()):.1f} psi with every pipe open, {min(now.values()):.1f} with pipes resting. Below what they are owed: {len(weak)}")
    print(f"  highest everyday pressure: {max(was_top.values()):.1f} psi with every pipe open, {max(now_top.values()):.1f} with pipes resting. Pushed above {HIGH:.0f}, or higher than before: {len(high)}")
    print(f"  water really drawn at the hydrants: {min(drawn.values()):.1f} to {max(drawn.values()):.1f} gallons a minute")
    print(f"  fire flow possible before: {len(had)} blocks. Lost: {len(lost)}")
    return joined == len(blocks) and not weak and not high and not lost


if __name__ == "__main__":
    names = [sys.argv[1]] if len(sys.argv) > 1 else [f[:-5] for f in sorted(os.listdir(f"{ROOT}/results"))]
    good = [main(n, float(sys.argv[2]) if len(sys.argv) > 2 else 0.5) for n in names]
    sys.exit(0 if all(good) else 1)
