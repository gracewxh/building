"""从 golden2 + template.xml 生成前端组合预设（精简版）。

只导出：
  · 每个子建筑的 bdata（原样，前端 normalizeBData 收窄）
  · dataBuilding.getFloorData 的扩展柱网
  · combo_location / combo_rotation

不导出 2MB 的调用记录；生成结果写入 src/core/spec/combo.ts。
"""
from __future__ import annotations

import json
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SAMPLES = ROOT / 'docs' / 'data' / 'golden2' / 'samples'
TEMPLATE = ROOT.parent / 'ACA建筑古韵' / 'ACA-Builder-main' / 'template' / 'template.xml'
OUT = ROOT / 'src' / 'core' / 'spec' / 'combo.ts'

# 自动扫描 golden2 里所有多建筑样本；模板名优先用样本自带的 template 字段。
SKIP = set()


def vec3(text: str | None) -> list[float]:
    if not text:
        return [0.0, 0.0, 0.0]
    return [float(x) for x in text.split(',')[:3]]


def instance_name(stack: list[str] | None) -> str:
    s = (stack or [''])[0]
    return s.rsplit('#', 1)[-1] if '#' in s else s


def net_map(doc: dict) -> dict[str, list[list[float]]]:
    out: dict[str, list[list[float]]] = {}
    for rec in doc.get('calls', {}).get('dataBuilding.getFloorData', {}).get('records', []):
        name = instance_name(rec.get('stack'))
        if name not in out and isinstance(rec.get('ret'), list) and len(rec['ret']) == 2:
            out[name] = rec['ret']
    return out


def main() -> None:
    root = ET.parse(TEMPLATE).getroot()
    templates = {t.findtext('template_name'): t for t in root.findall('template')}
    result = []

    for sample_file in sorted(p.name for p in SAMPLES.glob('*.json')):
        if sample_file in SKIP:
            continue
        doc = json.loads((SAMPLES / sample_file).read_text(encoding='utf-8'))
        if len(doc.get('buildings') or {}) <= 1:
            continue
        template_name = doc.get('template') or sample_file.removesuffix('.json')
        node = templates.get(template_name)
        if node is None:
            print(f'skip {sample_file}: 模板 {template_name} 未找到')
            continue
        nets = net_map(doc)
        instances = []
        for child in node.findall('template'):
            name = child.findtext('template_name')
            if name not in doc.get('buildings', {}):
                continue
            if name not in nets:
                continue
            instances.append({
                'id': name,
                'name': name,
                'bdata': doc['buildings'][name]['bdata'],
                'netX': nets[name][0],
                'netY': nets[name][1],
                'location': vec3(child.findtext('combo_location')),
                'rotation': vec3(child.findtext('combo_rotation')),
                'comboType': child.findtext('combo_type') or 'combo_main',
            })
        result.append({
            'id': template_name,
            'label': template_name,
            'instances': instances,
        })

    body = json.dumps(result, ensure_ascii=False, indent=2)
    OUT.write_text(
        """/**
 * 组合建筑预设 —— 由 scripts/analyze/generate-combo-presets.py 生成
 * ---------------------------------------------------------------------------
 * 数据来自 golden2 实测（每个子建筑的 bdata + 扩展柱网）与 template.xml
 * （combo_location / combo_rotation）。渲染层只负责把子建筑按对象变换组合。
 */
import { normalizeBData, type BData } from './bdata'

export interface BuildingInstance {
  id: string
  name: string
  b: BData
  netX: number[]
  netY: number[]
  /** Blender 世界坐标平移 */
  location: [number, number, number]
  /** Blender 欧拉角（弧度），应用顺序 Rz·Ry·Rx */
  rotation: [number, number, number]
  comboType: string
}

export interface ComboPreset {
  id: string
  label: string
  instances: BuildingInstance[]
}

const RAW = """ + body + """ as const

export const COMBO_PRESETS: ComboPreset[] = RAW.map((preset) => ({
  id: preset.id,
  label: preset.label,
  instances: preset.instances.map((it) => ({
    id: it.id,
    name: it.name,
    // 组合建筑的分段踏跺在 golden 里只剩 IDPropertyGroup repr（无法还原哪一段有台阶），
    // 默认关闭，避免虚构；需要时在参数面板里开启（docs/33）
    b: { ...normalizeBData(it.bdata as unknown as Record<string, unknown>), step_side: 'none' as const, step_list: '' },
    netX: [...it.netX],
    netY: [...it.netY],
    location: [...it.location] as [number, number, number],
    rotation: [...it.rotation] as [number, number, number],
    comboType: it.comboType,
  })),
}))
""",
        encoding='utf-8',
    )
    print(f'wrote {OUT.relative_to(ROOT)}: {len(result)} presets')


if __name__ == '__main__':
    main()
