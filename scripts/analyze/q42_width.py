# -*- coding: utf-8 -*-
"""
q42_width.py — 反查花架椽/脑椽的阵列宽基准（Q42）

问题：檐椽/飞椽的阵列宽基准已定死（pts[2].x 扣减），但花架椽/脑椽逐架不同，
      我按「外端檩 x」算出的 count 普遍**偏大**。庑殿推山 / 歇山收山让上位檩变短，
      所以阵列可能受**内端檩**限制。

方法：golden 里每件都带 array.count 与 array.offset.y，
      「隐含宽度」 W* = count × |offset.y|（因为 spacing = W/count）。
      再拿 W* 与各檩的 x 相减，看哪个基准能对上。
      注意 count = floor((W − cW) / 3DK)，所以 W 落在 [count·3DK+cW, (count+1)·3DK+cW)。

输出每行：type, k_in, k_out, count, W*, 以及 W* 与 pts[k].x 的差值（含 cW 候选）。

用法：
  python scripts/analyze/q42_width.py --dir docs/data/golden2
  python scripts/analyze/q42_width.py --dir docs/data/golden2 --tpl 十字歇山
"""

import os
import json
import glob
import argparse


def inst_of(rec):
    st = rec.get("stack") or []
    return st[0].split("#")[-1] if st else None


def collect(docs):
    out = []
    for d in docs:
        calls = d.get("calls") or {}
        cp = calls.get("dataPurlin.getPurlinPos")
        cr = calls.get("dataRafter.getRafterData")
        if not cp or not cr:
            continue
        purlins = {}
        for rec in cp["records"]:
            i = inst_of(rec)
            if i:
                purlins[i] = rec["ret"]
        seen = set()
        for rec in cr["records"]:
            i = inst_of(rec)
            if not i or i not in purlins:
                continue
            sig = (i, json.dumps(rec["ret"], sort_keys=True)[:2000])
            if sig in seen:
                continue
            seen.add(sig)
            b = rec.get("bdata") or (d.get("buildings") or {}).get(i, {}).get("bdata") or {}
            out.append({
                "template": d["template"], "instance": i,
                "bdata": b, "pts": purlins[i], "items": rec["ret"],
            })
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default="docs/data/golden2")
    ap.add_argument("--tpl", default="")
    ap.add_argument("--type", default="rafter_hua,rafter_ji")
    a = ap.parse_args()

    types = set(a.type.split(","))
    docs = []
    for f in sorted(glob.glob(os.path.join(a.dir, "samples", "*.json"))):
        d = json.load(open(f, encoding="utf-8"))
        if d.get("ok"):
            docs.append(d)

    for g in collect(docs):
        if a.tpl and a.tpl not in g["template"]:
            continue
        b, pts, items = g["bdata"], g["pts"], g["items"]
        dk = float(b.get("DK") or 0) or 1.0
        rs = b.get("roof_style")
        dge = float(b.get("dg_extend") or 0)
        # 檐椽起点索引，与 rafter.ts 一致
        yanIdx = min(2 if (dge > 1e-9 and rs != 8) else 1, len(pts) - 1)

        hua = [it for it in items if str(it.get("type")) in types]
        if not hua:
            continue
        print("\n== %-12s %-14s rs=%s dg=%.3f dk=%.4f  n_pts=%d yanIdx=%d  n_hua=%d" % (
            g["template"][:12], g["instance"][-14:], rs, dge, dk, len(pts), yanIdx, len(hua)))
        print("   pts: " + "  ".join("[%d]x=%.3f y=%.3f z=%.3f" % (k, p[0], p[1], p[2])
                                    for k, p in enumerate(pts)))
        # hua 的顺序 = 从檐向脊
        for j, it in enumerate(hua):
            arr = it.get("array") or {}
            cnt = arr.get("count")
            off = arr.get("offset") or [0, 0, 0]
            if cnt is None:
                continue
            W = cnt * abs(off[1])
            k_out = yanIdx + j          # 外端檩
            k_in = yanIdx + j + 1       # 内端檩
            def gx(k):
                return pts[k][0] if 0 <= k < len(pts) else float("nan")
            print("   %-11s j=%d cnt=%3d off=%+.6f W*=%7.4f | out[%d]x=%7.3f  in[%d]x=%7.3f "
                  "| W-out=%+7.4f W-in=%+7.4f  (dk=%.4f → /dk out=%+.4f in=%+.4f)" % (
                      it.get("type"), j, cnt, off[1], W,
                      k_out, gx(k_out), k_in, gx(k_in),
                      W - gx(k_out), W - gx(k_in),
                      dk, (W - gx(k_out)) / dk, (W - gx(k_in)) / dk))


if __name__ == "__main__":
    main()
