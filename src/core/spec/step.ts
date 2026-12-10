/**
 * 踏跺（台基前台阶）—— 复刻 `buildPlatform.py:276-700` 的尺寸链
 * ---------------------------------------------------------------------------
 * ACA 侧 `bData.step_list` 是逐开间的 ID 列表（`"1/0#2/0"` = 第 1↔2 号柱之间），
 * golden 导出成了 `<IDPropertyGroup ...>` 的 repr 字符串（无信息量，已丢弃），
 * 因此本层用三枚**参数化字段**代替逐间点选：
 *
 *   step_side  踏跺朝向：none / front(南) / front_back(南北) / east_west(东西) / all(四周)
 *   step_span  分布：center(明间一座) / each(每间一座)
 *   step_width 宽度比例：ACA `stepData.width`（0.3~1，1 = 与开间同宽）
 *
 * ## 尺寸事实（全部来自源码，非拟合）
 *
 *   STEP_RATIO    = 2      踏跺进深 = 2 × 台明高（const.py:127）
 *   STEP_HEIGHT   = 0.16   每级踏步高上限（const.py:129，刘大可 P418）
 *   GROUND_BORDER = 0.05   土衬露明（const.py:133）
 *   BEVEL_HIGH    = 0.02   倒角（const.py:324）
 *   阶条石宽      = platform_extend − pillar_diameter，上限 14.4 DK（:475-480）
 *
 * ## 与源码的两处简化（已核，视觉等价）
 *
 * 1. 源码用 addCube + bisect 把垂带裁成三角（`pStart=(0,D/2,H/2)`），
 *    这里直接按三角棱柱构造，剖面斜率取「台明顶边缘 → 前缘地面」= (H−GB)/D，
 *    与象眼石斜面（斜率 (H−0.16−GB)/(D−0.32)）相差 1e-3 量级，拼成一条连续斜边。
 * 2. 源码「三连踏跺」用前后相邻关系决定垂带是否对齐柱中线；这里等价的判据是
 *    `step_width === 1` —— 此时垂带正落在柱中线，每间一座自然连做。
 */

import type { BData, StepSide, StepSpan } from './bdata'

export const STEP_RATIO = 2
export const STEP_HEIGHT = 0.16
export const STEP_GROUND_BORDER = 0.05
export const STEP_BEVEL = 0.02
/** 阶条石宽上限 = PLATFORM_EXTEND × PILLAR_D_EAVE（DK） */
export const STEP_STONE_EXT = 2.4 * 6

/** 轴对齐盒体（台阶）：局部 Blender 轴序，(z=0) 是地面 */
export interface StepBox {
  /** 几何中心 [x, y, z] */
  loc: [number, number, number]
  /** [dx, dy, dz] */
  size: [number, number, number]
}

/**
 * 三角棱柱（垂带 / 象眼石）：剖面定义在 (y, z) 平面，沿 x 挤出。
 * `cx` 是棱柱中心 x，`width` 是挤出宽度。
 */
export interface StepPrism {
  cx: number
  width: number
  pts: [number, number][]
}

export interface StepUnit {
  /** 踏跺中心（Blender 轴序；z=0 为地面） */
  center: [number, number, number]
  dir: 'S' | 'N' | 'E' | 'W'
  /** three.js 绕 Y 的 yaw（Blender Rz 换轴后取负） */
  yaw: number
  /** 开间净宽（未缩放） */
  bayWidth: number
  /** 踏跺进深 = 2 × 台明高 */
  depth: number
  height: number
  boxes: StepBox[]
  prisms: StepPrism[]
}

const SIDES_OF: Record<Exclude<StepSide, 'none'>, StepUnit['dir'][]> = {
  front: ['S'],
  front_back: ['S', 'N'],
  east_west: ['E', 'W'],
  all: ['S', 'N', 'E', 'W'],
}

/** 阶条石宽：`pe − pd`，负值归零，上限 14.4 DK（buildPlatform.py:475-480） */
export function stepStoneWidth(b: BData): number {
  let sw = b.platform_extend - b.pillar_diameter
  if (sw < 0) sw = 0
  const max = STEP_STONE_EXT * b.DK
  return sw > max ? max : sw
}

/**
 * 生成全部踏跺。
 *
 * @param netX 该实例的扩展柱网 X（升序、对称，来自 getFloorGrid）
 * @param netY 同 Y
 */
export function getStepData(b: BData, netX: number[], netY: number[]): StepUnit[] {
  const side = b.step_side as StepSide
  const ph = b.platform_height
  if (!ph || ph <= 0) return []
  if (!side || side === 'none') return []
  const dirs = SIDES_OF[side]
  if (!dirs) return []

  const pe = b.platform_extend
  const sw = stepStoneWidth(b)
  const D = ph * STEP_RATIO
  const count = Math.max(1, Math.round(ph / STEP_HEIGHT))
  const stepH = (ph - STEP_GROUND_BORDER) / count
  const stepD = D / count
  const bevel = STEP_BEVEL
  const ratio = Math.min(1, Math.max(0.3, b.step_width || 1))

  const xTotal = netX[netX.length - 1] - netX[0]
  const yTotal = netY[netY.length - 1] - netY[0]
  const span = (b.step_span as StepSpan) === 'each' ? 'each' : 'center'

  const out: StepUnit[] = []

  const buildUnit = (
    dir: StepUnit['dir'],
    center: [number, number, number],
    yaw: number,
    pitch: number,
  ) => {
    /**
     * 不连做时（width<1）踏跺做在柱边线内侧：先扣一条阶条石宽，再乘缩放
     * （buildPlatform.py:539-543）。下限保证踏步仍有净宽。
     */
    const pWidth = ratio < 1 ? Math.max(sw + 0.06, (pitch - sw) * ratio) : pitch
    const stepW = Math.max(0.06, pWidth - sw)

    const boxes: StepBox[] = []
    for (let i = 0; i < count; i++) {
      /**
       * 源码每级是一块薄板（厚 stepH）向上 array（buildPlatform.py:660-690），
       * 板下是空的 —— 正面看不出来，低角度看会露出缝隙。
       * 这里改为「从地面砌到该级踏面」的实心块：踏面标高与源码完全一致
       * （top = GB + stepH×(i+1)），外形轮廓不变，只是把空腔填实。
       */
      const top = STEP_GROUND_BORDER + stepH * (i + 1)
      boxes.push({
        // 源码从前往后 array：中心 y = −D/2 + stepD×(1.5+i)
        loc: [0, -D / 2 + stepD * (1.5 + i), top / 2],
        size: [stepW, stepD + bevel * 2, top],
      })
    }

    const prisms: StepPrism[] = []
    if (sw > 0) {
      const zBase = STEP_GROUND_BORDER
      /** 垂带：台明顶边缘 → 前缘地面的一条斜边（宽 = 阶条石宽） */
      const chuidai: [number, number][] = [
        [D / 2, zBase],
        [D / 2, ph],
        [-D / 2, zBase],
      ]
      /**
       * 象眼石：台阶两侧下方的三角填心。
       * 源码尺寸 `(sw, D − 0.32, H − GB − 0.16)`，中心 y=0.16 ⟹ 沿 y 从
       * `−D/2+0.32` 到 `D/2`，顶面 `H−0.16`。
       */
      const xiangyan: [number, number][] = [
        [D / 2, zBase],
        [D / 2, ph - STEP_HEIGHT],
        [-D / 2 + STEP_HEIGHT * STEP_RATIO, zBase],
      ]
      for (const sx of [-1, 1]) {
        prisms.push({ cx: (sx * pWidth) / 2, width: sw, pts: chuidai })
        // 内缩 4mm，避免与垂带共面 z-fighting
        prisms.push({
          cx: (sx * pWidth) / 2,
          width: Math.max(0.01, sw - 0.004),
          pts: xiangyan,
        })
      }
    }

    out.push({
      center,
      dir,
      yaw,
      bayWidth: pitch,
      depth: D,
      height: ph,
      boxes,
      prisms,
    })
  }

  const pick = (bays: number) => {
    if (span === 'each') return Array.from({ length: bays }, (_, i) => i)
    return [Math.floor((bays - 1) / 2)]
  }

  for (const dir of dirs) {
    if (dir === 'S' || dir === 'N') {
      const sign = dir === 'S' ? -1 : 1
      const y = sign * (yTotal / 2 + pe + D / 2)
      const yaw = dir === 'S' ? 0 : Math.PI
      for (const i of pick(netX.length - 1)) {
        const x = (netX[i] + netX[i + 1]) / 2
        buildUnit(dir, [x, y, 0], yaw, netX[i + 1] - netX[i])
      }
    } else {
      const sign = dir === 'E' ? 1 : -1
      const x = sign * (xTotal / 2 + pe + D / 2)
      // 东：Rz(90°) → yaw −π/2；西：Rz(270°) → yaw +π/2
      const yaw = dir === 'E' ? -Math.PI / 2 : Math.PI / 2
      for (const i of pick(netY.length - 1)) {
        const y = (netY[i] + netY[i + 1]) / 2
        buildUnit(dir, [x, y, 0], yaw, netY[i + 1] - netY[i])
      }
    }
  }

  return out
}
