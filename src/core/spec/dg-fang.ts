/**
 * 斗栱枋子（正心枋 / 拽枋 / 井口枋 / 挑檐枋 / 栱垫板 / 牛脊枋）
 * ---------------------------------------------------------------------------
 * 规则来源：`ACA-Builder-main/buildDougong.py`
 *   · 主循环   `buildDougong:714-737`  遍历柱头科的子件：名字含「栱垫板」的走
 *              `__buildDGFangbyRoom`（按间/按进深逐根），其余走
 *              `__buildDGFangbyBuilding`（通长 + 出梢）
 *   · 按栋     `__buildDGFangbyBuilding:147-284`
 *   · 按间     `__buildDGFangbyRoom:286-380`
 *
 * **尺寸不推导，全部实测**。`scripts/blender/probe-dg-fang.py` 直接读
 * `acaAssets.blend` 里六档「柱头科」对象的子件，把 location 与包围盒摊成
 * `FANG_TABLE`（单位米，@DK = 0.08；与 `dougong.ts` 的 DK_BASE 同口径）。
 *
 * 两条来源路径的差别（照搬，不做「统一」）：
 *   1. 通长枋：檐面摆在 `net_y[0] + yLoc`，四坡顶再出一根山面摆在
 *      `net_x[-1] − yLoc` 并转 90°；源码两侧靠 Mirror modifier 生成，这里展开成
 *      两根。若落点正好在 0，源码会把自己叠一份 —— 这里按 `|pos| < 1e-9` 去重。
 *   2. 栱垫板：檐面按**间**（长度 = 间宽、中心 = 间中点），四坡顶山面按**进深**
 *      逐根，摆放起点是 `net_x[0]` 而不是通长那套 `net_x[-1] − yLoc`。
 */

import type { BData } from './bdata'
import { netXList, netYList } from './floor'
import { PINGBANFANG_H_DK } from './dougong'

/**
 * 四坡顶集合，与 `dg-layout.ts` 的 `FOUR_SLOPE` 同源。
 * 源码 `const.py` 的字符串枚举与本项目 `roof_style` 的**命名**有出入（5/9 互换），
 * 但数字集合一致，斗栱相关分支只按数字判断，不受命名影响（见 docs/36 §1.2）。
 */
const FOUR_SLOPE = new Set([1, 2, 5, 8, 9])
/** 悬山族：悬山 + 悬山卷棚（源码 ROOF_XUANSHAN / _JUANPENG） */
const XUANSHAN = new Set([3, 6])
/** 硬山族：硬山 + 硬山卷棚 */
const YINGSHAN = new Set([4, 7])
/** 平坐（源码 ROOF_BALCONY） */
const BALCONY = 9

/** `const.py:242` YANCHUAN_EX = 14 DK（檐椽平出）；悬山出梢取 2 椽径 */
const YANCHUAN_EX_DK = 14
/** `const.py:219-220` HENG_COMMON_D = 4 DK，HENG_EXTEND = 4 × 2.6 = 10.4 DK */
const HENG_EXTEND_DK = 10.4
/** `const.py:265-267` 平坐扩展 7 DK、挂檐板厚 0.5 DK */
const BALCONY_EXTENT_DK = 7
const BALCONY_EAVE_Y_DK = 0.5

/** 材质三套：连接枋（青绿）/ 栱垫板（赭红）/ 挑檐枋（工王云偏蓝） */
export type FangTone = 'connect' | 'board' | 'tiaoyan'

export interface FangSpec {
  /** 子件名（去掉档位前缀后的中文名，如 `正心枋.上`） */
  name: string
  /** 相对柱心的进深偏移（米 @DK=0.08；正 = 室内侧，负 = 檐外） */
  y: number
  /**
   * 相对斗栱**底面**的标高（米 @DK=0.08）。
   *
   * 取资产对象的 `location.z`，而它是**底面**不是中心 —— 这一点由实测反证：
   * `z + h` 恰好等于各档 `dg_height`（0.416 / 0.576 / 0.736 / 0.896，残差 0），
   * 若当成中心 `z + h/2` 就全部差半个枋高。渲染时要自己补 `+h/2`。
   */
  z: number
  /** 进深厚度（米） */
  w: number
  /** 高（米） */
  h: number
  /** true = 按间 / 按进深逐根拉伸（源码 `__buildDGFangbyRoom`） */
  byRoom: boolean
  tone: FangTone
}

/**
 * 六档斗栱的枋子清单（index = `dg_style`，顺序与 `DOUGONG_TABLE` 一致）。
 *
 * 全部来自 `probe-dg-fang.py` 的实测输出，例如单翘单昂（style 2）：
 *   井口枋   y=+0.480 z=0.736 0.100×0.240
 *   外拽枋   y=−0.240 z=0.576 0.100×0.160
 *   挑檐枋   y=−0.480 z=0.576 0.100×0.160
 *   栱垫板   y= 0     z=0.208 0.030×0.416（按间）
 *   正心枋.上/中/下  z=0.736 / 0.576 / 0.416
 *   里拽枋   y=+0.240 z=0.576 0.100×0.160
 *
 * 一斗三升只有 2 件（挑檐枋 + 小号栱垫板），宋式 4 件（平棊枋 / 正心枋 /
 * 牛脊枋 / 栱垫板），且截面明显更大、不走清式斗口比例 —— 这也说明为什么
 * 尺寸必须实测而不能按「几跳 × 几斗口」推。
 */
export const FANG_TABLE: readonly (readonly FangSpec[])[] = [
  // ── 0 一斗三升 ────────────────────────────────────────────────────
  [
    { name: '挑檐枋', y: 0, z: 0.256, w: 0.1, h: 0.16, byRoom: false, tone: 'tiaoyan' },
    { name: '栱垫板', y: 0, z: 0.128, w: 0.03, h: 0.256, byRoom: true, tone: 'board' },
  ],
  // ── 1 斗口单昂 ────────────────────────────────────────────────────
  [
    { name: '井口枋', y: 0.24, z: 0.416, w: 0.1, h: 0.24, byRoom: false, tone: 'connect' },
    { name: '挑檐枋', y: -0.24, z: 0.416, w: 0.1, h: 0.16, byRoom: false, tone: 'tiaoyan' },
    { name: '栱垫板', y: 0, z: 0.208, w: 0.03, h: 0.416, byRoom: true, tone: 'board' },
    { name: '正心枋', y: 0, z: 0.416, w: 0.1, h: 0.28, byRoom: false, tone: 'connect' },
  ],
  // ── 2 单翘单昂 ────────────────────────────────────────────────────
  [
    { name: '井口枋', y: 0.48, z: 0.736, w: 0.1, h: 0.24, byRoom: false, tone: 'connect' },
    { name: '外拽枋', y: -0.24, z: 0.576, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
    { name: '挑檐枋', y: -0.48, z: 0.576, w: 0.1, h: 0.16, byRoom: false, tone: 'tiaoyan' },
    { name: '栱垫板', y: 0, z: 0.208, w: 0.03, h: 0.416, byRoom: true, tone: 'board' },
    { name: '正心枋.上', y: 0, z: 0.736, w: 0.1, h: 0.24, byRoom: false, tone: 'connect' },
    { name: '正心枋.中', y: 0, z: 0.576, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
    { name: '正心枋.下', y: 0, z: 0.416, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
    { name: '里拽枋', y: 0.24, z: 0.576, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
  ],
  // ── 3 斗口重昂（实测与 2 完全同尺寸，资产复用） ────────────────────
  [
    { name: '井口枋', y: 0.48, z: 0.736, w: 0.1, h: 0.24, byRoom: false, tone: 'connect' },
    { name: '外拽枋', y: -0.24, z: 0.576, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
    { name: '挑檐枋', y: -0.48, z: 0.576, w: 0.1, h: 0.16, byRoom: false, tone: 'tiaoyan' },
    { name: '栱垫板', y: 0, z: 0.208, w: 0.03, h: 0.416, byRoom: true, tone: 'board' },
    { name: '正心枋.上', y: 0, z: 0.736, w: 0.1, h: 0.24, byRoom: false, tone: 'connect' },
    { name: '正心枋.中', y: 0, z: 0.576, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
    { name: '正心枋.下', y: 0, z: 0.416, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
    { name: '里拽枋', y: 0.24, z: 0.576, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
  ],
  // ── 4 单翘重昂（三跳，多一层外拽 / 里拽） ─────────────────────────
  [
    { name: '井口枋', y: 0.72, z: 0.896, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
    { name: '外拽枋.上', y: -0.48, z: 0.736, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
    { name: '外拽枋.下', y: -0.24, z: 0.576, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
    { name: '挑檐枋', y: -0.72, z: 0.736, w: 0.1, h: 0.16, byRoom: false, tone: 'tiaoyan' },
    { name: '栱垫板', y: 0, z: 0.208, w: 0.03, h: 0.416, byRoom: true, tone: 'board' },
    { name: '正心枋.上', y: 0, z: 0.736, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
    { name: '正心枋.中', y: 0, z: 0.576, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
    { name: '正心枋.下', y: 0, z: 0.416, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
    { name: '里拽枋.上', y: 0.48, z: 0.736, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
    { name: '里拽枋.下', y: 0.24, z: 0.576, w: 0.1, h: 0.16, byRoom: false, tone: 'connect' },
  ],
  // ── 5 宋-四铺作（体系不同：尺寸大、只有 4 件，牛脊枋包住桁） ────────
  [
    { name: '平棊枋', y: 0.45, z: 0.81, w: 0.15, h: 0.225, byRoom: false, tone: 'connect' },
    { name: '栱垫板', y: 0, z: 0.405, w: 0.02, h: 0.81, byRoom: true, tone: 'board' },
    { name: '正心枋', y: 0, z: 0.5, w: 0.06, h: 0.225, byRoom: false, tone: 'connect' },
    { name: '牛脊枋', y: 0, z: 0.81, w: 0.15, h: 0.55, byRoom: false, tone: 'connect' },
  ],
]

export interface FangItem {
  /** 唯一标识：`fang.<子件名>.<檐面|山面>.<间号|通长>.<a|b>` */
  id: string
  name: string
  /** 中心（相对斗栱根节点，Blender x,y,z）；z 已补过 h/2，是**中心**标高 */
  x: number
  y: number
  z: number
  /** 沿自身轴的长度（已含出梢） */
  len: number
  /** 进深厚度 */
  w: number
  /** 高 */
  h: number
  /** 绕 Z 转角：檐面 0，山面 π/2 */
  rz: number
  tone: FangTone
}

const EMPTY: { items: FangItem[] } = { items: [] }

/**
 * 出梢长度（米）。逐条照 `__buildDGFangbyBuilding:165-205`，**按每根自己的
 * `yLoc` 现算**，不能全档取一个常数 —— 四坡顶那支 `+= |yLoc|·2` 就是随进深位置变的。
 */
function extendOf(b: BData, yLoc: number): number {
  const dk = b.DK
  let e = 0
  // 悬山：250103 起统一出梢到 2 椽径
  if (XUANSHAN.has(b.roof_style)) e += YANCHUAN_EX_DK * dk * 2
  // 硬山：为承托斗栱出梢
  if (YINGSHAN.has(b.roof_style) && b.use_dg) e += HENG_EXTEND_DK * dk
  // 四坡顶：转角按 Y 向出跳
  if (yLoc < 0 && FOUR_SLOPE.has(b.roof_style)) {
    e += Math.abs(yLoc) * 2
    if (yLoc + b.dg_extend < 0.001) {
      if (b.roof_style === BALCONY) {
        e += (BALCONY_EXTENT_DK * 2 - BALCONY_EAVE_Y_DK * 4) * dk
      } else {
        e += HENG_EXTEND_DK * dk
      }
    }
  }
  return e
}

export function getDgFangData(b: BData): { items: FangItem[] } {
  if (!b.use_dg) return EMPTY

  const netX = netXList(b)
  const netY = netYList(b)
  if (netX.length < 2 || netY.length < 2) return EMPTY

  const spec = FANG_TABLE[b.dg_style] ?? FANG_TABLE[2]
  const dk = b.DK
  const [sx, sy, sz] = b.dg_scale
  const baseZ = b.use_pingbanfang ? PINGBANFANG_H_DK * dk : 0
  const fourSlope = FOUR_SLOPE.has(b.roof_style)
  const xFirst = netX[0]
  const xLast = netX[netX.length - 1]
  const yFirst = netY[0]
  const xTotal = xLast - xFirst
  const yTotal = Math.abs(netY[netY.length - 1] - yFirst)

  const items: FangItem[] = []
  /** 落点重合就不重复摆（源码 Mirror modifier 在 y=0 / x=0 时等于叠一份） */
  const push = (f: Omit<FangItem, 'id'> & { id: string }) => {
    const dup = items.some(
      (it) => it.name === f.name && Math.abs(it.x - f.x) < 1e-9 && Math.abs(it.y - f.y) < 1e-9,
    )
    if (!dup) items.push(f)
  }

  for (const s of spec) {
    const yLoc = s.y * sy
    const w = s.w * sy
    const h = s.h * sz
    // 资产的 location.z 是底面，补半高才是渲染用的中心
    const zLoc = baseZ + s.z * sz + h / 2

    if (s.byRoom) {
      // ── 按间：檐面逐间 ────────────────────────────────────────────
      for (let n = 0; n < netX.length - 1; n++) {
        const len = Math.abs(netX[n + 1] - netX[n])
        const cx = (netX[n + 1] + netX[n]) / 2
        const cy = yFirst + yLoc
        push({ id: `fang.${s.name}.front.${n}.a`, name: s.name, x: cx, y: cy, z: zLoc, len, w, h, rz: 0, tone: s.tone })
        push({ id: `fang.${s.name}.front.${n}.b`, name: s.name, x: cx, y: -cy, z: zLoc, len, w, h, rz: 0, tone: s.tone })
      }
      // ── 按间：山面逐进深（四坡顶） ────────────────────────────────
      if (fourSlope) {
        const cx = xFirst + s.y * sx
        for (let n = 0; n < netY.length - 1; n++) {
          const len = Math.abs(netY[n + 1] - netY[n])
          const cy = (netY[n + 1] + netY[n]) / 2
          push({ id: `fang.${s.name}.side.${n}.a`, name: s.name, x: cx, y: cy, z: zLoc, len, w, h, rz: Math.PI / 2, tone: s.tone })
          push({ id: `fang.${s.name}.side.${n}.b`, name: s.name, x: -cx, y: cy, z: zLoc, len, w, h, rz: Math.PI / 2, tone: s.tone })
        }
      }
      continue
    }

    // ── 通长：檐面（中心 0，长度含出梢） ─────────────────────────────
    const ext = extendOf(b, yLoc)
    const cy = yFirst + yLoc
    push({
      id: `fang.${s.name}.front.a`,
      name: s.name,
      x: 0,
      y: cy,
      z: zLoc,
      len: xTotal + ext,
      w,
      h,
      rz: 0,
      tone: s.tone,
    })
    push({
      id: `fang.${s.name}.front.b`,
      name: s.name,
      x: 0,
      y: -cy,
      z: zLoc,
      len: xTotal + ext,
      w,
      h,
      rz: 0,
      tone: s.tone,
    })

    // ── 通长：山面（四坡顶，起点 xLast − yLoc，转 90°） ───────────────
    if (fourSlope) {
      const cx = xLast - yLoc
      push({
        id: `fang.${s.name}.side.a`,
        name: s.name,
        x: cx,
        y: 0,
        z: zLoc,
        len: yTotal + ext,
        w,
        h,
        rz: Math.PI / 2,
        tone: s.tone,
      })
      push({
        id: `fang.${s.name}.side.b`,
        name: s.name,
        x: -cx,
        y: 0,
        z: zLoc,
        len: yTotal + ext,
        w,
        h,
        rz: Math.PI / 2,
        tone: s.tone,
      })
    }
  }

  return { items }
}
