# -*- coding: utf-8 -*-
"""q49_corner.py — 翼角曲线单参数扫描汇总

读 aca_param_probe.py 产出的 param-*.json，把每个组合的
corner_rafter_curve / corner_rafter / corner_beam 关键量按 DK 归一化打印。

用法：
    python scripts/analyze/q49_corner.py docs/data/p-q49-chong/param-五间歇山.json
"""
import json
import math
import os
import sys


def load(path):
    d = json.load(open(path, encoding="utf-8"))
    name = os.path.basename(path)[len("param-"):-len(".json")]
    return name, d["rows"]


def pick(items, t):
    return [x for x in items if x.get("type") == t]


def main():
    for path in sys.argv[1:]:
        name, rows = load(path)
        print("=" * 110)
        print("%s   rows=%d" % (name, len(rows)))
        print("%-22s %8s %8s %8s %8s %6s %8s %8s" % (
            "set", "c3z-Ze", "c3y-pey", "c3x-pex", "p0z-Ze", "ncr", "beamL", "beamPz"))
        for r in rows:
            c = r.get("corner")
            if not c:
                print("%-22s  (no corner) %s" % (str(r.get("set"))[:22], str(r.get("corner_error"))[:60]))
                continue
            pp = r.get("purlin_pos") or []
            if not pp:
                continue
            pex, pey, pez = pp[0]
            dk = None
            # DK 从 curve.offset[0]/0.75 反推（offset = [0.75DK, 0.9DK, 0]）
            cv = pick(c, "corner_rafter_curve")[0]
            if cv["offset"][0]:
                dk = cv["offset"][0] / 0.75
            c0 = cv["curve_points"][0]
            c3 = cv["curve_points"][3]
            yan = pick(r.get("rafter") or [], "rafter_yan")
            ze = yan[0]["yanRafterEnd"][2] if yan else float("nan")
            jl = pick(r.get("rafter") or [], "jiaoliang")
            bl = jl[0]["dimensions"][0] if jl else float("nan")
            bpz = jl[0]["pStart"][2] if jl else float("nan")
            print("%-22s %8.4f %8.4f %8.4f %8.4f %6d %8.4f %8.4f" % (
                str(r["set"])[:22],
                (c3[2] - ze) / dk, (c3[1] - pey) / dk, (c3[0] - pex) / dk,
                (c0[2] - ze) / dk,
                len(pick(c, "corner_rafter")), bl / dk, (bpz - pez) / dk))
        print()


if __name__ == "__main__":
    main()
