# -*- coding: utf-8 -*-
"""
aca_param_probe.py — 参数化探针（不重建几何，直接重算数据层）

为什么需要它：
  golden / sweep 每换一组参数都要重建整栋建筑（8~60 秒），而且几何是重建后的产物。
  但 acaEngine 的 data 层是纯函数（bData 进，dict 出），改完 bData 直接再调一次即可，
  一次调用只要毫秒级。

  这是解「tile_cols 怎么算」这类规则的唯一高效手段：固定其他参数，只扫一个，看输出怎么变。

用法：
  blender --background --python aca_param_probe.py -- \
      --base "三间悬山" --set x_2=3.0,3.5,4.0,4.5,5.0,6.0 --getGrid \
      --out "D:/桌面/blender古建筑/docs/data/probe-param"

  --base  基准模板（只用来加载资产 + 拿一份合法 bData）
  --set   key=v1,v2,v3  可多次给，多个 key 会做笛卡尔积
  --getGrid  额外跑瓦面网格（慢一点，要构造上游数据）
"""

import bpy
import sys
import os
import json
import time
import importlib
import itertools
import traceback

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)
import aca_hook as H   # noqa: E402

ENUM_KEYS = ("roof_style", "dg_style", "juzhe", "tile_color")


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    a = {"base": "三间悬山", "set": {}, "getGrid": False,
         "out": r"D:/桌面/blender古建筑/docs/data/probe-param"}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k == "--base" and i + 1 < len(argv):
            a["base"] = argv[i + 1]; i += 2
        elif k == "--set" and i + 1 < len(argv):
            kv = argv[i + 1]
            if "=" in kv:
                key, vals = kv.split("=", 1)
                a["set"][key.strip()] = [x.strip() for x in vals.split(",") if x.strip()]
            i += 2
        elif k == "--getGrid":
            a["getGrid"] = True; i += 1
        elif k == "--out" and i + 1 < len(argv):
            a["out"] = argv[i + 1]; i += 2
        else:
            i += 1
    return a


def mods():
    m = {}
    for n in ("dataPurlin", "dataRafter", "dataRafterCorner", "dataTile",
              "dataRidge", "dataPlatform", "dataDougong", "dataBeam",
              "dataPillar", "dataWall", "dataDoor", "dataFang", "dataBalcony",
              "dataModel", "dataBuilding"):
        m[n] = importlib.import_module("ACA Builder.acaEngine.%s" % n)
    return m


def tile_dim_data(bd):
    """复刻 buildRooftile.py:198 __getTileDimData（明文，直接抄）"""
    aData = bpy.context.scene.ACA_temp
    tileScale = bd.DK / 0.08 * bd.tile_scale
    bd['tile_width'] = aData.dripTile_source.dimensions.x * tileScale
    bd['tile_length'] = aData.circularTile_source.dimensions.y * tileScale
    bd['tile_width_real'] = bd['tile_width']
    return {
        'tile_length': aData.circularTile_source.dimensions.y * tileScale,
        'tile_height': aData.circularTile_source.dimensions.z * tileScale,
        'tile_scale': tileScale,
        'ridge_top_length': aData.ridgeTop_source.dimensions.x * tileScale,
        'ridge_top_height': aData.ridgeTop_source.dimensions.z * tileScale,
        'ridge_front_length': aData.ridgeFront_source.dimensions.x * tileScale,
        'ridge_front_height': aData.ridgeFront_source.dimensions.z * tileScale,
        'ridge_back_length': aData.ridgeBack_source.dimensions.x * tileScale,
        'ridge_end_length': aData.ridgeEnd_source.dimensions.x * tileScale,
        'ridge_end_height': aData.ridgeEnd_source.dimensions.z * tileScale,
        'chiwen_length': aData.chiwen_source.dimensions.x * tileScale,
        'eave_tile_width': aData.eaveTile_source.dimensions.x * tileScale,
        'eave_tile_length': aData.eaveTile_source.dimensions.y * tileScale,
        'drip_tile_width': aData.dripTile_source.dimensions.x * tileScale,
        'circular_tile_height': aData.circularTile_source.dimensions.z * tileScale,
        'paoshou_lengths': [
            getattr(aData, "paoshou_%d_source" % i).dimensions.x * tileScale
            for i in range(11)
        ],
    }


def r6(o):
    """递归四舍五入到 6 位，便于逐字段差分

    pyd 返回的坐标是 bpy Vector / numpy scalar，不是 list，
    必须用「有 __len__ 且可下标」来识别序列，否则 json.dump 会中途抛错、写出半截文件。
    """
    if o is None or isinstance(o, (bool, str, int)):
        return o
    if isinstance(o, float):
        return round(o, 6)
    if isinstance(o, dict):
        return {k: r6(v) for k, v in o.items()}
    if hasattr(o, "__len__") and hasattr(o, "__getitem__"):
        try:
            return [r6(x) for x in o]
        except Exception:
            pass
    try:
        return round(float(o), 6)
    except Exception:
        return str(o)


def pipeline(M, bd, want_grid=False):
    """按依赖链跑一遍数据层（这就是 TS 端要实现的执行图）

    注意：acaEngine 的函数都带 verify_packed 装饰器，要求 acaData 是 packed 形式。
    build*.py 在调用前都会先 dataModel.pack(bData)，然后整条链都用 packed 对象。
    这也是为什么改完参数必须重新 pack —— pack 是快照。
    """
    bd = M["dataModel"].pack(bd)
    out = {}
    # tileDim 是明文公式，先算（会往 bData 回写 tile_width / tile_length）
    td = tile_dim_data(bd)
    out["tile_dim"] = {k: (v if not isinstance(v, list) else [round(x, 6) for x in v])
                       for k, v in td.items()}
    out["tile_width"] = float(td["drip_tile_width"])
    M["dataPurlin"].clampShoushan(bd)
    out["shoushan"] = float(bd.shoushan)
    out["lift_ratio"] = list(M["dataPurlin"].getLiftRatio(bd))
    pos = M["dataPurlin"].getPurlinPos(bd)
    out["purlin_pos"] = [list(map(float, p)) for p in pos]
    try:
        pd = M["dataPurlin"].getPurlinData(bd, float(bd.shoushan))
        out["purlin_n"] = len(pd)
        out["purlin_types"] = [str(x.get("type")) for x in pd]
    except Exception:
        out["purlin_data_error"] = traceback.format_exc(limit=2)

    # rs=5（重檐下檐）等特例在椽层可能抛 IndexError，逐步容错，保证上游数据不丢
    rpos = None
    try:
        rpos = M["dataRafter"].getRafterPos(bd, pos)
        out["rafter_pos"] = [list(map(float, p)) for p in rpos]
    except Exception:
        out["rafter_pos_error"] = traceback.format_exc(limit=2)
    rd = None
    if rpos is not None:
        try:
            # 签名是 (bData, rafterPos, purlinPos) —— 由 golden 记录的入参对象反推
            rd = M["dataRafter"].getRafterData(bd, rpos, pos)
            out["rafter_n"] = len(rd)
            out["rafter"] = [r6(x) for x in rd]
        except Exception:
            out["rafter_error"] = traceback.format_exc(limit=2)

    # T5 翼角：getCornerRafterData(bData, purlinPos, rafterPos, rafterData)
    if rpos is not None and rd is not None:
        try:
            cd = M["dataRafterCorner"].getCornerRafterData(bd, pos, rpos, rd)
            out["corner"] = [r6(x) for x in cd]
        except Exception:
            out["corner_error"] = traceback.format_exc(limit=2)

    if want_grid and rd is None:
        out["grid_error"] = "no rafterData"
    elif want_grid:
        try:
            gd = M["dataTile"].getGridData(bd, rd, rpos, td)
            out["grid"] = [{
                "direction": g.get("direction"),
                "tile_cols": g.get("tile_cols"),
                "tile_rows": g.get("tile_rows"),
                "eave_pts": [list(map(float, p)) for p in
                             (g.get("eave_curve") or {}).get("curve_points", [])],
                "side_pts": [list(map(float, p)) for p in
                             (g.get("side_curve") or {}).get("curve_points", [])],
                "tile_pts": [list(map(float, p)) for p in
                             (g.get("tile_curve") or {}).get("curve_points", [])],
            } for g in gd]
        except Exception:
            out["grid_error"] = traceback.format_exc(limit=2)
        try:
            rg = M["dataRidge"].getRidgeData(bd, rpos, pos, rd, td)
            out["ridge"] = [{
                "type": r.get("type"),
                "length": r.get("length"),
                "array_count": r.get("array_count"),
                "array_span": r.get("array_span"),
                "array_length": r.get("array_length"),
                "paoshou_count": r.get("paoshou_count"),
            } for r in rg]
        except Exception:
            out["ridge_error"] = traceback.format_exc(limit=2)
    return out


def set_param(bd, key, raw):
    if key in ENUM_KEYS:
        setattr(bd, key, str(raw))
        return
    try:
        v = float(raw)
        if v.is_integer() and key.endswith(("_rooms", "_count")):
            v = int(v)
        bd[key] = v
    except ValueError:
        bd[key] = raw


def main():
    args = get_args()
    os.makedirs(args["out"], exist_ok=True)
    H.patch_redraw()

    print("[probe] 建基准建筑: %s" % args["base"])
    b = H.add_building(args["base"])
    if b is None:
        print("[probe] !! 建建筑失败")
        return
    bd = b.ACA_data
    M = mods()

    keys = sorted(args["set"])
    grid = [args["set"][k] for k in keys] or [()]
    combos = list(itertools.product(*grid))
    print("[probe] 组合数 %d，扫: %s" % (len(combos), {k: args["set"][k] for k in keys}))

    rows = []
    for n, combo in enumerate(combos, 1):
        t0 = time.time()
        applied = {}
        for k, v in zip(keys, combo):
            try:
                set_param(bd, k, v)
                applied[k] = v
            except Exception as e:
                applied[k] = "ERR:%r" % e
        try:
            r = pipeline(M, bd, want_grid=args["getGrid"])
        except Exception:
            r = {"error": traceback.format_exc(limit=3)}
        row = {"i": n, "set": applied, "dur_ms": round((time.time() - t0) * 1000, 1)}
        row.update(r)
        rows.append(row)
        g = r.get("grid")
        if g:
            print("[probe] %3d %-34s cols=%s rows=%s" % (
                n, str(applied)[:34],
                [x["tile_cols"] for x in g], [x["tile_rows"] for x in g]))
        else:
            print("[probe] %3d %-34s purlin_n=%s" % (
                n, str(applied)[:34], r.get("purlin_n")))

    p = os.path.join(args["out"], "param-%s.json" % args["base"])
    with open(p, "w", encoding="utf-8") as f:
        json.dump({"base": args["base"], "rows": rows}, f, ensure_ascii=False, indent=1)
    print("[probe] → %s" % p)


if __name__ == "__main__":
    main()
