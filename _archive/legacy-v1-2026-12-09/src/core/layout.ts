/**
 * LayoutEngine（纯 TypeScript，不依赖 three.js）
 * ---------------------------------------------------------------
 * 输入 BuildingParams + Modulus，输出 Placement[]。
 * 这一层可以脱离渲染单独跑：`npm run layout:dump` 会打印 JSON 供肉眼核对坐标。
 *
 * 清式攒当规则（马炳坚《中国古建筑木作营造技术》）：
 *  - 攒当 = 11 斗口；
 *  - 面阔 = 攒数 × 11 斗口，所以开间两端必然是柱头科，中间平身科等距排布；
 *  - 转角处用角科（庑殿/歇山/盝顶），两坡顶（硬山/悬山）转角柱用柱头科；
 *  - 山面（庑殿类）同样按 11 斗口排布，两端为角科。
 */

import type { BuildingParams, Modulus, Placement, AssetKey } from '../types'
import { K } from '../config/consts'

/** 面的朝向 → 旋转角（模板本地 +Z 为出跳方向） */
const SIDE_ROT: Record<'S' | 'N' | 'E' | 'W', number> = {
  S: 0, // +Z 前檐
  N: Math.PI, // -Z 后檐
  E: Math.PI / 2, // +X 右山
  W: -Math.PI / 2, // -X 左山
}

const HALF_PI = Math.PI / 2

/** 攒数 → 该开间内各攒的 x 偏移（相对开间中心） */
export function spanOffsets(spans: number, spacing: number): number[] {
  const n = Math.max(1, Math.round(spans))
  const out: number[] = []
  for (let i = 0; i < n; i++) out.push((i - (n - 1) / 2) * spacing)
  return out
}

export interface LayoutResult {
  placements: Placement[]
  /** 统计（UI 显示） */
  summary: {
    corner: number
    pillar: number
    fillgap: number
    spacing: number
    spansPerBay: number[]
  }
}

/**
 * 斗科布局
 * @param templateDoukou 模板标准斗口（决定 scale）
 * @param keys 各科使用的资产键（缺失时上层退化）
 */
export function layoutDougong(
  p: BuildingParams,
  m: Modulus,
  templateDoukou = 0.08,
  keys: { corner: AssetKey; pillar: AssetKey; fillgap: AssetKey } = {
    corner: 'dougong.corner',
    pillar: 'dougong.pillar',
    fillgap: 'dougong.fillgap',
  },
): LayoutResult {
  const placements: Placement[] = []
  const scale = p.doukou / templateDoukou
  const hip = p.roofType === 'wudian' || p.roofType === 'xieshan' || p.roofType === 'luding'
  const y = m.dgBaseY
  const zFront = m.totalZ / 2
  const zBack = -m.totalZ / 2
  const xEast = m.totalX / 2
  const xWest = -m.totalX / 2

  const push = (
    key: AssetKey,
    x: number,
    z: number,
    rot: number,
    meta: Placement['meta'],
  ) => {
    placements.push({
      templateKey: key,
      position: [x, y, z],
      rotationY: rot,
      scale,
      meta,
    })
  }

  // ---------- 前后檐 ----------
  // 柱头科：每根檐柱一攒（相邻开间共用柱头，故按柱位放，不按开间端点放，避免重叠）
  const isCornerX = (x: number) => Math.abs(Math.abs(x) - m.totalX / 2) < 1e-6
  for (const side of ['S', 'N'] as const) {
    const z = side === 'S' ? zFront : zBack
    const rot = SIDE_ROT[side]
    for (let pi = 0; pi < m.pillarXs.length; pi++) {
      const x = m.pillarXs[pi]
      // 庑殿类建筑的角柱用角科，跳过（四角统一生成）
      if (hip && isCornerX(x)) continue
      push(keys.pillar, x, z, rot, {
        kind: 'pillar',
        side,
        bay: Math.min(pi, m.bays.length - 1),
        indexInBay: 0,
        templateDoukou,
        degraded: false,
      })
    }
    // 平身科：只排开间内部（去掉两端柱头位置）
    for (let bi = 0; bi < m.bays.length; bi++) {
      const bay = m.bays[bi]
      const offsets = spanOffsets(bay.spans, bay.spacing)
      for (let i = 1; i < bay.spans - 1; i++) {
        push(keys.fillgap, bay.center + offsets[i], z, rot, {
          kind: 'fillgap',
          side,
          bay: bi,
          indexInBay: i,
          templateDoukou,
          degraded: false,
        })
      }
    }
  }

  // ---------- 四角（角科）----------
  if (hip) {
    const corners: { sx: number; sz: number; rot: number; side: 'S' | 'N' | 'E' | 'W' }[] = [
      { sx: 1, sz: 1, rot: 0, side: 'S' },
      { sx: 1, sz: -1, rot: -HALF_PI, side: 'E' },
      { sx: -1, sz: 1, rot: HALF_PI, side: 'W' },
      { sx: -1, sz: -1, rot: Math.PI, side: 'N' },
    ]
    for (const c of corners) {
      push(keys.corner, c.sx * xEast, c.sz * zFront, c.rot, {
        kind: 'corner',
        side: c.side,
        bay: c.sx > 0 ? m.bays.length - 1 : 0,
        indexInBay: 0,
        templateDoukou,
        degraded: false,
      })
    }

    // ---------- 两山（山面）----------
    // 攒数按进深 / 11 斗口 取整（+1 为两端角科），等距排布
    const sideGaps = Math.max(1, Math.round(m.totalZ / (K.DOUGONG_SPAN * m.dk)))
    const sideSpans = sideGaps + 1
    const offset = spanOffsets(sideSpans, K.DOUGONG_SPAN * m.dk)
    for (const side of ['E', 'W'] as const) {
      const x = side === 'E' ? xEast : xWest
      const rot = SIDE_ROT[side]
      for (let i = 1; i < sideSpans - 1; i++) {
        push(keys.fillgap, x, offset[i], rot, {
          kind: 'fillgap',
          side,
          bay: 0,
          indexInBay: i,
          templateDoukou,
          degraded: false,
        })
      }
      // 山面无柱，全用平身科（平板枋由顺梁/趴梁承托）
    }
  }

  const summary = {
    corner: placements.filter((q) => q.meta.kind === 'corner').length,
    pillar: placements.filter((q) => q.meta.kind === 'pillar').length,
    fillgap: placements.filter((q) => q.meta.kind === 'fillgap').length,
    spacing: K.DOUGONG_SPAN * m.dk,
    spansPerBay: m.bays.map((b) => b.spans),
  }
  return { placements, summary }
}

/** 柱位列表（含金柱/山面柱），供柱网层与梁架层使用 */
export interface ColumnSlot {
  x: number
  z: number
  kind: 'eave' | 'corner' | 'gable' | 'jin'
  diameter: number
}

export function columnSlots(p: BuildingParams, m: Modulus): ColumnSlot[] {
  const out: ColumnSlot[] = []
  const hip = p.roofType === 'wudian' || p.roofType === 'xieshan' || p.roofType === 'luding'
  const zs = [m.totalZ / 2, -m.totalZ / 2]
  for (const z of zs) {
    for (let i = 0; i < m.pillarXs.length; i++) {
      const x = m.pillarXs[i]
      const isCorner = (i === 0 || i === m.pillarXs.length - 1) && hip
      out.push({
        x,
        z,
        kind: isCorner ? 'corner' : 'eave',
        diameter: K.PILLAR_D_EAVE * m.dk,
      })
    }
  }
  // 两山面柱（庑殿/歇山）
  if (hip) {
    for (const x of [m.totalX / 2, -m.totalX / 2]) {
      for (const z of zs) {
        if (out.some((c) => Math.abs(c.x - x) < 1e-6 && Math.abs(c.z - z) < 1e-6)) continue
        out.push({ x, z, kind: 'gable', diameter: K.PILLAR_D_EAVE * m.dk })
      }
    }
  }
  return out
}
