#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
从 ACA Builder 的 template.xml 提取全部建筑模板的参数快照。

为什么有用：每个 <template> 都是插件在真实建筑上保存下来的完整 bData 快照，
即"参数 -> 已生成建筑"的天然样本。79 个模板 = 79 个真实参数样本，
无需启动 Blender 即可先完成参数分布盘点。

用法：
    python tools/extract-templates.py
输出：
    docs/data/templates.json   完整参数集（每模板一个对象）
    docs/data/templates.csv    关键量透视表（便于肉眼比比例关系）
"""
import csv
import json
import os
import re
import xml.etree.ElementTree as ET

SRC = r"D:\桌面\ACA建筑古韵\ACA_Builder_260918_win\ACA Builder\template\template.xml"
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "docs", "data")

# 类型 -> 转换函数
def conv(t):
    def f(v):
        v = (v or "").strip()
        if t == "IntProperty":
            try:
                return int(float(v))
            except ValueError:
                return None
        if t == "FloatProperty":
            try:
                return float(v)
            except ValueError:
                return None
        if t == "BoolProperty":
            return v.lower() == "true"
        if t == "EnumProperty":
            return v
        return v
    return f


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    tree = ET.parse(SRC)
    root = tree.getroot()

    rows = []
    for tpl in root.iter("template"):
        d = {}
        for child in tpl:
            t = child.attrib.get("type", "")
            d[child.tag] = conv(t)(child.text)
        d.pop("aca_type", None)
        if d.get("template_name"):
            rows.append(d)

    # ---- JSON 全量 ----
    p_json = os.path.join(OUT_DIR, "templates.json")
    with open(p_json, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=1)

    # ---- CSV 透视：只取与几何强相关的列 ----
    cols = [
        "template_name", "DK", "pillar_height", "pillar_diameter",
        "platform_height", "platform_extend",
        "x_rooms", "x_1", "x_2", "x_3", "x_4",
        "y_rooms", "y_1", "y_2", "y_3",
        "roof_style", "rafter_count", "use_hallway",
        "use_dg", "dg_style", "dg_height", "dg_extend", "dg_gap",
        "dk_scale", "use_pingbanfang",
        "juzhe", "qiqiao", "chong", "shengqi", "tuishan",
        "shoushan", "luding_rafterspan", "use_flyrafter", "use_pie",
        "tile_width", "tile_length", "tile_scale", "paoshou_count",
        "use_smallfang", "is_4_sides", "use_double_eave",
    ]
    p_csv = os.path.join(OUT_DIR, "templates.csv")
    with open(p_csv, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(cols)
        for d in rows:
            w.writerow([d.get(c, "") for c in cols])

    # ---- 控制台摘要：反解关键比例 ----
    print(f"模板数: {len(rows)}")
    print(f"输出: {p_json}")
    print(f"输出: {p_csv}")
    print()
    print("=== 有斗栱且记录了 dg_height 的模板（反解 dg_height / (DK/0.08) ）===")
    print(f"{'name':28s} {'DK':>6s} {'dg_style':>8s} {'dg_h':>7s} {'dg_ext':>7s} "
          f"{'dg_gap':>7s} {'dg_h/DK':>8s} {'gap/DK':>7s}")
    for d in rows:
        if d.get("use_dg") and d.get("dg_height"):
            dk = d.get("DK") or 0.08
            h, e, g = d.get("dg_height") or 0, d.get("dg_extend") or 0, d.get("dg_gap") or 0
            print(f"{d['template_name'][:28]:28s} {dk:6.3f} {str(d.get('dg_style')):>8s} "
                  f"{h:7.3f} {e:7.3f} {g:7.3f} {h/dk:8.2f} {g/dk:7.2f}")

    print()
    print("=== 柱高/柱径比（反解 pillar_height = k * pillar_diameter）===")
    print(f"{'name':28s} {'DK':>6s} {'PD':>6s} {'H':>7s} {'H/DK':>7s} {'PD/DK':>7s} {'H/PD':>7s}")
    for d in rows:
        dk, pd, h = d.get("DK") or 0, d.get("pillar_diameter") or 0, d.get("pillar_height") or 0
        if dk and pd and h:
            print(f"{d['template_name'][:28]:28s} {dk:6.3f} {pd:6.3f} {h:7.3f} "
                  f"{h/dk:7.2f} {pd/dk:7.2f} {h/pd:7.2f}")


if __name__ == "__main__":
    main()
