# -*- coding: utf-8 -*-
"""
aca_engine_probe.py — acaEngine(.pyd) 函数级探针

思路：
  .pyd 是 Cython 编译产物，源码不可读。但它是 Python 扩展模块，
  **可以直接 import 并调用**。所以不需要猜几何，只要把函数的
  输入输出 dump 出来，就拿到了精确的中间数据结构。

  这比"扫描几何再反推"高一个数量级：得到的是原始数值，不是测量值。

用法：
  blender --background --python aca_engine_probe.py -- --mode dir
  blender --background --python aca_engine_probe.py -- --mode sig
  blender --background --python aca_engine_probe.py -- --mode call --fn dataPurlin.getPurlinData
"""

import bpy
import sys
import os
import json
import importlib
import inspect
import traceback

MODULES = [
    "dataPurlin", "dataRafter", "dataRafterCorner", "dataTile", "dataRidge",
    "dataPlatform", "dataDougong", "dataBeam", "dataPillar", "dataDoor",
    "dataWall", "dataBalcony", "dataFang", "dataModel", "dataType",
    "dataWangban", "dataQueti", "dataBuilding",
]


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    a = {"mode": "dir", "fn": None, "out": None, "argjson": None}
    i = 0
    while i < len(argv):
        if argv[i] == "--mode" and i + 1 < len(argv):
            a["mode"] = argv[i + 1]; i += 2
        elif argv[i] == "--fn" and i + 1 < len(argv):
            a["fn"] = argv[i + 1]; i += 2
        elif argv[i] == "--out" and i + 1 < len(argv):
            a["out"] = argv[i + 1]; i += 2
        elif argv[i] == "--argjson" and i + 1 < len(argv):
            a["argjson"] = argv[i + 1]; i += 2
        else:
            i += 1
    return a


def mod_of(name):
    return importlib.import_module("ACA Builder.acaEngine.%s" % name)


def describe(v, depth=0, maxdepth=2):
    """把任意返回值转成可 JSON 的结构"""
    if depth > maxdepth:
        return "<%s>" % type(v).__name__
    if v is None or isinstance(v, (bool, int, float, str)):
        return v
    if isinstance(v, (list, tuple)):
        if len(v) > 200:
            return {"__list__": len(v), "head": [describe(x, depth + 1, maxdepth) for x in v[:8]]}
        return [describe(x, depth + 1, maxdepth) for x in v]
    if isinstance(v, dict):
        return {str(k): describe(x, depth + 1, maxdepth) for k, x in list(v.items())[:120]}
    # 有 to_list / __dict__
    if hasattr(v, "to_list"):
        try:
            return describe(list(v.to_list()), depth + 1, maxdepth)
        except Exception:
            pass
    if hasattr(v, "__len__") and hasattr(v, "__getitem__"):
        try:
            return {"__obj__": type(v).__name__, "__len__": len(v),
                    "items": [describe(v[i], depth + 1, maxdepth) for i in range(min(len(v), 60))]}
        except Exception:
            pass
    if hasattr(v, "__dict__"):
        try:
            return {"__obj__": type(v).__name__,
                    "attrs": {k: describe(x, depth + 1, maxdepth)
                              for k, x in list(vars(v).items())[:80]}}
        except Exception:
            pass
    return "<%s %s>" % (type(v).__name__, str(v)[:120])


def main():
    args = get_args()
    out_lines = []

    def emit(s):
        print(s)
        out_lines.append(s)

    emit("=" * 78)
    emit("acaEngine 探针  mode=%s" % args["mode"])

    if args["mode"] in ("dir", "sig"):
        result = {}
        for m in MODULES:
            emit("-" * 78)
            try:
                mod = mod_of(m)
                names = [n for n in dir(mod) if not n.startswith("__")]
                result[m] = {"ok": True, "names": names}
                emit("MODULE %s  (%d 个名字)" % (m, len(names)))
                for n in names:
                    obj = getattr(mod, n)
                    tn = type(obj).__name__
                    line = "   %-34s %s" % (n, tn)
                    if callable(obj) and args["mode"] == "sig":
                        try:
                            line += "  sig=%s" % str(inspect.signature(obj))
                        except Exception:
                            line += "  sig=?"
                        doc = (getattr(obj, "__doc__", "") or "").strip().replace("\n", " ")
                        if doc:
                            line += "\n        doc: %s" % doc[:200]
                    emit(line)
                    if args["mode"] == "sig" and callable(obj):
                        result[m].setdefault("sigs", {})[n] = {
                            "doc": (getattr(obj, "__doc__", "") or "")[:800]}
            except Exception as e:
                result[m] = {"ok": False, "err": repr(e)}
                emit("MODULE %s  !! %r" % (m, e))

        if args["out"]:
            with open(args["out"], "w", encoding="utf-8") as f:
                json.dump(result, f, ensure_ascii=False, indent=1)
            emit("\nJSON → %s" % args["out"])
        return

    if args["mode"] == "call":
        mod_name, fn_name = args["fn"].split(".")
        mod = mod_of(mod_name)
        fn = getattr(mod, fn_name)
        argv = json.loads(args["argjson"]) if args["argjson"] else []
        emit("调用 %s(%s)" % (args["fn"], ", ".join(repr(x)[:60] for x in argv)))
        try:
            ret = fn(*argv)
            d = describe(ret, 0, 3)
            emit(json.dumps(d, ensure_ascii=False, indent=1)[:12000])
            if args["out"]:
                with open(args["out"], "w", encoding="utf-8") as f:
                    json.dump(d, f, ensure_ascii=False, indent=1)
                emit("JSON → %s" % args["out"])
        except Exception:
            traceback.print_exc()
        return


if __name__ == "__main__":
    main()
