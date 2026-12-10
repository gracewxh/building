#!/usr/bin/env python
"""q43_lr.py — 两山（side=LR）椽件的结构反查

用法：
    python scripts/analyze/q43_lr.py              # 逐实例打印关键量
    python scripts/analyze/q43_lr.py --check      # 只跑断言，返回码非 0 表示有反例

它回答四个问题（对应 docs/11 §2.8~2.10 的结论）：

  1. LR 檐椽的内端是不是 `(pts[yIdx].x, spacing_lr/2, pts[yIdx].z + 2.75·DK)`？
  2. LR 檐椽的 `L` 是不是与 FB 檐椽逐位相等（= 水平投影 H = yEave − p1st.y）？
  3. LR 的铺开宽 `W_lr` 是不是 `pts[yIdx].y`，份数是不是 `floor(W_lr / 3·DK)`？
  4. 山面按架续椽，是不是「上位檩的 x 继续变短」才续？

判据：位置类残差 < 1e-5 m；份数类允许 ±1（golden 是 float32 快照，见 docs/11 Q48）。
"""

from __future__ import annotations

import argparse
import glob
import json
import math
import os
import sys

DEFAULT_DIR = "docs/data/golden2"


def axis(rot):
    """与 `rafterSeg` 同一套旋转约定：基轴 (1,0,0)，R = Rz(rz)·Ry(ry)·Rx(rx)。"""
    rx, ry, rz = (list(rot) + [0, 0, 0])[:3]
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    v = (cy, 0.0, -sy)
    x = cz * v[0] - sz * v[1]
    y = sz * v[0] + cz * v[1]
    z = v[2]
    n = math.sqrt(x * x + y * y + z * z) or 1.0
    return (x / n, y / n, z / n)


def endpoints(item):
    """把 location / rotation / dimensions 还原成两个端点。"""
    L = float(item["dimensions"][0])
    a = axis(item["rotation"])
    c = item["location"]
    return (
        [c[i] - L / 2 * a[i] for i in range(3)],
        [c[i] + L / 2 * a[i] for i in range(3)],
    )


def iter_instances(golden_dir):
    """按 building 实例配对 getPurlinPos 与 getRafterData（靠 stack 的 `#` 后缀）。"""
    for f in sorted(glob.glob(os.path.join(golden_dir, "samples", "*.json"))):
        doc = json.load(open(f, encoding="utf-8"))
        if not doc.get("ok"):
            continue
        cp = doc["calls"].get("dataPurlin.getPurlinPos")
        cr = doc["calls"].get("dataRafter.getRafterData")
        if not cp or not cr:
            continue
        purlins = {}
        for rec in cp["records"]:
            inst = (rec.get("stack") or [""])[0].split("#")[-1]
            purlins[inst] = rec["ret"]
        seen = set()
        for rec in cr["records"]:
            inst = (rec.get("stack") or [""])[0].split("#")[-1]
            b = rec.get("bdata") or {}
            dk = float(b.get("DK") or 0)
            if not dk or inst not in purlins or inst in seen:
                continue
            seen.add(inst)
            yield doc["template"], inst, b, purlins[inst], rec["ret"]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default=DEFAULT_DIR)
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()

    n_inst = 0
    n_pairs = 0
    bad_pos = []
    bad_l = []
    bad_cnt = []
    bad_chain = []

    for tpl, inst, b, pts, ret in iter_instances(args.dir):
        lr = [x for x in ret if x.get("side") == "LR" and x["type"] == "rafter_yan"]
        if not lr:
            continue
        n_inst += 1
        lr = lr[0]
        fb = [x for x in ret if x.get("side") == "FB" and x["type"] == "rafter_yan"]
        dk = float(b["DK"])
        dge = float(b.get("dg_extend") or 0)
        rs = b.get("roof_style")
        y_idx = min(2 if (dge > 1e-9 and rs != 8) else 1, len(pts) - 1)
        p1 = pts[y_idx]

        # ---- 1. 内端位置 ----
        p_in, p_out = endpoints(lr)
        sp = abs(lr["array"]["offset"][1])
        e = (
            p_in[0] - p1[0],
            p_in[1] - sp / 2,
            p_in[2] - (p1[2] + 2.75 * dk),
        )
        if max(abs(v) for v in e) > 1e-5:
            bad_pos.append((tpl, inst, e))

        # ---- 2. L 与 FB 相等 ----
        if fb:
            d = abs(lr["dimensions"][0] - fb[0]["dimensions"][0])
            if d > 1e-5:
                bad_l.append((tpl, inst, d))
            n_pairs += 1

        # ---- 3. 份数 ----
        W = p1[1]
        gap = round(3 * dk, 6)
        want = max(1, math.floor(W / gap))
        got = lr["array"]["count"]
        if want != got:
            bad_cnt.append((tpl, inst, W / dk, W / gap, want, got))

        # ---- 4. 续架判据 ----
        chain = [x for x in ret if x.get("side") == "LR" and x["type"] in ("rafter_hua", "rafter_ji")]
        chain.sort(key=lambda x: -x["location"][0])
        exp = 0
        for i in range(y_idx + 1, len(pts)):
            if not (pts[i][0] < pts[i - 1][0] - 1e-9):
                break
            exp += 1
        if exp != len(chain):
            bad_chain.append((tpl, inst, exp, len(chain)))

    print(f"含两山檐椽的实例：{n_inst}（其中可与 FB 配对的 {n_pairs}）")
    print(f"  内端位置不符       : {len(bad_pos)}")
    print(f"  L 与 FB 不等       : {len(bad_l)}")
    print(f"  份数差（允许 ±1）  : {len(bad_cnt)}")
    print(f"  续架根数不符       : {len(bad_chain)}")

    for name, rows in (("内端", bad_pos), ("L", bad_l), ("份数", bad_cnt), ("续架", bad_chain)):
        for r in rows[:10]:
            print(f"    [{name}] {r[0]} / {r[1]}: {r[2:]}")

    if not args.check:
        return 0
    hard = bad_pos or bad_l or bad_chain
    soft = [r for r in bad_cnt if abs(r[4] - r[5]) > 1]
    if hard or soft:
        print("\n断言失败：存在结构性反例（份数只允许差 1）")
        return 1
    print("\n断言通过：位置 / L / 续架全对；份数仅有 ±1 的浮点边界（Q48）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
