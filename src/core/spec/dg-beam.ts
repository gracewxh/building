/**
 * 柱头科的挑尖梁 / 抱头梁（`pbeam-<style>.glb`）
 * ---------------------------------------------------------------------------
 * 为什么单独成一层：源码里挑尖梁是**柱头科本体 mesh 里烘的一根梁**，靠
 * `dgPillarGN` 的 Length 输入按建筑现算长度（`buildDougong.py:410-417`：
 * `extendLength = tailExtend / scale[1]`）。长度随面阔/进深变，静态资产里
 * 烘死必然错，所以导出时按连通分量把它从本体里**整块切出来**单独出资产
 * （`scripts/blender/export-dougong.py`），运行时按 `DgPlacement.tail` 拉伸。
 *
 * 三件事必须先弄清，否则梁会摆错位置：
 *
 * 1. **檐外是 Blender −y**。`dg-fang.ts` 的 `FangSpec.y` 注释写着「正 = 室内侧，
 *    负 = 檐外」，挑檐枋在 `y = −0.48`（单翘单昂）。所以梁的檐外端（梁头）是
 *    局部 y 的**最小值**，室内端恒为 +1.600。
 *
 * 2. **`tail` 是从正心线量起的**，不是从梁头。源码通檐取 `y_total/2`，
 *    对一栋进深 6.4 m 的房子就是「从柱轴往室内伸 3.2 m」正好到中线，
 *    再靠 Mirror modifier 让前后檐两根在中线接上 —— 这就是「通檐」。
 *    廊间取 `廊步 − PD/4`，即伸到金柱轴线再过 1/4 柱径（源码注释「搭接了
 *    1/4 更好看」）。两种口径都以正心为起点，所以渲染时室内端 = −tail。
 *
 * 3. **glTF 把 Blender 的 y 翻成 three 的 −z**（`(x, z, −y)`，纯旋转）。
 *    于是 three 局部系里：檐外端是 **+z**、室内端是 **−z**、竖直是 y。
 *    这张表直接用 three 系，省得渲染层反复换号。
 *
 * ⚠️ 实测结论（`scripts/blender/probe-dg-pillar-beam-gn.py`）：`dgPillarGN`
 * 的 Length 在 Blender 5.1 下**写了不生效** —— 读回值正确、求值后的梁一点不动，
 * 反而比未加 GN 的原始 mesh 更短（−0.964..+0.208 vs −0.964..+1.600）。
 * 所以不能指望读资产的 bake 结果，只能自己按表拉伸。
 *
 * 尺寸全部实测自 `acaAssets.blend` 六档「柱头科」对象，由
 * `scripts/blender/probe-dg-pbeam.py` 生成；`scripts/analyze/check-pbeam-glb.mjs`
 * 逐档核对导出的 GLB 顶点范围与表**零偏差**。
 */

import { FANG_TABLE } from './dg-fang'

export interface PillarBeamSpec {  /** 檐外端（梁头）在 three 局部的 +z：梁伸出正心线多少（米 @DK = 0.08） */
  zOut: number
  /** 室内端在 three 局部的 z（负值）：资产**烘焙**的伸入长度，拉伸前 */
  zIn: number
  /** 梁的最低点（three 局部 y，相对斗栱底面） */
  yLow: number
  /** 梁的最高点 —— 用于核对梁没有顶穿坐斗 / 挑檐桁 */
  yHigh: number
  /** 梁宽的一半（three 局部 x） */
  xHalf: number
}

/**
 * index = `dg_style`，与 `dougong.ts` 的 `DOUGONG_TABLE` 顺序一致。
 *
 * 注：0 一斗三升 / 1 斗口单昂 / 5 宋-四铺作 的梁在 mesh 里不是单块，
 * 由 2~4 个连通分量拼成（导出时按「进深跨度 > 1.0 m」一起搬走），
 * 这里给的是它们的**并集**范围。
 */
export const PILLAR_BEAM: readonly PillarBeamSpec[] = [
  /* 0 一斗三升 */ { zOut: +0.4, zIn: -1.6, yLow: +0.096, yHigh: +0.576, xHalf: 0.16 },
  /* 1 斗口单昂 */ { zOut: +0.64, zIn: -1.6, yLow: +0.256, yHigh: +0.856, xHalf: 0.16 },
  /* 2 单翘单昂 */ { zOut: +0.9642, zIn: -1.6, yLow: +0.416, yHigh: +1.136, xHalf: 0.24 },
  /* 3 斗口重昂 */ { zOut: +0.9642, zIn: -1.6, yLow: +0.416, yHigh: +1.136, xHalf: 0.24 },
  /* 4 单翘重昂 */ { zOut: +1.1642, zIn: -1.6, yLow: +0.576, yHigh: +1.422, xHalf: 0.24 },
  /* 5 宋-四铺作 */ { zOut: +0.8265, zIn: -1.6, yLow: +0.043, yHigh: +1.245, xHalf: 0.21 },
]

/** 档位缺表时回退到单翘单昂（与 `Stage.tsx` 的 `dgStyleOf` 回退档一致） */
export const PILLAR_BEAM_FALLBACK = 2

export function beamSpecOf(style: number): PillarBeamSpec {
  return PILLAR_BEAM[style] ?? PILLAR_BEAM[PILLAR_BEAM_FALLBACK]
}

/**
 * 梁头（可见段）的起点 `zHead`：最外侧那道枋（挑檐枋 / 撩檐枋）所在的 z。
 *
 * **为什么在这切**：梁头那截「桃尖」是有雕饰的，等比拉伸会把斜度拉平 ——
 * 第一版就是整根按 `tail` 缩放，梁头被拉长 2.6 倍，看上去上下变窄了。
 * 挑檐枋以外才是看得见的梁头，往里全是压在枋 / 斗 / 栱 下面的梁身，
 * 所以把拉伸限制在 `z < zHead` 这一段，梁头一个顶点都不动。
 *
 * 反证：一斗三升（style 0）的挑檐枋正好在正心线 `y = 0`，算得 `zHead = 0`，
 * 与实测轮廓吻合 —— 该档等截面段恰是 z ∈ [−1.600, 0.000]、梁头段 0.400 m。
 */
export function beamHeadStart(style: number): number {
  const spec = FANG_TABLE[style] ?? FANG_TABLE[PILLAR_BEAM_FALLBACK]
  // 檐外是负 y（见 dg-fang.ts 的 FangSpec.y 注释），取最外那道
  const outer = Math.min(...spec.map((f) => f.y))
  return -outer
}

/**
 * 梁身（`z < zHead`）要拉多少倍。
 *
 * 梁头固定不动 ⇒ 缩放中心在 `zHead`：z' = zHead + (z − zHead)·k。
 * 室内端要落到 `−tail`（正心线向内的伸出长度），于是
 *   k = (zHead − (−tail/s)) / (zHead − zIn)
 * `tail` 是世界米数，先按斗栱组缩放 `s` 除回局部。
 */
export function beamBodyStretch(spec: PillarBeamSpec, zHead: number, tail: number, s: number) {
  const zInWanted = s > 0 ? -tail / s : -tail
  const span = zHead - spec.zIn
  const k = span > 1e-9 ? (zHead - zInWanted) / span : 1
  return { k, zInWanted, span }
}

/**
 * 就地把梁的**梁身**沿轴拉伸，梁头（`z > zHead`）一个顶点都不动。
 *
 * 作用在几何体的局部坐标上：three 局部 z = 梁的纵向（+z 朝檐外），
 * 见 `PILLAR_BEAM` 的坐标说明。只在**每种拉伸比各做一次**，不要在每帧做。
 */
export function remapBeamPositions(pos: BufferAttributeLike, zHead: number, k: number): number {
  let moved = 0
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i)
    if (z < zHead) {
      pos.setZ(i, zHead + (z - zHead) * k)
      moved++
    }
  }
  pos.needsUpdate = true
  return moved
}

/** 只用到 `BufferAttribute` 的这三个方法，避免 spec 层依赖 three */
export interface BufferAttributeLike {
  count: number
  getZ(i: number): number
  setZ(i: number, v: number): unknown
  needsUpdate: boolean
}
