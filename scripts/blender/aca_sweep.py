# -*- coding: utf-8 -*-
"""
ACA 参数扫描驱动器 —— 按 docs/01-参数扫描矩阵.md 的样本清单，批量生成 + 测量 + 导出。

【怎么跑】
  命令行（推荐）：
      blender --background --python aca_sweep.py -- --batch B --out "D:/桌面/blender古建筑/docs/data/probe"
      blender --background --python aca_sweep.py -- --only B01,B24,B34
      blender --background --python aca_sweep.py -- --batch A          # 复用 79 个模板
      blender --background --python aca_sweep.py -- --list             # 只打印清单不执行

  可选：
      --templates "D:/桌面/blender古建筑/docs/data/templates.json"    A 批用
      --fast           跳过超大网格连通块分解
      --keep           不删除建筑（调试用，会越跑越多）
      --repeat 2       同一样本重复跑 2 次，用于检查是否有随机性

【关键实现说明】
  1) 先关掉 scene.ACA_data.is_auto_rebuild，避免每改一个参数就整栋重建。
  2) 参数一律用 bData[key] = value 写入（走 IDProperty 路径，**不触发** update 回调）。
     这样也不会弹出 reset_floor 的确认框（那个框在后台模式会卡死）。
  3) 全部写完后只调一次 bpy.ops.aca.update_building(buildingName=...)。
"""

import bpy
import json
import os
import sys
import csv
import traceback

# 复用测量器
_here = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else ""
sys.path.insert(0, _here)
try:
    import aca_dump as D
except Exception:
    D = None
    print("[sweep] 警告：没能导入 aca_dump.py，测量功能不可用（把两个脚本放同一目录）")

BASE_TEMPLATE = "三间悬山"
OUT_DIR = r"D:/桌面/blender古建筑/docs/data/probe"
TEMPLATES_JSON = r"D:/桌面/blender古建筑/docs/data/templates.json"

# 基准：在模板原值之上强制覆盖这些，保证单变量对照的"对照点"一致
BASE = {
    "DK": 0.08,
    "roof_style": "1",
    "dg_style": "2",
    "use_dg": True,
    "use_pingbanfang": True,
    "rafter_count": 6,
    "juzhe": "0",
    "tuishan": 0.9,
    "shoushan": 2.0,
    "qiqiao": 4.0,
    "chong": 3.0,
    "shengqi": 1,
    "dk_scale": 1.0,
    "tile_scale": 1.0,
    "use_flyrafter": True,
    "use_wangban": True,
    "use_pie": True,
    "use_hallway": False,
    "use_smallfang": False,
}


def patch_background():
    """--background 模式没有 window/screen，插件的 redrawViewport() 会抛
    'Operator bpy.ops.wm.redraw_timer.poll() failed, context is incorrect'，
    并被 utils.fastRun 吞掉 -> 建筑建不出来。这里把该函数置为 no-op。
    """
    if not bpy.app.background:
        return
    fixed = 0
    for _name, m in list(sys.modules.items()):
        if hasattr(m, "redrawViewport"):
            try:
                m.redrawViewport = lambda *a, **k: None
                fixed += 1
            except Exception:
                pass
    try:
        bpy.context.scene.ACA_data.is_auto_redraw = False
    except Exception:
        pass
    print("[sweep] background 兼容层：已屏蔽 redrawViewport ×%d" % fixed)


def _s(sid, **kw):
    d = {"id": sid}
    d.update(kw)
    return d


def build_sample_list():
    S = []
    # ---------------- 基准 ----------------
    S.append(_s("BASE"))

    # ---------------- B 批：单变量 ----------------
    for i, v in enumerate([0.04, 0.06, 0.08, 0.10, 0.12]):
        S.append(_s("B%02d" % (1 + i), DK=v))
    for i, v in enumerate([3, 5, 7]):
        S.append(_s("B%02d" % (6 + i), x_rooms=v))
    for i, v in enumerate([1, 2, 3, 4]):
        S.append(_s("B%02d" % (9 + i), y_rooms=v))
    for i, v in enumerate(["1", "2", "3", "4", "5", "6", "7", "8"]):
        S.append(_s("B%02d" % (13 + i), roof_style=v))
    for i, v in enumerate(["0", "1", "2", "3", "4", "5"]):
        S.append(_s("B%02d" % (21 + i), dg_style=v, use_dg=True))
    for i, v in enumerate([2, 3, 4, 6, 8]):
        S.append(_s("B%02d" % (27 + i), rafter_count=v))
    for i, v in enumerate(["0", "1", "2", "3"]):
        S.append(_s("B%02d" % (32 + i), juzhe=v, roof_height=3.0))
    for i, v in enumerate([0.1, 0.5, 0.9, 1.0]):
        S.append(_s("B%02d" % (36 + i), roof_style="1", tuishan=v))
    for i, v in enumerate([0.0, 0.5, 1.0, 2.0]):
        S.append(_s("B%02d" % (40 + i), roof_style="2", shoushan=v))
    for i, v in enumerate([1.0, 2.0, 3.0, 4.0, 5.0]):
        S.append(_s("B%02d" % (44 + i), roof_style="5", luding_rafterspan=v))
    for i, v in enumerate([0.0, 1.5, 3.0, 4.5, 6.0]):
        S.append(_s("B%02d" % (49 + i), chong=v, qiqiao=4.0))
    for i, v in enumerate([0.0, 2.0, 4.0, 6.0, 8.0]):
        S.append(_s("B%02d" % (54 + i), qiqiao=v, chong=3.0))
    for i, v in enumerate([0, 1, 2]):
        S.append(_s("B%02d" % (59 + i), shengqi=v))
    for i, v in enumerate([True, False]):
        S.append(_s("B%02d" % (62 + i), use_pie=v))
    for i, v in enumerate([True, False]):
        S.append(_s("B%02d" % (64 + i), use_flyrafter=v))
    for i, v in enumerate([True, False]):
        S.append(_s("B%02d" % (66 + i), use_wangban=v))
    for i, v in enumerate([True, False]):
        S.append(_s("B%02d" % (68 + i), use_dg=v))
    for i, v in enumerate([True, False]):
        S.append(_s("B%02d" % (70 + i), use_pingbanfang=v))
    for i, v in enumerate([0.5, 1.0, 1.5, 2.0]):
        S.append(_s("B%02d" % (72 + i), dk_scale=v))
    for i, v in enumerate([3.0, 4.56, 6.0]):
        S.append(_s("B%02d" % (76 + i), pillar_height=v))
    for i, v in enumerate([0.36, 0.48, 0.60]):
        S.append(_s("B%02d" % (79 + i), pillar_diameter=v))
    for i, v in enumerate([0.5, 0.96, 1.5]):
        S.append(_s("B%02d" % (82 + i), platform_height=v))
    for i, v in enumerate([0.6, 1.15, 1.5]):
        S.append(_s("B%02d" % (85 + i), platform_extend=v))
    for i, v in enumerate([0.8, 1.0, 1.2]):
        S.append(_s("B%02d" % (88 + i), tile_scale=v))
    for i, v in enumerate([0, 3, 7, 10]):
        S.append(_s("B%02d" % (91 + i), paoshou_count=v))
    for i, v in enumerate([True, False]):
        S.append(_s("B%02d" % (95 + i), use_smallfang=v))
    for i, v in enumerate([True, False]):
        S.append(_s("B%02d" % (97 + i), use_hallway=v))

    # ---------------- C 批：交互与异常 ----------------
    n = 1
    for qq in [0.0, 2.0, 4.0]:
        for cg in [0.0, 3.0, 6.0]:
            S.append(_s("C%02d" % n, qiqiao=qq, chong=cg)); n += 1
    for ts in [0.5, 1.0]:
        for rc in [4, 6]:
            S.append(_s("C%02d" % n, roof_style="1", tuishan=ts, rafter_count=rc)); n += 1
    for rc in [2, 4, 6, 8]:
        S.append(_s("C%02d" % n, roof_style="2", shoushan=2.0, rafter_count=rc)); n += 1
    for rs in ["1", "2", "3"]:
        S.append(_s("C%02d" % n, use_dg=False, roof_style=rs)); n += 1
    S.append(_s("C%02d" % n, y_rooms=2)); n += 1
    S.append(_s("C%02d" % n, y_rooms=4)); n += 1
    S.append(_s("C%02d" % n, x_rooms=4)); n += 1          # 预期失败，记录报错
    S.append(_s("C%02d" % n, x_rooms=6)); n += 1          # 预期失败
    return S


# ---------------------------------------------------------------------------
# Blender 操作
# ---------------------------------------------------------------------------
def aca_type(o):
    try:
        return o.ACA_data.aca_type or ""
    except Exception:
        return ""


def all_desc(root):
    out = []
    stack = list(root.children)
    while stack:
        c = stack.pop()
        out.append(c)
        stack.extend(c.children)
    return out


def purge(b):
    for o in all_desc(b):
        try:
            bpy.data.objects.remove(o, do_unlink=True)
        except Exception:
            pass
    try:
        bpy.data.objects.remove(b, do_unlink=True)
    except Exception:
        pass


def add_building(template):
    before = {o.name for o in bpy.data.objects}
    bpy.ops.aca.add_newbuilding(templateName=template)
    cands = [o for o in bpy.data.objects
             if o.name not in before and aca_type(o) == "building"]
    if not cands:
        # 名字可能被复用，退一步：找所有新对象里 aca_type=building 的
        cands = [o for o in bpy.data.objects if aca_type(o) == "building" and o.name not in before]
    return cands[0] if cands else None


# EnumProperty 必须走 setattr：IDProperty 的 dict 直写对枚举无效，会静默回落成 0
ENUM_KEYS = ("roof_style", "dg_style", "juzhe", "tile_color")


def apply_params(bData, params):
    applied, failed = {}, {}
    # 1) 数值型：dict 直写，快，不触发回调
    for k, v in params.items():
        if k in ENUM_KEYS:
            continue
        try:
            bData[k] = v
            applied[k] = v
        except Exception as e:
            failed[k] = "%s: %r" % (k, e)
    # 2) 枚举型：setattr。is_auto_rebuild=False 时，带 @check_auto_rebuild 的
    #    回调会直接 return，所以只改值、不重建。
    for k, v in params.items():
        if k not in ENUM_KEYS:
            continue
        try:
            setattr(bData, k, str(v))
            applied[k] = str(v)
        except Exception as e:
            failed[k] = "%s: %r" % (k, e)
    return applied, failed


def apply_callback_rules(building, params):
    """复刻 data_callback.update_roofstyle 的强制联动（源码 453-476 行）。
    is_auto_rebuild=False 时该回调被 check_auto_rebuild 挡掉，必须手工补。"""
    bData = building.ACA_data
    rs = str(bData.roof_style)
    # 453-460 庑殿/歇山/歇山卷棚/盝顶 强制做飞椽
    if rs in (con_roof("WUDIAN"), con_roof("XIESHAN"),
              con_roof("XIESHAN_JUANPENG"), con_roof("LUDING")):
        bData["use_flyrafter"] = True
    # 462-466 盝顶默认 2 步架
    if rs == con_roof("LUDING"):
        bData["rafter_count"] = 2
    # 468-472 歇山不能 2 步架，强制 4
    if rs in (con_roof("XIESHAN"), con_roof("XIESHAN_JUANPENG")) \
            and bData.rafter_count == 2:
        bData["rafter_count"] = 4


def con_roof(name):
    """const.py 的屋顶枚举值，照抄避免硬编码。"""
    return {
        "WUDIAN": "1",
        "XIESHAN": "2",
        "XUANSHAN": "3",
        "YINGSHAN": "4",
        "LUDING": "5",
        "XUANSHAN_JUANPENG": "6",
        "YINGSHAN_JUANPENG": "7",
        "XIESHAN_JUANPENG": "8",
        "BALCONY": "9",
        "WUDIAN_JUANPENG": "10",
    }[name]


def rebuild(building):
    try:
        r = bpy.ops.aca.update_building(buildingName=building.name)
        return str(r)
    except Exception as e:
        return "EXCEPTION: %r" % e


# ---------------------------------------------------------------------------
# 主流程
# ---------------------------------------------------------------------------
def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    a = {"batch": "B", "out": OUT_DIR, "only": [], "list": False,
         "fast": False, "keep": False, "repeat": 1, "templates": TEMPLATES_JSON,
         "include_sub": False}
    i = 0
    while i < len(argv):
        x = argv[i]
        if x == "--batch" and i + 1 < len(argv):
            a["batch"] = argv[i + 1]; i += 2
        elif x == "--out" and i + 1 < len(argv):
            a["out"] = argv[i + 1]; i += 2
        elif x == "--only" and i + 1 < len(argv):
            a["only"] = [s.strip() for s in argv[i + 1].split(",") if s.strip()]; i += 2
        elif x == "--templates" and i + 1 < len(argv):
            a["templates"] = argv[i + 1]; i += 2
        elif x == "--repeat" and i + 1 < len(argv):
            a["repeat"] = int(argv[i + 1]); i += 2
        elif x == "--list":
            a["list"] = True; i += 1
        elif x == "--fast":
            a["fast"] = True; i += 1
        elif x == "--keep":
            a["keep"] = True; i += 1
        elif x == "--include-sub":
            a["include_sub"] = True; i += 1
        else:
            i += 1
    return a


def main():
    args = get_args()

    patch_background()

    # 关自动重建（关键）
    try:
        bpy.context.scene.ACA_data.is_auto_rebuild = False
        print("[sweep] 已关闭自动重建")
    except Exception:
        print("[sweep] 警告：关闭自动重建失败，可能会慢很多")

    if args["batch"] == "A":
        samples = load_template_samples(args["templates"], args["include_sub"])
    else:
        samples = [s for s in build_sample_list()
                   if (args["batch"] == "ALL" or s["id"][0] == args["batch"])]
    if args["only"]:
        samples = [s for s in samples if s["id"] in args["only"]]

    if args["list"]:
        print("[sweep] 共 %d 个样本：" % len(samples))
        for s in samples:
            ks = {k: v for k, v in s.items() if k != "id"}
            print("  %-6s %s" % (s["id"], json.dumps(ks, ensure_ascii=False)))
        return

    os.makedirs(os.path.join(args["out"], "samples"), exist_ok=True)
    print("[sweep] 开始，%d 个样本 × %d 次" % (len(samples), args["repeat"]))

    rows = []
    for s in samples:
        sid = s["id"]
        tpl = s.get("template", BASE_TEMPLATE)
        as_is = bool(s.get("_as_is"))          # A 批：原样测量模板，不覆盖任何参数
        if as_is:
            params = {}
        else:
            params = dict(BASE)
            params.update({k: v for k, v in s.items()
                           if k not in ("id", "template", "_as_is")})

        for rep in range(args["repeat"]):
            tag = sid if args["repeat"] == 1 else "%s_r%d" % (sid, rep + 1)
            print("[sweep] %-12s template=%s" % (tag, tpl))

            b = None
            status = "OK"
            try:
                b = add_building(tpl)
                if b is None:
                    print("           !! 未能新建建筑，跳过")
                    status = "NO_BUILDING"
                    continue

                if not as_is:
                    _, failed = apply_params(b.ACA_data, params)
                    if failed:
                        print("           !! 部分参数写入失败: %s" % failed)

                    apply_callback_rules(b, params)

                    r = rebuild(b)
                    if "FINISHED" not in r:
                        print("           !! 重建返回 %s" % r)
                        status = "REBUILD_" + r.replace("{", "").replace("}", "").replace("'", "")

                if D is None:
                    print("           !! 无测量器")
                    continue

                rec = D.measure_building(b, tag, fast=args["fast"])
                rec["status"] = status
                rec["requested"] = params
                p = os.path.join(args["out"], "samples", "%s.json" % tag)
                with open(p, "w", encoding="utf-8") as f:
                    json.dump(rec, f, ensure_ascii=False, indent=1)
                row = D.summarize(rec)
                row["status"] = status
                rows.append(row)

            except Exception:
                traceback.print_exc()
                status = "EXCEPTION"
                rows.append({"id": tag, "status": status})
            finally:
                if b is not None and not args["keep"]:
                    purge(b)

    if rows:
        p = os.path.join(args["out"], "sweep-summary-%s.csv" % args["batch"])
        cols = []
        for r in rows:
            for k in r:
                if k not in cols:
                    cols.append(k)
        with open(p, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols, restval="")
            w.writeheader()
            for r in rows:
                w.writerow(r)
        print("[sweep] 汇总 -> %s" % p)
    print("[sweep] 完成")


def load_template_samples(path, include_sub=False):
    """A 批：直接复用 template.xml 的根级模板，只测量不重建（模板建出来即是成品）。

    注意：add_newbuilding() 只认「根级」template 节点（template.py:572
    root.findall('template')），根级只有 30 个；另外 49 个是复合模板的子层，
    单独建会报「无法载入模板」。所以必须用插件的 getTemplateList 过滤。
    """
    out = [{"id": "BASE"}]
    if not os.path.exists(path):
        print("[sweep] 找不到 %s，A 批不可用" % path)
        return out
    data = json.load(open(path, encoding="utf-8"))

    root_names = set()
    try:
        import importlib
        T = importlib.import_module("ACA Builder.template.template")
        root_names = set(T.getTemplateList(onlyname=True))
        print("[sweep] 根级模板 %d 个" % len(root_names))
    except Exception as e:
        print("[sweep] 警告：拿不到根级模板名单(%r)，退回按名字过滤" % e)

    n = 0
    for t in data:
        name = t.get("template_name") or ""
        if not name:
            continue
        if root_names:
            if name not in root_names:
                continue
        else:
            if ("." in name) and not include_sub:
                continue
        n += 1
        out.append({"id": "A%02d" % n, "template": name, "_as_is": True})
    print("[sweep] A 批装载 %d 个根级模板" % n)
    return out


if __name__ == "__main__":
    main()
