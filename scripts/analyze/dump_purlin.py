"""dump_purlin.py — 打印黄金库每个实例的檩位实测值 + 柱网/屋顶参数，用于逐类诊断"""
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from verify_purlin import net_x, net_y, steps_of, coefs_of  # noqa


def main():
    ap_dir = "docs/data/golden"
    only = sys.argv[1] if len(sys.argv) > 1 else None
    rows = []
    seen = set()
    for f in sorted(glob.glob(os.path.join(ap_dir, "samples", "*.json"))):
        d = json.load(open(f, encoding="utf-8"))
        if not d.get("ok"):
            continue
        c = (d.get("calls") or {}).get("dataPurlin.getPurlinPos")
        if not c:
            continue
        for rec in c["records"]:
            pts = rec["ret"]
            inst = rec["stack"][0].split("#")[-1] if rec.get("stack") else "?"
            key = (d["template"], inst, json.dumps(pts))
            if key in seen:
                continue
            seen.add(key)
            bib = (d.get("buildings") or {}).get(inst) or {}
            b = bib.get("bdata") or d["bdata"]
            if only and only not in d["template"]:
                continue
            rows.append((d["template"], inst, b, pts))

    for tpl, inst, b, pts in rows:
        nx, ny = net_x(b), net_y(b)
        half_x, half_y = (nx[-1] - nx[0]) / 2, (ny[-1] - ny[0]) / 2
        outer_y = ny[-1] - ny[-2] if len(ny) > 1 else 0
        dk, rc = b["DK"], int(b["rafter_count"])
        n, rs = rc // 2, int(b["roof_style"])
        ss = steps_of(b, half_y, n, outer_y)
        cs = coefs_of(b, n)
        print("=" * 100)
        print("%s  [%s]" % (tpl, inst))
        print("  rs=%s DK=%.4f rc=%d n=%d hallway=%s juzhe=%s tuishan=%s shoushan=%s dg_style=%s dg_ext=%.4f use_dg=%s"
              % (rs, dk, rc, n, b.get("use_hallway"), b.get("juzhe"), b.get("tuishan"),
                 b.get("shoushan"), b.get("dg_style"), b["dg_extend"], b.get("use_dg")))
        print("  x_rooms=%s y_rooms=%s x=%s y=%s" % (
            b["x_rooms"], b["y_rooms"],
            [b["x_1"], b["x_2"], b["x_3"], b["x_4"]],
            [b["y_1"], b["y_2"], b["y_3"]]))
        print("  half_x=%.5f half_y=%.5f outerBayY=%.5f  netY=%s"
              % (half_x, half_y, outer_y, [round(v, 4) for v in ny]))
        print("  steps=%s" % [round(v, 6) for v in ss])
        print("  coefs=%s" % cs)
        print("  pts=%d" % len(pts))
        for i, p in enumerate(pts):
            print("    [%d] x=%-10.5f y=%-10.5f z=%-10.5f  dy=%s  dz=%s"
                  % (i, p[0], p[1], p[2],
                     ("%.5f" % (p[1] - pts[i - 1][1])) if i else "-",
                     ("%.5f" % (p[2] - pts[i - 1][2])) if i else "-"))


if __name__ == "__main__":
    main()
