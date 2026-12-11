import { COMBO_PRESETS } from '../../src/core/spec/combo'
import { getTaimingData } from '../../src/core/spec/platform'
import { normalizeBData } from '../../src/core/spec/bdata'

/** 台基顶面（earth 的 top）与 footprint */
function platformOf(inst: any) {
  const b = normalizeBData(inst.b)
  const items = getTaimingData(b, inst.netX, inst.netY)
  const earth = items.filter((i) => i.type === 'earth' || i.type === 'floor')
  if (!earth.length) return null
  // 取最大的那个（earth 通常是整块）
  let best = earth[0]
  for (const it of earth) {
    if (it.dimensions[0] * it.dimensions[1] > best.dimensions[0] * best.dimensions[1]) best = it
  }
  const L = best.location
  const D = best.dimensions
  const ang = inst.rotation?.[2] ?? 0
  const ca = Math.cos(ang)
  const sa = Math.sin(ang)
  // Blender 里 location = (x, y, z)；footprint 在 xy 平面
  const cx = inst.location[0] + (L[0] * ca - L[1] * sa)
  const cy = inst.location[1] + (L[0] * sa + L[1] * ca)
  const hx = (Math.abs(D[0] * ca) + Math.abs(D[1] * sa)) / 2
  const hy = (Math.abs(D[0] * sa) + Math.abs(D[1] * ca)) / 2
  const top = inst.location[2] + L[2] + D[2] / 2
  return { x0: cx - hx, x1: cx + hx, y0: cy - hy, y1: cy + hy, top, b, type: best.type }
}

for (const p of COMBO_PRESETS) {
  const rows: any[] = []
  for (const inst of p.instances as any[]) {
    const b = normalizeBData(inst.b)
    if (b.combo_type === 'combo_terrace') continue
    if (b.is_showPlatform === false) continue
    const pt = platformOf(inst)
    if (pt) rows.push({ id: inst.id, ...pt })
  }
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const A = rows[i]
      const B = rows[j]
      const ox = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0)
      const oy = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0)
      if (ox <= 1e-3 || oy <= 1e-3) continue
      const dz = Math.abs(A.top - B.top)
      console.log(
        p.id,
        '|',
        A.id,
        'vs',
        B.id,
        '| overlap',
        ox.toFixed(3),
        'x',
        oy.toFixed(3),
        '| topΔ',
        dz.toFixed(4),
        dz < 1e-3 ? '★Z-FIGHT' : '',
      )
    }
  }
}
