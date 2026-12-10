# -*- coding: utf-8 -*-
"""
verify_cols.py — 用「配对后」的黄金数据复核瓦垄数规则（Q31 收尾 + Q33 验收）

两条候选口径（都在同一个 W 可行区间 [ (cols-½)tw , (cols+½)tw ) 上比较）：

  A. 起翘点口径   W = |roof_qiao_point 在该方向的坐标|
     —— 物理上就是檐口半跨 + 出冲，与内部构件无关
  B. 大连檐口径   W = H + 21DK + dg_extend + 1.5DK·chong
     —— docs/08 的写法（H 取自 getRafterData 的 dly）

判据：把候选 W 代入区间，落在区间内即判 cols 复算正确。
注意 Q33 之前每条记录只留第一次调用，跨屋面混用会让 B 口径出现大量假阴性；
现在配对到 (实例, 方向) 之后应显著改善。

用法：
  python scripts/analyze/verify_cols.py
  python scripts/analyze/verify_cols.py --dir docs/data/golden
"""

import os
import csv
import sys
import argparse
from collections import Counter


def fmt(x, n=4):
    return "—" if x in (None, "") else ("%.*f" % (n, float(x)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default="docs/data/golden")
    ap.add_argument("--show-bad", type=int, default=25)
    a = ap.parse_args()

    cp = os.path.join(a.dir, "pairs-summary.csv")
    if not os.path.exists(cp):
        print("找不到 %s，先跑 golden_pairs.py" % cp)
        return 1
    rows = list(csv.DictReader(open(cp, encoding="utf-8-sig")))

    stat = Counter()
    bad = []
    ladder = Counter()
    for r in rows:
        tw = float(r["tw"] or 0)
        cols = float(r["tile_cols"] or 0)
        if not tw or not cols:
            stat["skip"] += 1
            continue
        lo, hi = (cols - 0.5) * tw, (cols + 0.5) * tw
        q = r.get("qiao_x") if r["direction"] == "X" else r.get("qiao_y")
        H = r.get("H_dly")

        okq = None
        if q not in (None, "", "None"):
            okq = lo <= float(q) <= hi
            stat["q_total"] += 1
            stat["q_hit" if okq else "q_miss"] += 1

        okh = None
        if H not in (None, "", "None"):
            okh = lo <= float(H) <= hi
            stat["h_total"] += 1
            stat["h_hit" if okh else "h_miss"] += 1

        # 斗口整数刻度：c = W - H，看 (c - dg_extend - 1.5·DK·chong)/DK 是否为整数
        DK = float(r["DK"] or 0)
        dg = r.get("dg_style")
        if DK and H not in (None, "", "None"):
            c_lo = lo - float(H)
            c_hi = hi - float(H)
            k_lo, k_hi = c_lo / DK, c_hi / DK
            k_int = None
            for k in range(int(k_lo) - 1, int(k_hi) + 2):
                if k_lo <= k <= k_hi:
                    k_int = k
                    break
            if k_int is not None:
                ladder[k_int] += 1

        if okq is False or okh is False:
            bad.append((r, lo, hi, q, okq, H, okh))

    def rate(hit, tot):
        return "%.1f%%" % (100.0 * hit / tot) if tot else "—"

    print("== 配对后复核（%d 个 实例×方向 点）==" % len(rows))
    print("  起翘点口径 W=qiao : %s 命中 / %s 有点位  = %s" % (
        stat["q_hit"], stat["q_total"], rate(stat["q_hit"], stat["q_total"])))
    print("  大连檐口径 W=H+…  : %s 命中 / %s 有 dly = %s" % (
        stat["h_hit"], stat["h_total"], rate(stat["h_hit"], stat["h_total"])))
    print()
    print("== (W-H)/DK 落在整数刻度的分布（前 12）==")
    for k, n in ladder.most_common(12):
        print("   k=%3d  %d 次" % (k, n))

    if bad:
        print()
        print("== 未命中明细（前 %d）==" % a.show_bad)
        for r, lo, hi, q, okq, H, okh in bad[:a.show_bad]:
            print("  %-22s %-10s %s cols=%-3s tw=%.4f 区间[%.3f,%.3f] qiao=%s %s dly=%s %s" % (
                r["template"][:22], r["instance"][-10:], r["direction"],
                r["tile_cols"], float(r["tw"]), lo, hi,
                fmt(q, 4), "✓" if okq else "✗",
                fmt(H, 4), "✓" if okh else "✗"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
