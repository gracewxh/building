/**
 * 屋面曲线层（纯 TS）
 * ---------------------------------------------------------------
 * 这里是"折"而不是"拟合"的关键：
 *   1) 举架算出一串檩位 (d, y)，屋面 = 这些控制点的分段线性插值；
 *   2) 檐出段继续按檐步坡度顺延到檐口；
 *   3) 转角处叠加"冲三翘四"的平面外冲与竖向起翘（只作用于檐口一带）；
 *   4) 推山通过放大山面的 d 使山面变陡，从而加长正脊；
 *   5) 收山用山花平面裁掉屋面，露出撒头。
 *
 * roofPoint() 严格按需求书的签名实现，用于生成翼角椽与檐口曲线。
 */

import type { BuildingParams, Modulus } from '../types'

export type Vec2 = [number, number]
export type Vec3 = [number, number, number]

export interface RoofProfile {
  /** 控制点：d 自檐口（-eaveOut）向脊递增，y 为瓦面上皮标高 */
  pts: { d: number; y: number }[]
  /** 是否有转角（庑殿/歇山/盝顶） */
  hip: boolean
  /** 山面形态 */
  gable: 'none' | 'wall' | 'xuan' | 'xieshan'
  juanpeng: boolean
  /** 平顶（盝顶）封顶标高，undefined = 尖顶 */
  yFlat?: number
  /** 正脊半长 */
  ridgeHalf: number
  /** 山花平面 |x|、山花底标高（歇山） */
  shanhuaX: number
  shanhuaY: number
  /** 檐口半宽/半深（含出檐） */
  eaveHalfX: number
  eaveHalfZ: number
  /** 屋面 x 向的实际边界：硬山齐山墙、悬山出梢、其余同檐口 */
  xLimit: number
  /** 推山引起的山面加陡倍率 */
  endSteepen: number
  /** 檐步举（无量纲）：檐出段的坡度，撒头也按这个坡度走 */
  eaveSlope: number
}

/** 分段线性求 y */
export function profileY(pts: { d: number; y: number }[], d: number): number {
  if (d <= pts[0].d) return pts[0].y
  const last = pts[pts.length - 1]
  if (d >= last.d) return last.y
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    if (d <= b.d) {
      const t = (d - a.d) / (b.d - a.d || 1)
      return a.y + (b.y - a.y) * t
    }
  }
  return last.y
}

/** 编译屋面剖面 */
export function compileRoof(p: BuildingParams, mod: Modulus): RoofProfile {
  const { dk, eaveOut, eaveHalfX, eaveHalfZ, eaveEdgeY, eavePurlinY, purlins } = mod
  const mud = 2.5 * dk // 灰背层
  const hip = p.roofType === 'wudian' || p.roofType === 'xieshan' || p.roofType === 'luding'
  const juanpeng = p.ridgeForm === 'juanpeng'

  const pts: { d: number; y: number }[] = []
  pts.push({ d: -eaveOut, y: eaveEdgeY }) // 檐口
  for (const pl of purlins) pts.push({ d: pl.run, y: pl.y + mud })
  // 檩位 run 从 0 起到 m*stepLen，正好对应 z 从 ±totalZ/2 到 0

  // 卷棚：顶部两根脊桁等高，中间起"囊"（不用尖脊）
  if (juanpeng && pts.length >= 3) {
    const top = pts[pts.length - 1]
    const prev = pts[pts.length - 2]
    const spanHalf = (12 * dk) / 2
    // 把最后一段压平为等高的平台，再叠加抛物线囊
    const yPlat = top.y
    pts.pop()
    const flatEnd = top.d + spanHalf
    pts.push({ d: prev.d, y: prev.y })
    pts.push({ d: top.d - spanHalf, y: yPlat })
    pts.push({ d: flatEnd, y: yPlat })
    // 囊：在 [top.d-spanHalf, top.d+spanHalf] 内加 4 斗口隆起
    for (const q of pts) {
      const du = Math.abs(q.d - top.d)
      if (du < spanHalf) {
        const k = 1 - (du / spanHalf) ** 2
        q.y = Math.max(q.y, yPlat + 4 * dk * k)
      }
    }
  }

  // 盝顶：上部截平（四角圈脊）
  let yFlat: number | undefined
  if (p.roofType === 'luding') {
    const top = pts[pts.length - 1]
    yFlat = top.y - Math.max(6 * dk, eavePurlinY * 0.12)
    pts.push({ d: top.d + 1e9, y: yFlat })
  }

  // 推山：山面步架逐架减短（清式每次收 1/10），这里用连续倍率近似
  const endSteepen = p.roofType === 'wudian' || p.roofType === 'luding' ? 1 + p.push * 2.6 : 1

  const ridgeHalf =
    p.roofType === 'wudian' || p.roofType === 'luding'
      ? Math.max(8 * dk, eaveHalfX - eaveHalfZ * (1 - p.push))
      : Math.max(8 * dk, mod.shanhuaX)

  const gable: RoofProfile['gable'] =
    p.roofType === 'xieshan'
      ? 'xieshan'
      : p.roofType === 'yingshan'
        ? 'wall'
        : p.roofType === 'xuanshan'
          ? 'xuan'
          : 'none'

  /**
   * 歇山山花底标高 = 山面"撒头"在收山处的标高。
   * 撒头是山面的檐步坡，自檐口按檐步举一路上升，所以：
   *   山花底 = 檐口标高 + 檐步举 × (檐口到山花的水平距离)
   * 这样撒头与山花自然接缝，博脊也就落在 檐檁 略上方（清式正是如此）。
   */
  const eaveSlope =
    mod.eaveOut > 1e-6 ? (eavePurlinY + 2.5 * dk - eaveEdgeY) / mod.eaveOut : 0.5
  const saTouRun = Math.max(0, eaveHalfX - mod.shanhuaX)
  const shanhuaY =
    p.roofType === 'xieshan' ? eaveEdgeY + eaveSlope * saTouRun : mod.shanhuaY

  return {
    pts,
    hip,
    gable,
    juanpeng,
    yFlat,
    ridgeHalf,
    shanhuaX: mod.shanhuaX,
    shanhuaY: shanhuaY,
    eaveHalfX,
    eaveHalfZ,
    xLimit:
      p.roofType === 'yingshan'
        ? mod.totalX / 2 + 0.12
        : p.roofType === 'xuanshan'
          ? mod.totalX / 2 + 8 * dk
          : eaveHalfX,
    endSteepen,
    eaveSlope,
  }
}

/** 角部权重：靠近四角处趋于 1，正身趋于 0（用于出冲/起翘衰减） */
export function cornerWeight(prof: RoofProfile, x: number, z: number): number {
  const ux = Math.min(1, Math.abs(x) / prof.eaveHalfX)
  const uz = Math.min(1, Math.abs(z) / prof.eaveHalfZ)
  const wx = Math.max(0, (ux - 0.55) / 0.45)
  const wz = Math.max(0, (uz - 0.55) / 0.45)
  return Math.pow(wx * wz, 1.5)
}

export interface SurfacePoint {
  x: number
  y: number
  z: number
  /** 该点是否属于屋面（歇山撒头以上被山花裁掉的部分为 false） */
  inside: boolean
  /** 该点相对檐口的入深 d（m），用于瓦垄与椽架对齐 */
  d: number
}

/**
 * 屋面高度场
 * @param flareDk 出冲（斗口倍数）
 * @param liftDk  起翘（斗口倍数）
 */
export function roofSurface(
  p: BuildingParams,
  mod: Modulus,
  prof: RoofProfile,
  x: number,
  z: number,
): SurfacePoint {
  // ---- 平面出冲：角部沿对角线外推 ----
  const w = prof.hip ? cornerWeight(prof, x, z) : 0
  const flare = w * p.flare * mod.dk
  const xs = x + Math.sign(x || 1) * flare * (prof.hip ? 1 : 0)
  const zs = z + Math.sign(z || 1) * flare * (prof.hip ? 1 : 0)

  // ---- 入深：取前后坡与山面坡的较小者 ----
  let d = prof.eaveHalfZ - Math.abs(zs)
  if (prof.hip) {
    const dEnd = (prof.eaveHalfX - Math.abs(xs)) * prof.endSteepen
    d = Math.min(d, dEnd)
  }
  d = Math.max(d, -mod.eaveOut)

  let y = profileY(prof.pts, d)
  let inside = true

  /**
   * 歇山：山花平面之外是"撒头"（山面檐步坡）。
   * 撒头按檐步举自檐口升起，与前后坡取低者，交界处正好落在 45° 的戗脊上；
   * 升到山花底即止（继续往内就是山花板后面的空间，不生成瓦面）。
   */
  if (prof.gable === 'xieshan' && Math.abs(xs) > prof.shanhuaX) {
    const ySaTou = mod.eaveEdgeY + prof.eaveSlope * (prof.eaveHalfX - Math.abs(xs))
    y = Math.min(y, ySaTou)
    if (ySaTou > prof.shanhuaY + 1e-6) inside = false
  }

  // 盝顶：平顶裁平
  if (prof.yFlat !== undefined && y > prof.yFlat) y = prof.yFlat

  // ---- 起翘：只在檐口一带 ----
  const fade = Math.max(0, 1 - Math.max(0, d) / (mod.stepLen * 1.1))
  y += w * p.lift * mod.dk * fade * 0.55

  return { x: xs, y, z: zs, inside, d }
}

/**
 * 翼角通用点函数（需求书 §5.2 原式）
 * @param o  参数包：曲线幂、出冲、起翘、内缘/外缘标高
 * @param pi 内缘点（檐檁线，平面 xz）
 * @param po 外缘点（檐口线，平面 xz）
 * @param u  沿檐口方向的归一代数参数（0 = 正身中点，±1 = 转角）
 * @param t  出檐进度（0 = 内缘，1 = 外缘）
 */
export interface WingOptions {
  pow: number
  /** 出冲（m，平面外推） */
  flare: number
  /** 起翘（m，竖向抬升） */
  lift: number
  /** 内缘标高（檐檁上皮） */
  yT: number
  /** 外缘标高（正身檐口上皮） */
  yE: number
}

export function roofPoint(o: WingOptions, pi: Vec2, po: Vec2, u: number, t: number): Vec3 {
  const tc = Math.min(1, Math.max(0, t))
  // 竖向：幂函数插值，越靠檐口越"翘"
  const g = 1 - Math.pow(1 - tc, o.pow)
  const corner = Math.pow(Math.abs(u), 2.0)
  // 平面：角部外冲，且随出檐进度急剧增大（3.2 次方）
  const flare = 1 + o.flare * corner * Math.pow(tc, 3.2)
  const y = o.yT - (o.yT - o.yE) * g + o.lift * corner * Math.pow(tc, 2.6)
  // lerp(内缘, 外缘) 后按 flare 缩放（以建筑中心为原点，等价于沿对角线外冲）
  const x = (pi[0] + (po[0] - pi[0]) * tc) * flare
  const z = (pi[1] + (po[1] - pi[1]) * tc) * flare
  return [x, y, z]
}

/** 清式默认翼角参数："冲三翘四"（角梁外端平出三倍椽径、上皮升高四倍椽径） */
export function wingOptions(p: BuildingParams, mod: Modulus): WingOptions {
  return {
    pow: 1.45,
    flare: (p.flare * mod.dk) / Math.max(mod.eaveHalfX, 1),
    lift: p.lift * mod.dk,
    yT: mod.eavePurlinY + 2.5 * mod.dk,
    yE: mod.eaveEdgeY,
  }
}

/**
 * 正身檐口曲线（含翼角起翘），返回一圈折线
 * 用于：大连檐、瓦口、瓦垄起点
 */
export function eaveOutline(p: BuildingParams, mod: Modulus, samplesPerSide = 24): Vec3[] {
  const o = wingOptions(p, mod)
  const ax = mod.eaveHalfX
  const az = mod.eaveHalfZ
  const hx = mod.totalX / 2
  const hz = mod.totalZ / 2
  const hip = p.roofType === 'wudian' || p.roofType === 'xieshan' || p.roofType === 'luding'
  const out: Vec3[] = []

  // 四条边按 前(+z) → 右(+x) → 后(-z) → 左(-x) 顺序走一圈
  const sides: { inner: (s: number) => Vec2; outer: (s: number) => Vec2 }[] = [
    { inner: (s) => [s * hx, hz], outer: (s) => [s * ax, az] }, // S
    { inner: (s) => [hx, -s * hz], outer: (s) => [ax, -s * az] }, // E
    { inner: (s) => [-s * hx, -hz], outer: (s) => [-s * ax, -az] }, // N
    { inner: (s) => [-hx, s * hz], outer: (s) => [-ax, s * az] }, // W
  ]
  for (let si = 0; si < 4; si++) {
    const side = sides[si]
    for (let i = 0; i < samplesPerSide; i++) {
      const s = -1 + (2 * i) / (samplesPerSide - 1)
      // u：该点离转角有多近（0 = 正身中点，±1 = 转角）
      const u = hip ? Math.abs(s) : 0
      out.push(roofPoint(o, side.inner(s), side.outer(s), u, 1))
    }
  }
  out.push(out[0])
  return out
}

/**
 * 垂脊/戗脊中心线：自檐角沿对角线向脊端走
 * @param sx,sz 角点符号（±1）
 * @param until 走到 x = ±until 为止（xieshan 用山花线，wudian 用脊端）
 */
export function hipLine(p: BuildingParams, mod: Modulus, prof: RoofProfile, sx: number, sz: number): Vec3[] {
  const out: Vec3[] = []
  const steps = 26
  // 庑殿：走到正脊端；歇山：戗脊止于山花底与撒头交点，不越到正脊
  const isXieshan = prof.gable === 'xieshan'
  const xEnd = isXieshan ? prof.shanhuaX : prof.ridgeHalf
  const zEnd = isXieshan
    ? Math.max(0, mod.eaveHalfZ - (mod.eaveHalfX - prof.shanhuaX))
    : 0
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const x = mod.eaveHalfX - (mod.eaveHalfX - xEnd) * t
    const z = mod.eaveHalfZ + (zEnd - mod.eaveHalfZ) * t
    const sp = roofSurface(p, mod, prof, x * sx, z * sz)
    out.push([sp.x, sp.y + 3.2 * mod.dk, sp.z])
  }
  return out
}

/** 正脊中心线（z=0 沿面阔） */
export function ridgeLine(mod: Modulus, prof: RoofProfile): Vec3[] {
  const y = profileY(prof.pts, prof.eaveHalfZ) + 3.0 * mod.dk
  const h = prof.ridgeHalf
  return [
    [-h, y, 0],
    [h, y, 0],
  ]
}
