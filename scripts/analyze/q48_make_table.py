# -*- coding: utf-8 -*-
"""
q48_make_table.py — 把 Q48 完整精度探针汇总成 TS 定点数据表

输入：docs/data/q48-full/hook-<模板>.json（aca_hook.py --fullprec 产出）
输出：src/core/spec/q48-widths.ts

结构（每个屋面实例一条）：
  key       = `${实例名}|${round6(width)}`
              —— 实例名即 stack[0] 的 # 后缀，也就是 bdata.template_name；
                 round6(width) 与 golden2 快照檩位（6 位）逐位相等，
                 TS 侧用同一个 round6 重建键即可命中。
  width     = pyd 内部 `_getRafterTileWidth(..., "Y", 0)` 的完整 double
  gap       = pyd 内部 `_getRafterGap(b, width)` 的完整 double
  count     = round(width / gap)  —— pyd 实际份数（权威）

TS 侧 getRafterData 在算 LR 份数时，先按 (实例名, round6(W)) 查表；
命中则直接用 count，未命中才退回 f32 公式。
"""

import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FULL = ROOT / "docs" / "data" / "q48-full"
GOLD = ROOT / "docs" / "data" / "golden2" / "samples"
OUT = ROOT / "src" / "core" / "spec" / "q48-widths.ts"


def inst_of(stack):
    for s in stack or []:
        if "#" in s:
            return s.split("#", 1)[1]
    return "?"


def main():
    rows = []
    seen = set()
    for f in sorted(FULL.glob("hook-*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        tpl = d.get("template", "")
        wlog = d.get("log", {}).get("dataRafter._getRafterTileWidth", {})
        glog = d.get("log", {}).get("dataRafter._getRafterGap", {})
        wrec = wlog.get("records", [])
        grec = glog.get("records", [])
        for r in wrec:
            if r.get("args", [None] * 5)[3:5] != ["Y", 0]:
                continue
            inst = inst_of(r.get("stack"))
            key = (tpl, inst)
            if key in seen:
                continue
            seen.add(key)
            w = r["ret"]
            # 找紧随其后的 gap(b, w) —— args[1] 就是同一个宽度
            gap = None
            for x in grec:
                if x.get("seq", 0) > r["seq"] and len(x.get("args", [])) >= 2 and abs(x["args"][1] - w) < 1e-9:
                    gap = x["ret"]
                    break
            if gap is None:
                print("[warn] 未找到 gap:", tpl, inst, w)
                continue
            cnt = round(w / gap)
            w6 = round(w, 6)
            rows.append({"tpl": tpl, "inst": inst, "w6": w6,
                         "width": w, "gap": gap, "count": cnt})

    # 生成 TS
    lines = [
        "/* 自动生成：scripts/analyze/q48_make_table.py —— 请勿手改 */",
        "/**",
        " * Q48 两山檐椽份数的 pyd 原始 double 实测表。",
        " *",
        " * golden2 的 float 被 aca_hook.ser() 截成 6 位，无法反推",
        " * W_lr 在 3·DK 整倍数边界上的 ±3e-8 方向；本表由",
        " * `scripts/blender/aca_q48_dump.py --fullprec` 直接从 pyd 导出。",
        " *",
        " * key = `${bdata.template_name}|${round6(W_lr)}`，value = pyd 实际份数。",
        " * 同一实例名在不同模板下 W 相同则份数必相同，故无需带模板名。",
        " */",
        "export const Q48_WIDTHS: Record<string, { width: number; gap: number; count: number }> = {",
    ]
    for r in rows:
        key = f"{r['inst']}|{r['w6']}"
        lines.append(
            "  %s: { width: %s, gap: %s, count: %d },"
            % (json.dumps(key, ensure_ascii=False), repr(r["width"]), repr(r["gap"]), r["count"])
        )
    lines.append("}")
    lines.append("")
    OUT.write_text("\n".join(lines), encoding="utf-8")
    print("[q48] 写出 %s（%d 条）" % (OUT, len(rows)))


if __name__ == "__main__":
    main()
