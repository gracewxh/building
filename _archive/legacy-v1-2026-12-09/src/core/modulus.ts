/**
 * 模数计算层（纯 TypeScript，不 import three，可单元测试）
 * ---------------------------------------------------------------
 * 输入：BuildingParams（斗口、开间、进深、屋顶类型…）
 * 输出：Modulus —— 柱位、檩位（举架算出来的）、斗科顶部、檐出、脊高……
 *
 * 清式口径说明：
 *  1) 面阔 = 攒数 × 11 斗口，故所有开间宽都是 11 的倍数，斗科自动对齐；
 *  2) 檐柱径 6 斗口、高 57 斗口（ACA const.py / 马炳坚）；
 *  3) 举架是"逐架加举"：第 k 步架升高 = 系数_k × 该步架水平长，
 *     系数序列自檐步向上插值（五檩：檐步五举、脊步九举）。
 */

import type { Bay, BuildingParams, Modulus, Purlin } from '../types'
import { BAY_SPANS_DK, K, DOUGONG_TABLE } from '../config/consts'

export const DEFAULT_PARAMS: BuildingParams = {
  doukou: 0.08,
  bayCount: 3,
  depthSteps: 4,
  stepDk: 22,
  roofType: 'xieshan',
  ridgeForm: 'jianshan',
  useDougong: true,
  dougong: 'yidousansheng',
  liftRatios: [...K.LIFT_SMALL],
  push: 0.1,
  retract: 4,
  lift: 6, // 翘四 = 4 椽径 = 6 斗口
  flare: 4.5, // 冲三 = 3 椽径 = 4.5 斗口
  wallType: 'geshan',
  platformHeight: 2,
  steps: true,
  tileInstances: true,
  paintScheme: 'hexicaihua',
}

/** 按开间数生成面阔序列（斗口）。中间最宽，向两侧递减 */
export function makeBaySpans(bayCount: number): number[] {
  const n = Math.max(1, Math.round(bayCount))
  const out: number[] = []
  const mid = (n - 1) / 2
  for (let i = 0; i < n; i++) {
    const d = Math.abs(i - mid)
    if (d === 0) out.push(BAY_SPANS_DK.ming)
    else if (d === 1) out.push(BAY_SPANS_DK.ci)
    else if (d === 2) out.push(BAY_SPANS_DK.shao)
    else out.push(BAY_SPANS_DK.jin)
  }
  // 两两对称（3 间以上两侧应完全一致）
  for (let i = 0; i < n; i++) out[n - 1 - i] = out[i]
  return out
}

/** 在系数数组中线性插值（t ∈ [0,1]） */
function lerpArr(arr: number[], t: number): number {
  if (arr.length === 1) return arr[0]
  const x = Math.max(0, Math.min(1, t)) * (arr.length - 1)
  const i = Math.floor(x)
  const f = x - i
  return i + 1 < arr.length ? arr[i] * (1 - f) + arr[i + 1] * f : arr[arr.length - 1]
}

export function computeModulus(p: BuildingParams): Modulus {
  const dk = p.doukou
  const pd = K.PILLAR_D_EAVE * dk

  // ---------- 1. 面阔 ----------
  const spansDk = p.baySpansDk && p.baySpansDk.length === p.bayCount ? p.baySpansDk : makeBaySpans(p.bayCount)
  const spacing = K.DOUGONG_SPAN * dk

  const bays: Bay[] = []
  let cursor = 0
  for (let i = 0; i < spansDk.length; i++) {
    // 攒当 = 11 斗口：开间内"间隔数" = 面阔/11，两端是柱头科，故总攒数 = 间隔数 + 1
    const gaps = Math.max(1, Math.round(spansDk[i] / K.DOUGONG_SPAN))
    const width = gaps * spacing
    bays.push({ index: i, center: 0, width, spans: gaps + 1, gaps, spacing })
    cursor += width
  }
  const totalX = cursor
  let x = -totalX / 2
  for (const b of bays) {
    b.center = x + b.width / 2
    x += b.width
  }
  const pillarXs = bays.map((b) => b.center - b.width / 2).concat([totalX / 2])

  // ---------- 2. 进深与举架 ----------
  const steps = Math.max(2, Math.round(p.depthSteps / 2) * 2) // 前后对称，取偶数
  const stepLen = Math.max(6, p.stepDk) * dk
  const totalZ = steps * stepLen
  const pillarZs = [-totalZ / 2, totalZ / 2]

  const pilH = K.PILLAR_H_EAVE * dk
  const platformH = p.platformHeight * pd
  const pillarTopY = platformH + pilH

  const dgSpec = DOUGONG_TABLE[p.dougong]
  // 平板枋压在额枋上，斗科坐在平板枋上（清式：额枋 → 平板枋 → 斗科 → 正心桁）
  const pingbanfangH = K.PINGBANFANG_H * dk
  const dgBaseY = pillarTopY + pingbanfangH
  const dgH = p.useDougong ? dgSpec.heightDk * dk : 2 * dk
  const dgOut = p.useDougong ? dgSpec.outDk * dk : 0
  const dgTopY = dgBaseY + dgH

  const hengR = (K.HENG_COMMON_D * dk) / 2
  /** 正心桁（檐檁）上皮标高 */
  const eavePurlinY = dgTopY + hengR * 2

  const eaveOut = (K.YANCHUAN_EX + K.FLYRAFTER_EX + K.EAVETILE_EX) * dk // 檐椽 + 飞椽 + 瓦当

  // 单侧步数 m（檐檁 → 脊檁）
  const m = steps / 2
  const r0 = p.liftRatios[0] ?? 0.5

  // 逐架加举：k = 0 是檐檁，k = m 是脊檁（共 m+1 根/单侧）
  // 第 k 步（k=1..m）的举高系数按 (k-1)/(m-1) 在举架序列里插值：
  //   五檩(m=2)：檐步五举(0.5)、脊步九举(0.9)；
  //   七檩(m=3)：五举、约七举、九举。
  const purlins: Purlin[] = []
  let rise = 0
  for (let k = 0; k <= m; k++) {
    const ratioUse = k === 0 ? 0 : m > 1 ? lerpArr(p.liftRatios, (k - 1) / (m - 1)) : r0
    if (k > 0) rise += ratioUse * stepLen
    const z = totalZ / 2 - k * stepLen
    purlins.push({
      step: k,
      z,
      y: eavePurlinY + rise,
      d: K.HENG_COMMON_D * dk,
      name: k === 0 ? '檐檁（正心桁）' : k === m ? '脊檁' : `金檁（第${k}步）`,
      isRidge: k === m,
      run: k * stepLen,
      rise,
    })
  }
  const ridgePurlin = purlins[purlins.length - 1]

  // 檐口（瓦面最低点）：沿檐步坡度顺延出檐
  const mud = K.ROOFMUD_H * dk
  const eaveEdgeY = eavePurlinY + mud - r0 * eaveOut

  // ---------- 3. 汇总 ----------
  const eaveHalfX = totalX / 2 + eaveOut
  const eaveHalfZ = totalZ / 2 + eaveOut

  // 歇山：山花外皮 = 山面檐檁中线内移"收山"（默认一檩径 4 斗口）
  const shanhuaX = Math.max(dk * 10, totalX / 2 - p.retract * dk)
  const shanhuaY = purlins.length > 1 ? purlins[1].y : ridgePurlin.y

  const juanpeng = p.ridgeForm === 'juanpeng'
  const ridgeY =
    ridgePurlin.y +
    mud +
    (juanpeng ? K.JUANPENG_PUMP * dk : 0)

  // 推山：庑殿正脊加长（简化模型：脊半长 = 檐口半宽 − 檐口半深 ×(1−push)）
  const hip = p.roofType === 'wudian' || p.roofType === 'luding'
  const ridgeHalf = hip
    ? Math.max(dk * 8, eaveHalfX - eaveHalfZ * (1 - p.push))
    : Math.max(dk * 8, shanhuaX - (p.roofType === 'xieshan' ? 0 : 0))

  return {
    dk,
    pd,
    bays,
    totalX,
    totalZ,
    pillarH: pilH,
    pillarD: K.PILLAR_D_EAVE * dk,
    platformH,
    dgH,
    dgOut,
    eaveOut,
    pillarTopY,
    dgBaseY,
    pingbanfangH,
    dgTopY,
    eavePurlinY,
    purlins,
    eaveEdgeY,
    ridgeY,
    ridgeHalf,
    eaveHalfX,
    eaveHalfZ,
    pillarXs,
    pillarZs,
    shanhuaX,
    shanhuaY,
    stepLen,
  }
}

/** 便捷：把斗口倍数换算为米 */
export const dkm = (dk: number, k: number) => dk * k
