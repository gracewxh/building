# -*- coding: utf-8 -*-
"""
aca_hook.py — acaEngine 函数级拦截器（黑盒行为逆向的核心工具）

原理：
  插件的架构是 data层(.pyd) → dict → build*.py。
  build*.py 是明文 Python，调用 `dataPurlin.getPurlinPos(...)` 这种模块属性。
  所以只要把模块属性替换成 wrapper，就能在不读源码的前提下，
  完整截获「每个函数收到了什么、返回了什么」。

  这比扫几何反推精确得多：拿到的是原始浮点数，不是测量值。

用法：
  blender --background --python aca_hook.py -- \
      --template 三间悬山 \
      --out "D:/桌面/blender古建筑/docs/data/hook" \
      --depth 4

  --only getGridData,getPurlinPos    只 hook 名字含这些关键字的函数
  --every 5                          每 5 次调用才记录一条（省空间）
"""

import bpy
import sys
import os
import json
import importlib
import traceback

MODULES = [
    "dataPurlin", "dataRafter", "dataRafterCorner", "dataTile", "dataRidge",
    "dataPlatform", "dataDougong", "dataBeam", "dataPillar", "dataDoor",
    "dataWall", "dataBalcony", "dataFang", "dataBuilding",
    # 望板 / 雀替：望板是瓦面的基层（buildRoof「三、生成望板及山墙/象眼板/博缝板」），
    # 雀替在墙体装修里，原先都没进 hook 名单，补上才能拿到黄金值。
    "dataWangban", "dataQueti",
]


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    a = {"template": "三间悬山",
         "out": r"D:/桌面/blender古建筑/docs/data/hook",
         "depth": 4, "only": None, "every": 1, "maxrec": 3,
         "fullprec": False, "dump": None}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k == "--template" and i + 1 < len(argv):
            a["template"] = argv[i + 1]; i += 2
        elif k == "--out" and i + 1 < len(argv):
            a["out"] = argv[i + 1]; i += 2
        elif k == "--depth" and i + 1 < len(argv):
            a["depth"] = int(argv[i + 1]); i += 2
        elif k == "--only" and i + 1 < len(argv):
            a["only"] = [s.strip() for s in argv[i + 1].split(",") if s.strip()]; i += 2
        elif k == "--every" and i + 1 < len(argv):
            a["every"] = int(argv[i + 1]); i += 2
        elif k == "--maxrec" and i + 1 < len(argv):
            a["maxrec"] = int(argv[i + 1]); i += 2
        elif k == "--fullprec":
            a["fullprec"] = True; i += 1
        elif k == "--dump" and i + 1 < len(argv):
            a["dump"] = argv[i + 1]; i += 2
        else:
            i += 1
    return a


# ---------------------------------------------------------------- 序列化

MAXDEPTH = 4
# Q48：golden2 默认把 float 截成 6 位，抹掉整倍数边界上的 ±3e-8 方向。
# --fullprec 时保留 Python float 的完整 double（json.dump 默认按 repr 写全），
# 用于抓 pyd 内部 `_getRafterTileWidth` / `_getRafterGap` 的原始数值。
FULLPREC = False


def _num(x):
    return float(x) if FULLPREC else round(float(x), 6)


def ser(v, depth=0):
    tn = type(v).__name__
    # Blender 数学类型直接展开成数组，最省体积也最好读
    if tn in ("Vector", "Euler"):
        try:
            return [_num(x) for x in v]
        except Exception:
            pass
    if tn == "Matrix":
        try:
            return [[_num(x) for x in row] for row in v]
        except Exception:
            pass
    if depth > MAXDEPTH:
        return "<%s>" % tn
    if v is None or isinstance(v, (bool, int, float, str)):
        if isinstance(v, float):
            return v if FULLPREC else round(v, 6)
        return v
    if isinstance(v, (list, tuple)):
        if len(v) > 300:
            return {"__len__": len(v),
                    "head": [ser(x, depth + 1) for x in v[:6]],
                    "tail": [ser(x, depth + 1) for x in v[-3:]]}
        return [ser(x, depth + 1) for x in v]
    if isinstance(v, dict):
        out = {}
        for k, x in list(v.items())[:150]:
            out[str(k)] = ser(x, depth + 1)
        if len(v) > 150:
            out["__more__"] = len(v) - 150
        return out
    if hasattr(v, "to_list"):
        try:
            return ser(list(v.to_list()), depth + 1)
        except Exception:
            pass
    if hasattr(v, "__len__") and hasattr(v, "__getitem__"):
        try:
            n = len(v)
            return {"__obj__": type(v).__name__, "__len__": n,
                    "items": [ser(v[i], depth + 1) for i in range(min(n, 200))]}
        except Exception:
            pass
    if hasattr(v, "__dict__"):
        try:
            return {"__obj__": type(v).__name__,
                    "attrs": {k: ser(x, depth + 1) for k, x in list(vars(v).items())[:60]}}
        except Exception:
            pass
    s = str(v)
    return "<%s %s>" % (type(v).__name__, s[:100])


# ---------------------------------------------------------------- hook

def ser_arg(v, depth=0):
    """入参序列化：acaData 太大且每个函数都一样，只留 id"""
    if type(v).__name__ == "acaData":
        try:
            return {"__acaData__": v.get("aca_id", "?")}
        except Exception:
            return {"__acaData__": "?"}
    return ser(v, depth)


# ------------------------------------------------ 调用归属（Q33 配对记录）
#
# 问题：重檐/楼阁/多屋面模板里 buildTile 会被调用 N 次（每个屋面一次），
#       而 dataRafter.getRafterData / dataTile.getGridData 也随之调用 N 次。
#       老版本 maxrec=1 只留第一条，导致「大连檐长」和「瓦垄数」来自不同屋面，
#       全库复算出现大量假阴性。
#
# 解法两条并用：
#   1) stack —— 记下调用栈里属于 ACA Builder 的帧（函数名:行号#building对象名），
#      这样每条记录都能归属到具体是哪一次 buildTile。
#   2) 对象身份 —— buildTile 里 rafterData 是同一个对象直接透传给 getGridData，
#      于是给每个返回值发一个 token，再把「入参是某个已登记对象」写成 __ref__。
#      这样配对是数据流级别的精确匹配，不依赖序号假设。
#      注意：必须保活对象，否则 id 会被复用导致错配。

def _frame_obj_name(frame):
    """若该帧局部变量里有 buildingObj，取它的名字（即 current_layer 对象名）"""
    try:
        o = frame.f_locals.get("buildingObj")
        if o is not None and hasattr(o, "name"):
            return str(o.name)
    except Exception:
        pass
    return None


def stack_sig(limit=6):
    """截取调用方（build*.py）的栈签名，用于把调用归属到具体屋面实例"""
    out = []
    try:
        f = sys._getframe(2)
    except Exception:
        return out
    n = 0
    while f is not None and n < limit:
        fn = (f.f_code.co_filename or "").replace("\\", "/")
        if "ACA Builder" in fn:
            item = "%s:%d" % (f.f_code.co_name, f.f_lineno)
            ob = _frame_obj_name(f)
            if ob:
                item += "#" + ob
            out.append(item)
            n += 1
        f = f.f_back
    return out


# ------------------------------------------------ bData 即时快照（Q39）
#
# 问题：rs=5（重檐下檐 / 楼阁各层腰檐）与 rs=8（三卷勾连搭）的 getPurlinPos
#       结果取决于「调用那一刻」的 bData。但 `buildings` 快照是在**全部生成完成之后**
#       才读的，此时 layed 的 ACA_data 可能已被后续层覆写（楼阁D 三个 rs=5 实例的
#       快照完全一样，实际返回值却差 0.6 米）。
#
# 解法：在拦截函数里对 args[0]（acaData）做即时快照，逐调用记录。
#      只对少数几何入口函数开启，避免样本体积爆炸。

SNAP_FNS = {
    "getPurlinPos", "getRafterPos", "getRafterData", "getGridData",
    "getRidgeData", "getPurlinData", "getDougongData", "getBeamData",
    "getWangbanData",
}

_BDATA_KEYS = None

# 兜底字段表：插件把 PropertyGroup 注册在 acesets 模块里，bpy.types 上查不到
# 「ACA_data_obj」这个名字，所以 RNA 探测失败时用这份（与 golden 样本的 bdata 字段一致）
_FALLBACK_KEYS = (
    "DK aca_type chong combo_floor_height combo_type dg_extend dg_gap dg_height "
    "dg_scale dg_style dg_withbeam dk_scale is_4_sides is_showBalcony is_showBeam "
    "is_showDougong is_showPillars is_showPlatform is_showRafter is_showTiles "
    "is_showWalls juzhe juzhe_var liangtou luding_rafterspan paint_style "
    "paoshou_count pillar_diameter pillar_height pillar_insert platform_extend "
    "platform_height qiqiao rafter_count roof_height roof_style shengqi shoushan "
    "template_name tile_alt_color tile_color tile_length tile_scale tile_width "
    "tile_width_real tuishan use_balcony_railing use_dg use_double_eave "
    "use_flyrafter use_hallway use_pie use_pingbanfang use_smallfang use_terrace "
    "use_wangban x_1 x_2 x_3 x_4 x_rooms y_1 y_2 y_3 y_rooms roof_qiao_point"
).split()


def bdata_keys():
    """bData 字段名：优先从 RNA 属性表取，取不到用兜底表"""
    global _BDATA_KEYS
    if _BDATA_KEYS:
        return _BDATA_KEYS
    keys = []
    for tn in dir(bpy.types):
        if "ACA_data" in tn:
            try:
                props = getattr(bpy.types, tn).bl_rna.properties.keys()
                keys = [k for k in props if k not in ("rna_type", "name")]
                if keys:
                    break
            except Exception:
                pass
    _BDATA_KEYS = keys or list(_FALLBACK_KEYS)
    return _BDATA_KEYS


def _aca_id(v):
    try:
        x = getattr(v, "aca_id", None)
        if x:
            return str(x)
    except Exception:
        pass
    try:
        return str(v.get("aca_id", "?"))
    except Exception:
        return "?"


def snap_bdata(v):
    """把 acaData 的标量/短数组字段拍成 dict（长集合如 geshan_list 跳过）"""
    d = {}
    for k in bdata_keys():
        try:
            x = getattr(v, k)
        except Exception:
            continue
        if isinstance(x, (bool, int, float, str)):
            d[k] = x
            continue
        try:
            if len(x) > 8:
                continue
            d[k] = [float(y) for y in x]
        except Exception:
            continue
    return d


class Recorder:
    def __init__(self, maxrec=3, track_ids=True):
        self.log = {}
        self.maxrec = maxrec          # 0 = 不限条数
        self.track_ids = track_ids
        self.seq = 0                  # 全局单调序号（跨函数），用于还原时序
        self.tokens = {}             # id(obj) -> token
        self.keep = {}               # token -> obj（保活，防止 id 复用错配）
        self.n_token = 0

    # -- 对象身份登记 ------------------------------------------------
    def _register(self, obj):
        if not self.track_ids:
            return None
        if not isinstance(obj, (list, tuple, dict)):
            return None
        try:
            if len(obj) > 20000:
                return None
        except Exception:
            return None
        t = self.tokens.get(id(obj))
        if t is not None:
            return t
        self.n_token += 1
        t = "o%d" % self.n_token
        self.tokens[id(obj)] = t
        self.keep[t] = obj
        return t

    def _ser_arg(self, v, depth=0):
        if type(v).__name__ == "acaData":
            return {"__acaData__": _aca_id(v)}
        if isinstance(v, (list, tuple, dict)):
            t = self.tokens.get(id(v))
            if t is not None:
                return {"__ref__": t}
        return ser(v, depth)

    def add(self, mod, fn, argv, kw, ret, err, dt, stk=None):
        key = "%s.%s" % (mod, fn)
        self.seq += 1
        e = self.log.setdefault(key, {"count": 0, "records": []})
        e["count"] += 1
        if self.maxrec and len(e["records"]) >= self.maxrec:
            return
        rec = {"seq": self.seq, "dur_ms": round(dt * 1000, 2)}
        if stk:
            rec["stack"] = stk
        # Q39：几何入口函数逐调用记录入参 bData（重檐/楼阁的每层参数不同）
        if fn in SNAP_FNS and argv:
            try:
                rec["bdata"] = snap_bdata(argv[0])
            except Exception as ex:
                rec["bdata_error"] = repr(ex)
        try:
            rec["args"] = [self._ser_arg(x) for x in argv]
        except Exception as ex:
            rec["args"] = ["<ser err %r>" % ex]
        if kw:
            rec["kwargs"] = {k: self._ser_arg(v) for k, v in kw.items()}
        if err:
            rec["error"] = err
        else:
            ref = self._register(ret)
            rec["ret"] = ser(ret)
            rec["ret_type"] = type(ret).__name__
            try:
                rec["ret_len"] = len(ret)
            except Exception:
                pass
            if ref:
                rec["ret_ref"] = ref
        e["records"].append(rec)


def install(rec, only=None):
    import time
    patched = []
    for m in MODULES:
        try:
            mod = importlib.import_module("ACA Builder.acaEngine.%s" % m)
        except Exception as e:
            print("[hook] 跳过 %s: %r" % (m, e))
            continue
        for name in list(dir(mod)):
            if name.startswith("__"):
                continue
            if not callable(getattr(mod, name, None)):
                continue
            if only and not any(s in name for s in only):
                continue
            try:
                orig = getattr(mod, name)
                # 只包 pyd 里的函数/方法，不包 module / type / 常量
                if not (type(orig).__name__ in ("cython_function_or_method",
                                                "builtin_function_or_method",
                                                "function")):
                    continue

                def make_wrapper(fn_name, fn_orig, mod_name):
                    def wrapper(*a, **kw):
                        t0 = time.time()
                        err = None
                        ret = None
                        try:
                            ret = fn_orig(*a, **kw)
                            return ret
                        except Exception as ex:
                            err = repr(ex)
                            raise
                        finally:
                            try:
                                stk = None
                                if rec.track_ids:
                                    try:
                                        stk = stack_sig(4)
                                    except Exception:
                                        stk = None
                                rec.add(mod_name, fn_name, a, kw,
                                        ret, err, time.time() - t0, stk)
                            except Exception:
                                pass
                    wrapper.__name__ = fn_name
                    return wrapper

                setattr(mod, name, make_wrapper(name, orig, m))
                patched.append("%s.%s" % (m, name))
            except Exception as ex:
                print("[hook] 失败 %s.%s: %r" % (m, name, ex))
    return patched


# ---------------------------------------------------------------- 主流程

def patch_redraw():
    """background 模式下 redrawViewport 会报 context 错，置空"""
    try:
        u = importlib.import_module("ACA Builder.utils")
        u.redrawViewport = lambda *a, **k: None
        print("[hook] redrawViewport 已置空")
    except Exception as e:
        print("[hook] redrawViewport 补丁失败: %r" % e)


def aca_type(o):
    # 注意：aca_type 存在 ACA_data 属性组里，不是对象根级 IDProperty
    try:
        return o.ACA_data.aca_type or ""
    except Exception:
        return ""


def add_building(template):
    before = {o.name for o in bpy.data.objects}
    bpy.ops.aca.add_newbuilding(templateName=template)
    cands = [o for o in bpy.data.objects
             if o.name not in before and aca_type(o) == "building"]
    return cands[0] if cands else None


def main():
    args = get_args()
    os.makedirs(args["out"], exist_ok=True)
    global MAXDEPTH, FULLPREC
    MAXDEPTH = args["depth"]
    FULLPREC = args["fullprec"]

    patch_redraw()

    rec = Recorder(maxrec=args["maxrec"])
    patched = install(rec, args["only"])
    print("[hook] 已挂 %d 个函数" % len(patched))
    if len(patched) <= 40:
        for p in patched:
            print("        ", p)

    print("[hook] 开始生成模板: %s" % args["template"])
    b = None
    try:
        b = add_building(args["template"])
    except Exception:
        traceback.print_exc()
    print("[hook] 建筑对象:", b.name if b else "None")

    # 摘要
    print("-" * 78)
    print("%-46s %-8s %s" % ("函数", "调用次数", "返回"))
    summary = []
    for k in sorted(rec.log):
        e = rec.log[k]
        r0 = e["records"][0] if e["records"] else {}
        rt = r0.get("ret_type", "?")
        rl = r0.get("ret_len", "")
        print("%-46s %-8d %s len=%s" % (k, e["count"], rt, rl))
        summary.append({"fn": k, "count": e["count"], "ret_type": rt, "ret_len": rl})

    out_json = os.path.join(args["out"], "hook-%s.json" % args["template"].replace("/", "_"))
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump({"template": args["template"], "summary": summary, "log": rec.log},
                  f, ensure_ascii=False, indent=1)
    print("[hook] 写出 %s（%.1f KB）" % (out_json, os.path.getsize(out_json) / 1024))


if __name__ == "__main__":
    main()
