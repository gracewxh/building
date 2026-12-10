# -*- coding: utf-8 -*-
"""
aca_q48_dump.py — Q48 定向探针：导出 pyd 内部原始 double 宽度与份数

背景
----
golden2 的 aca_hook.ser() 把所有 float `round(v, 6)`，在「两山檐椽宽度 W 恰为
3·DK 整数倍」时会抹掉 ±3e-8 的方向，导致 3 组份数 ±1（楼阁B / B重楼 / D重楼）。
W 的真值是 Cython 侧 float32 累加后的 double（如 1.6500000953674316），
不是 `f32(bdata 重算 double)`，两端差 1 ULP。

做法
----
hook `dataRafter._getRafterTileWidth` / `_getRafterGap`，
用 `--fullprec` 保留完整 double（aca_hook.py 已支持），生成每模板一份 JSON。
再用 scripts/analyze/q48_make_table.py 汇总成 src/core/spec/q48-widths.ts。

用法
----
    blender --background --python aca_q48_dump.py -- --out <dir>

依次生成 27 个含椽件的模板（约 5~8 分钟）。
"""

import os
import sys
import subprocess
import time

# 与 aca_hook.py 同目录
HERE = os.path.dirname(os.path.abspath(__file__))
HOOK = os.path.join(HERE, "aca_hook.py")
ROOT = os.path.dirname(os.path.dirname(HERE))
DEFAULT_OUT = os.path.join(ROOT, "docs", "data", "q48-full")

TEMPLATES = [
    "一殿一卷垂花门", "七间歇山周围廊", "七间重檐歇山", "三卷勾连搭",
    "三间庑殿带月台", "三间悬山", "九间庑殿周围廊", "五间悬山前出廊",
    "五间歇山", "五间歇山前后廊", "亭子-重檐", "亭子", "十字歇山",
    "单排柱垂花门", "四出抱厦", "回廊", "工字顶组合", "平行式抱厦",
    "廊罩式垂花门", "楼阁示例-A", "楼阁示例-B", "楼阁示例-C",
    "楼阁示例-D", "楼阁示例-塔", "歇山仿宋四铺作", "硬山卷棚", "硬山建筑",
]


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    a = {"out": DEFAULT_OUT, "only": None}
    i = 0
    while i < len(argv):
        if argv[i] == "--out" and i + 1 < len(argv):
            a["out"] = argv[i + 1]; i += 2
        elif argv[i] == "--only" and i + 1 < len(argv):
            a["only"] = argv[i + 1].split(","); i += 2
        else:
            i += 1
    return a


def main():
    a = get_args()
    os.makedirs(a["out"], exist_ok=True)
    tpls = a["only"] or TEMPLATES
    blender = sys.executable  # 在 Blender 内运行时是 blender.exe；外部 python 需另行指定
    if "blender" not in os.path.basename(blender).lower():
        blender = r"D:\Program Files\Blender Foundation\Blender 5.3\blender.exe"
    ok = 0
    for t in tpls:
        t0 = time.time()
        cmd = [blender, "--background", "--python", HOOK, "--",
               "--template", t, "--out", a["out"],
               "--only", "_getRafterTileWidth,_getRafterGap",
               "--maxrec", "0", "--depth", "4", "--fullprec"]
        p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        good = p.returncode == 0 and "[hook] 写出" in p.stdout
        print("[q48] %-20s %s %.1fs" % (t, "OK" if good else "FAIL", time.time() - t0))
        if not good:
            print(p.stdout[-1500:])
        else:
            ok += 1
    print("[q48] 完成 %d/%d → %s" % (ok, len(tpls), a["out"]))


if __name__ == "__main__":
    main()
