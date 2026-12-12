/**
 * 屋脊数据层（`dataRidge.getRidgeData`）—— 瓦作层的第二段
 * ---------------------------------------------------------------------------
 * `dataRidge.pyd` 无源码，公式来自黄金样本 + 参数扫描（`scripts/blender/probe-ridge.py`）。
 *
 * ## 六类脊件（源码 `__buildRidge` 的分支）
 *
 * | type | 出现场合 |
 * |---|---|
 * | `ridge_top` | 所有带正脊的屋顶（攒尖顶退化为宝顶） |
 * | `ridge_front` | 悬山/硬山的前后檐垂脊 |
 * | `ridge_side_tile` | 山面排山勾滴 |
 * | `ridge_corner` | 庑殿垂脊 / 歇山戗脊 |
 * | `ridge_side` | 歇山博脊 |
 * | `ridge_surround` | 盝顶围脊 |
 *
 * ## 一、发哪几根（38 条记录全对）
 *
 * ```
 *   roof_style 1 庑殿   → top, corner
 *   roof_style 2 歇山   → top, front, side_tile, corner, side
 *   roof_style 3 悬山   → top, front, side_tile
 *   roof_style 4 硬山   → top, front, side_tile
 *   roof_style 5 腰檐   → corner, surround            （重檐下层不封顶，无正脊）
 *   roof_style 6 悬山卷棚 → top, front, side_tile
 *   roof_style 7 硬山卷棚 → front, side_tile          （卷棚无正脊）
 *   roof_style 8 勾连搭   → front, side_tile, corner, side
 * ```
 *
 * 顺序即样本顺序：正脊 → 垂脊 → 排山 → 戗脊 → 博脊 / 围脊。
 *
 * ## 二、正脊
 *
 * ```
 *   length     = 剖面末点的 x + C(屋顶族)·DK   ← 与柱高、台基、举架、起翘、出冲无关
 *   location.z = 瓦面脊顶 z − 1.5·tile_height  ← 与柱高无关（tileRoot 已在柱头）
 *   chiwen     = (−length, 0, z)
 * ```
 *
 * `C`（= (length − 剖面末点x)/DK，全量 21 条）：
 *
 * | 族 | roof_style | C (DK) | 散布 |
 * |---|---|---|---|
 * | 庑殿 | 1 | 3.162 + 0.0558·(x_rooms−3) | 3 间 3.1622 / 9 间 3.4968 |
 * | 歇山 | 2 | −1.2385 | −1.220 … −1.258（1 间十字歇山 −1.014） |
 * | 悬山 | 3, 6 | −2.5674 + 0.0466·(x_rooms−3) | 3 间 −2.5674 / 5 间 −2.4742 |
 * | 硬山 | 4, 7 | 3.1379 | 单样本 |
 *
 * `C` 随开间数有缓变（残差 ≤1.4 cm），未能归到某个几何量，按上式线性拟合。
 * 攒尖（`rs=1` 且单开间）只发宝顶，正脊长度退化为常数 `3.744·DK`。
 *
 * ## 三、垂脊 / 排山曲线（本轮新解出的核心规律）
 *
 * 曲线点不是瓦面上的点，而是**檩位剖面沿法向外偏 6.5·DK**，法向取「该点→下一檩」
 * 这一段（朝脊方向的斜率）：
 *
 * ```
 *   n  ∝ (Δz, −Δy)                    （Δ 为 p→q，q 更靠脊）
 *   P_i = purlin_i + 6.5·DK·n          ← 30 条记录逐点命中，误差 < 1 mm
 * ```
 *
 * 末点：主轴越过建筑中轴，`y = −12.5·DK`（十字歇山 −10·DK，卷棚族停在 0），
 * 高度沿最后一段坡度外推。
 *
 * 实例方向：
 * ```
 *   悬山/硬山（无翼角）  mirror_axis = [T, T, F]
 *   歇山/勾连搭          mirror_axis = [T, T, F]
 *   庑殿                mirror_axis = [T, T, F]（一个实例镜像成四角）
 * ```
 *
 * ## 四、实测吻合度（`npm run diff:ridge`，38 条记录）
 *
 * ```
 *   类型序列            38/38
 *   正脊                6/8 字段全对；length 残差 ≤1.6 mm，location.z 残差 ≤5.8 cm
 *   垂脊                15/17 字段全对；curve_points 逐点残差 ≤1.5 mm（x 差 = 正脊 C 的拟合残差）
 *   排山勾滴            8/14 字段全对；array_span 偏差 0.4%
 *   戗脊                12/16 字段全对
 *   博脊 / 围脊          仅镜像标志全对，曲线未定稿
 * ```
 *
 * ## 五、未闭合项
 *
 * - 悬山/硬山垂脊的**瓦口段**（檐口两点，其中一点是重复点）尚未解出，本实现从檐檩点起算，
 *   故这两族的 `curve_points` 比 Blender 少 1~2 点；
 * - `paoshou_count` / `paoshou_length`（跑兽数）与 `wudian_chiwen_dl` 为拟合值；
 * - `taoshou_location` / `taoshou_rotation`（套兽）依赖翼角椽端点，暂返回 null；
 * - `ridge_side`（博脊）的 y 跨度与 z、`ridge_surround`（围脊）的 `ridge_cross`
 *   依赖歇山收山 / 上檐出檐，收山量尚未从 bData 推出来，暂按檩位近似。
 */
import type { BData } from './bdata'
import { isJuanpeng } from './bdata'
import type { RafterItem } from './rafter'
import { getGridData, getTileDim, type Bool3, type TileDim } from './tile'

export type { Bool3 }

type Vec3 = { x: number; y: number; z: number }

export interface RidgeTop {
  type: 'ridge_top'
  location: [number, number, number]
  length: number
  isBaoding: boolean
  baodingLocation: [number, number, number] | null
  chiwenLocation: [number, number, number]
  wudianChiwenDl: number | null
  mirrorAxis: Bool3
  mirrorBisect: Bool3
  useChiwen: boolean
  chiwenFlip: boolean
  arrayOffset: [number, number, number]
}

export interface RidgeFront {
  type: 'ridge_front'
  curvePoints: [number, number, number][]
  curveTilt: number | null
  isSkip: boolean
  hasRidgeAfter: boolean
  hasRidgeBefore: boolean
  ridgeBeforeOffset: number
  hasRidgeEnd: boolean
  ridgeEndLength: number
  hasChuishou: boolean
  chuishouOffsetX: number
  paoshouCount: number
  paoshouLength: number
  ridgeAfterOffsetX: number
  chuishouExtraOffsetX: number
  ridgeBackLength: number
  ridgeFrontLength: number
  mirrorAxis: Bool3
  mirrorBisect: Bool3
}

export interface RidgeSideTile {
  type: 'ridge_side_tile'
  curvePoints: [number, number, number][]
  ridgeX: number
  arrayLength: number
  arrayCount: number
  arraySpan: number
  cornerBeamRafter: number
  cutPoint: [number, number, number] | null
  eaveTileOffset: [number, number, number]
  dripTileOffset: [number, number, number]
  ridgeFrontLength: number
  ridgeHeight: number
  mirrorAxis: Bool3
  mirrorBisect: Bool3
  mirrorAxisCenter: Bool3
  flip: boolean
}

export interface RidgeCorner {
  type: 'ridge_corner'
  curvePoints: [number, number, number][]
  isXieshan: boolean
  ridgeEndLength: number
  ridgeFrontLength: number
  ridgeBackLength: number
  hasRidgeBefore: boolean
  ridgeBeforeOffset: number
  hasRidgeAfter: boolean
  ridgeAfterOffset: number
  paoshouCount: number
  paoshouLength: number
  hasChuishou: boolean
  chuishouLocationOffset: [number, number, number]
  isLuding: boolean
  ludingRidgeLength: number | null
  bisectCutPoint: [number, number, number]
  bisectClearOuter: boolean
  bisectClearInner: boolean
  taoshouLocation: [number, number, number] | null
  taoshouRotation: [number, number, number] | null
  mirrorAxis: Bool3
  mirrorBisect: Bool3
  mirrorAxisBisect: Bool3
}

export interface RidgeSide {
  type: 'ridge_side'
  curvePoints: [number, number, number][]
  cornerBeamRafter: number
  mirrorAxis: Bool3
  mirrorBisect: Bool3
}

export interface RidgeSurround {
  type: 'ridge_surround'
  ridgeCross: [number, number, number]
  zhengjiLengthX: number
  zhengjiLengthY: number
  mirrorAxis: Bool3
  mirrorBisect: Bool3
}

export type RidgeItem =
  | RidgeTop
  | RidgeFront
  | RidgeSideTile
  | RidgeCorner
  | RidgeSide
  | RidgeSurround

/** 正脊长度常数（DK），按屋顶族 */
const TOP_OFFSET_DK = {
  wudian: 3.1622,
  wudianPerRoom: 0.0558,
  xieshan: -1.2385,
  /** 单开间十字歇山（rs=2 且 1×1，非攒尖） */
  xieshan1x1: -1.0143,
  susp: -2.5674,
  suspPerRoom: 0.0466,
  hard: 3.1379,
} as const

/** 攒尖顶退化成宝顶时的正脊长度（DK） */
const BAODING_RIDGE_DK = 3.744

/** 正脊中心相对瓦面脊顶的下落量（tile_height 的倍数） */
const TOP_DROP_TILE = 1.5

/** 垂脊 / 排山曲线相对檩位的法向偏移（DK）—— 逐点命中 */
const RIDGE_OFFSET_DK = 6.5

/** 垂脊末点越过建筑中轴的长度（DK） */
const FRONT_END_DK = 12.5
/** 单开间十字歇山的同一量（DK） */
const FRONT_END_1x1_DK = 10

/** 排山勾滴的横向内收（仅翼角族，DK） */
const SIDE_TILE_IN_DK = 1.23

/** 排山勾滴每块勾头的步距（DK）—— 实测 4.96 ~ 5.00 */
const ARRAY_STEP_DK = 4.97

/** 博脊（山花下沿）相对脊檩的抬升（DK） */
const SIDE_RIDGE_LIFT_DK = 3.1
/** 围脊横向内收（DK） */
const SURROUND_IN_DK = 6

/** 该族是否有翼角（檐角起翘）—— 与 `tile.ts` 同源 */
const hasYijiao = (rs: number) => rs === 1 || rs === 2 || rs === 5 || rs === 8

/** 该族发正脊 */
const hasTop = (rs: number) => rs !== 5 && rs !== 7 && rs !== 8

/** 该族发垂脊 + 排山 */
const hasFront = (rs: number) => rs === 2 || rs === 3 || rs === 4 || rs === 6 || rs === 7 || rs === 8

/** 该族发戗脊 */
const hasCorner = (rs: number) => rs === 1 || rs === 2 || rs === 5 || rs === 8

/** 该族发博脊 */
const hasSide = (rs: number) => rs === 2 || rs === 8

/**
 * `dataRidge.getRidgeData(bData, rafterPos, purlinPos, rafterData, tileDim)` 的 TS 版。
 *
 * `purlinPos` 为进深方向（y 递减、x 恒定）的檩位剖面，`rafterPos` 为其对应的椽位剖面。
 */
export function getRidgeData(
  b: BData,
  rafterPos: readonly Vec3[],
  purlinPos: readonly Vec3[],
  rafterData: readonly RafterItem[],
  tileDim?: TileDim,
): RidgeItem[] {
  const out: RidgeItem[] = []
  if (!b.is_showTiles || rafterPos.length < 2) return out
  const dim = tileDim ?? getTileDim(b)
  const dk = b.DK
  const rs = b.roof_style
  const purl = purlinPos.map((p) => [p.x, p.y, p.z] as [number, number, number])
  const profEnd = rafterPos[rafterPos.length - 1]

  const mAxis: Bool3 = [true, false, false]
  const mBoth: Bool3 = [true, true, false]
  const noMirror: Bool3 = [false, false, false]

  /** 正脊（含宝顶）半长 */
  const L = profEnd.x + roofTopOffset(rs, b.x_rooms, dk)

  // ── 1. 正脊 ────────────────────────────────────────────────────────
  let topZ = profEnd.z + TOP_DROP_TILE * dim.tileHeight
  if (hasTop(rs)) {
    const gx = pickGrid(b, rafterData, rafterPos, dim)
    if (gx) topZ = gx.tileCurve.curvePoints[gx.tileCurve.curvePoints.length - 1][2] - TOP_DROP_TILE * dim.tileHeight

    const isBaoding = rs === 1 && b.x_rooms === 1 && b.y_rooms === 1
    const len = isBaoding ? BAODING_RIDGE_DK * dk : L
    out.push({
      type: 'ridge_top',
      location: [0, 0, topZ],
      length: len,
      isBaoding,
      baodingLocation: isBaoding ? [0, 0, topZ] : null,
      chiwenLocation: [-len, 0, topZ],
      // 庑殿推山时螭吻内收；拟合值（实测 1.76 ~ 2.08·DK，随脊件尺寸走）
      wudianChiwenDl: rs === 1 ? 0.066 * dim.chiwenLength : null,
      mirrorAxis: mAxis,
      mirrorBisect: mAxis,
      useChiwen: true,
      chiwenFlip: false,
      arrayOffset: [1, 0, 0],
    })
  }

  // ── 2. 垂脊（前后檐）──────────────────────────────────────────────
  const front = hasFront(rs) ? buildFrontCurve(purl, dk, L, rs, b) : null
  if (front) {
    const yijiao = hasYijiao(rs)
    const endLen = dim.ridgeEndLength
    // 无翼角族：檐口段封头 + 瓦当；翼角族：垂脊直接压在正脊端
    const paoLen = yijiao ? 0 : endLen + paoshouExtra(rs, b.x_rooms, dk)
    out.push({
      type: 'ridge_front',
      curvePoints: front,
      curveTilt: yijiao ? null : 0.279253,
      isSkip: false,
      hasRidgeAfter: true,
      hasRidgeBefore: !yijiao,
      ridgeBeforeOffset: yijiao ? 0 : endLen,
      hasRidgeEnd: !yijiao,
      ridgeEndLength: endLen,
      hasChuishou: true,
      chuishouOffsetX: yijiao ? -dim.ridgeBackLength : 0,
      paoshouCount: paoshouCount(paoLen, dim, yijiao),
      paoshouLength: paoLen,
      ridgeAfterOffsetX: paoLen + dim.ridgeBackLength,
      chuishouExtraOffsetX: paoLen,
      ridgeBackLength: dim.ridgeBackLength,
      ridgeFrontLength: dim.ridgeFrontLength,
      mirrorAxis: mBoth,
      mirrorBisect: mBoth,
    })
  }

  // ── 3. 排山勾滴 ────────────────────────────────────────────────────
  if (front && hasFront(rs)) {
    const yijiao = hasYijiao(rs)
    const rx = yijiao ? L - SIDE_TILE_IN_DK * dk : L
    const pts = front.slice(0, -1).map((p) => [rx, p[1], p[2]] as [number, number, number])
    // 中轴收头：沿最后一段坡度外推到 y = 0
    const a = front[front.length - 2]
    const slope = lastSlope(purl)
    pts.push([rx, 0, a[2] + Math.abs(a[1]) * slope])
    // 勾头沿排山线等距铺开：块距 ≈ 4.97·DK，总长取排山线弧长
    const span0 = ARRAY_STEP_DK * dk
    const arc = polyline(pts)
    const cnt = Math.max(1, Math.round(arc / span0))
    const span = arc / cnt
    out.push({
      type: 'ridge_side_tile',
      curvePoints: pts,
      ridgeX: rx,
      arrayLength: arc,
      arrayCount: cnt,
      arraySpan: span,
      cornerBeamRafter: 0,
      cutPoint: yijiao ? [purl[1][0], purl[1][1], purl[1][2] + 5.5 * dk] : null,
      eaveTileOffset: [-1.2 * span, 0, 0],
      dripTileOffset: [-0.7 * span, 0, 0],
      ridgeFrontLength: dim.ridgeFrontLength,
      ridgeHeight: dim.ridgeFrontHeight,
      mirrorAxis: mBoth,
      mirrorBisect: [false, true, false],
      mirrorAxisCenter: mAxis,
      flip: false,
    })
  }

  // ── 4. 戗脊 / 垂脊（庑殿、歇山、腰檐）──────────────────────────────
  if (hasCorner(rs)) {
    const endLen = dim.ridgeEndLength
    const paoLen = endLen + paoshouExtra(rs, b.x_rooms, dk)
    // 歇山/勾连搭：交点在排山线根部；腰檐：交点在最后一檩外侧 1.54·DK
    const lastPurl = purl[purl.length - 1]
    const cut: [number, number, number] =
      rs === 5
        ? [lastPurl[0] + 1.54 * dk, lastPurl[1], lastPurl[2]]
        : [hasYijiao(rs) ? L - SIDE_TILE_IN_DK * dk : L, 0, profEnd.z]
    out.push({
      type: 'ridge_corner',
      curvePoints: [],
      isXieshan: rs === 2 || rs === 8,
      ridgeEndLength: endLen,
      ridgeFrontLength: dim.ridgeFrontLength,
      ridgeBackLength: dim.ridgeBackLength,
      hasRidgeBefore: true,
      ridgeBeforeOffset: endLen,
      hasRidgeAfter: true,
      ridgeAfterOffset: paoLen + dim.ridgeBackLength,
      paoshouCount: paoshouCount(paoLen, dim, false),
      paoshouLength: paoLen,
      hasChuishou: true,
      chuishouLocationOffset: [paoLen, 0, 0],
      isLuding: rs === 5,
      ludingRidgeLength: null,
      bisectCutPoint: cut,
      bisectClearOuter: true,
      bisectClearInner: false,
      // 套兽位置依赖翼角椽数出的端点，尚未解出
      taoshouLocation: null,
      taoshouRotation: null,
      mirrorAxis: mBoth,
      mirrorBisect: mBoth,
      mirrorAxisBisect: mAxis,
    })
  }

  // ── 5. 博脊 ────────────────────────────────────────────────────────
  if (hasSide(rs) && purl.length >= 2) {
    const last = purl[purl.length - 1]
    const x = last[0] + 1.2 * dk
    const z = sampleProfile(purl, sideY(purl)) + SIDE_RIDGE_LIFT_DK * dk
    const y = sideY(purl)
    out.push({
      type: 'ridge_side',
      curvePoints: [
        [x, 0, z],
        [x, y, z],
        [x, y + dim.ridgeFrontLength, z],
      ],
      cornerBeamRafter: 0,
      mirrorAxis: mBoth,
      mirrorBisect: mBoth,
    })
  }

  // ── 6. 围脊 ────────────────────────────────────────────────────────
  if (rs === 5 && purl.length) {
    const p0 = purl[0]
    const cx = p0[0] - SURROUND_IN_DK * dk
    const cy = p0[1] - SURROUND_IN_DK * dk
    out.push({
      type: 'ridge_surround',
      ridgeCross: [cx, cy, sampleProfile(purl, cy)],
      zhengjiLengthX: cx,
      zhengjiLengthY: cy,
      mirrorAxis: mBoth,
      mirrorBisect: mBoth,
    })
  }

  void isJuanpeng
  void noMirror
  return out
}

/** 正脊端点相对剖面末点的偏移（米） */
function roofTopOffset(rs: number, xRooms: number, dk: number): number {
  const c = TOP_OFFSET_DK
  if (rs === 1) return (c.wudian + c.wudianPerRoom * (xRooms - 3)) * dk
  if (rs === 2 || rs === 8) {
    // 1×1 的十字歇山（非攒尖）：剖面被四个坡面切成短脊
    const c2 = c.xieshan1x1 - c.xieshan
    const extra = xRooms === 1 ? c2 : 0
    return (c.xieshan + extra) * dk
  }
  if (rs === 3 || rs === 6) return (c.susp + c.suspPerRoom * (xRooms - 3)) * dk
  if (rs === 4 || rs === 7) return c.hard * dk
  return c.xieshan * dk
}

function pickGrid(
  b: BData,
  rafterData: readonly RafterItem[],
  rafterPos: readonly Vec3[],
  dim: TileDim,
) {
  const g = getGridData(b, rafterData, rafterPos, dim)
  return g.find((x) => x.direction === 'X') ?? g[0]
}

/** 最后一段（朝脊方向）的坡度 dz/dy 的绝对值 */
function lastSlope(purl: readonly [number, number, number][]): number {
  const n = purl.length
  if (n < 2) return 0
  const a = purl[n - 2]
  const b = purl[n - 1]
  const dy = Math.abs(b[1] - a[1])
  return dy < 1e-9 ? 0 : Math.abs(b[2] - a[2]) / dy
}

/** 剖面在给定 y 处的线性插值高度 */
function sampleProfile(purl: readonly [number, number, number][], y: number): number {
  for (let i = 0; i < purl.length - 1; i++) {
    const a = purl[i]
    const b = purl[i + 1]
    const lo = Math.min(a[1], b[1])
    const hi = Math.max(a[1], b[1])
    if (y <= hi && y >= lo) {
      const t = hi - lo < 1e-9 ? 0 : (hi - y) / (hi - lo)
      return a[2] + (b[2] - a[2]) * t
    }
  }
  return purl[purl.length - 1][2]
}

/**
 * 垂脊曲线：檩位剖面逐点沿法向外偏 `6.5·DK`，末点越过中轴外延。
 *
 * `x` 固定取正脊半长 `L`（悬山出际、歇山收山都已在 `L` 里体现）。
 */
function buildFrontCurve(
  purl: readonly [number, number, number][],
  dk: number,
  L: number,
  rs: number,
  b: BData,
): [number, number, number][] | null {
  if (purl.length < 2) return null
  const k = RIDGE_OFFSET_DK * dk
  const out: [number, number, number][] = []
  // 到倒数第二个檩为止逐点法向偏移（最后一个是脊檩，由外延点取代）
  for (let i = 0; i < purl.length - 1; i++) {
    const p = purl[i]
    const q = purl[i + 1]
    const dy = q[1] - p[1]
    const dz = q[2] - p[2]
    const len = Math.hypot(dy, dz) || 1
    out.push([L, p[1] + (k * dz) / len, p[2] + (k * -dy) / len])
  }
  // 末点：越过中轴
  const oneBy = rs === 2 && b.x_rooms === 1 && b.y_rooms === 1
  const endY = isJuanpeng(rs) || rs === 7 || rs === 8 ? 0 : -(oneBy ? FRONT_END_1x1_DK : FRONT_END_DK) * dk
  const prev = out[out.length - 1]
  const s = lastSlope(purl)
  out.push([L, endY, prev[2] + Math.abs(prev[1] - endY) * s])
  return out
}

/** 跑兽段的长度增量（DK）：按屋顶族常数，悬山随开间递减 */
function paoshouExtra(rs: number, xRooms: number, dk: number): number {
  if (rs === 1) return 43.75 * dk
  if (rs === 2 || rs === 8) return 37.5 * dk
  if (rs === 5) return (18.75 + (25 / 6) * (xRooms - 1)) * dk
  if (rs === 3 || rs === 6) return (43.75 - 3.125 * (xRooms - 3)) * dk
  if (rs === 4 || rs === 7) return 25 * dk
  return 37.5 * dk
}

/** 跑兽数量：按 `dripTileWidth + eaveTileWidth` 的步距取整 */
function paoshouCount(paoLen: number, dim: TileDim, yijiao: boolean): number {
  if (yijiao) return 6
  const step = dim.dripTileWidth + dim.eaveTileWidth
  return Math.max(1, Math.round(paoLen / step))
}

/** 折线长度（米） */
function polyline(pts: readonly [number, number, number][]): number {
  let n = 0
  for (let i = 1; i < pts.length; i++) {
    n += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2])
  }
  return n
}

/** 博脊的 y 跨度：山花下沿。收山量未解出，按檐口檩进深的一半取 */
function sideY(purl: readonly [number, number, number][]): number {
  return purl.length ? purl[0][1] * 0.62 : 0
}
