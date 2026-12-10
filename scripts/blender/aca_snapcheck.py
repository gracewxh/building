# -*- coding: utf-8 -*-
"""aca_snapcheck.py — 诊断 pack 后 acaData 的字段可读性与 bdata_keys 来源"""
import bpy
import sys
import os
import importlib

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)
import aca_hook as H  # noqa: E402


def main():
    H.patch_redraw()
    print("[sc] bpy.types 里有 ACA_data_obj:", hasattr(bpy.types, "ACA_data_obj"))
    print("[sc] bdata_keys() 长度:", len(H.bdata_keys()))
    print("[sc] keys 前 10:", H.bdata_keys()[:10])

    b = H.add_building("三间悬山")
    bd = b.ACA_data
    print("[sc] type(bd):", type(bd).__name__)
    print("[sc] dir(bd) 前 30:", [x for x in dir(bd) if not x.startswith("_")][:30])
    print("[sc] bd.DK =", getattr(bd, "DK", "<missing>"))
    print("[sc] bd['DK'] =", (bd["DK"] if "DK" in bd else "<missing>"))

    M = importlib.import_module("ACA Builder.acaEngine.dataModel")
    pk = M.pack(bd)
    print("[sc] type(pack):", type(pk).__name__)
    print("[sc] pk.DK =", getattr(pk, "DK", "<missing>"))
    print("[sc] snap_bdata(pk) 字段数:", len(H.snap_bdata(pk)))
    print("[sc] snap 前 6:", list(H.snap_bdata(pk).items())[:6])


if __name__ == "__main__":
    main()
