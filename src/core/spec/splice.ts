/**
 * 建筑拼接（勾连搭）裁剪面 —— 复刻 `postproc/buildingSplice.py::__unionGoulianda`
 * ---------------------------------------------------------------------------
 * 源码做法：用「主建筑正身坡线」与「副建筑瓦面」求交得到碰撞点，再用一个布尔立方体
 * 对两栋建筑的屋顶求 INTERSECT —— 主建筑裁掉越过碰撞点的部分，副建筑裁掉插进主建筑
 * 的部分（`skip_colls` 跳过台基/柱网/墙体，所以只裁屋面/梁架/椽）。
 *
 * 这是**纯 mesh 后处理**，数据层（檩位、椽件）完全不变 —— 这也是为什么
 * `diff:rafter` / `diff:purlin` 在勾连搭组合上仍然 100% 命中。渲染层不做这一步，
 * 两段屋面就会在中间互相插入 1~2 m：垂花门中「一殿」后坡与「一卷」前坡交叉，
 * 多出一段瓦垄和一堆穿出来的檩头（用户「一殿一卷垂花门不对」）。
 *
 * 这里把布尔求交换成**一个平面**：两坡的坡线在 y-z 剖面里都是一条折线，
 * 求交得到 z 坐标，前栋保留 z ≤ 交点、后栋保留 z ≥ 交点。视觉上与源码的
 * 布尔切口等价（切口都在两坡交线处），只是不裁 x 方向（勾连搭要求面阔相等）。
 */
import type { BuildingInstance } from './combo'
import { getPurlinPos } from './purlin'
import { getFloorGrid } from './floor'

/**
 * 世界坐标平面：three 的裁剪 shader 丢掉 `n·p + d > 0` 的一侧，
 * 即**保留 `n·p + d ≤ 0`**（法线指向被丢掉的那边）。
 */
export interface ClipPlane {
  n: [number, number, number]
  d: number
}

/**
 * 一组裁剪面 + 组合方式。
 *
 * · `union`     —— 逐面裁掉、取并集：勾连搭「两坡各裁一半」。
 * · `intersect` —— 只裁掉**同时落在所有面负侧**的部分：对应源码的 bool 立方体/棱柱挖洞，
 *                  也就是「矩形范围内整段挖掉」，这是平面裁剪唯一能做到“挖洞”的写法。
 */
export interface ClipRegion {
  mode: 'union' | 'intersect'
  planes: ClipPlane[]
  /**
   * 作用范围：
   *  · `roof` —— 只裁屋面层（檩/椽/梁，对应源码 `skip_colls` 跳过台基柱网墙体）；
   *  · `base` —— 除屋面以外的全部（台明/踏跺/柱网/斗栱），面条屋中段要连这些一起挖，
   *    否则地板重叠、柱子在主建筑屋里乱立；
   *  · `all`  —— 整栋。
   */
  scope?: 'roof' | 'base' | 'all'
}

/** 旧名兼容：勾连搭单刀就是 `union` 组 */
export type SpliceCut = ClipRegion

/**
 * 交集裁剪用的平面（负侧 = 矩形内部，`.intersect` 只挖掉这个交叠区）。
 *
 * 约定：three 的裁剪 shader 是 `if (dot(pos, n) > w) discard`，**丢 n 指向的一侧**，
 * 也就是保留 `n·p + d ≤ 0`。所以每个面写「丢外侧的那半边」，四个面的交集正好是矩形内部。
 */
function rectPlanes(x0: number, x1: number, z0: number, z1: number): ClipPlane[] {
  return [
    { n: [1, 0, 0], d: -x0 }, // 丢 x > x0
    { n: [-1, 0, 0], d: x1 }, // 丢 x < x1
    { n: [0, 0, 1], d: -z0 }, // 丢 z > z0
    { n: [0, 0, -1], d: z1 }, // 丢 z < z1
  ]
}

/**
 * 单刀（勾连搭）。
 *
 * 注意语义与名字相反（历史原因，A/B 实测过：docs/render-ab-*）：
 *  · `keep: 'low'`  → 实际保留 **z ≥ 刀口**（靠近后栋的那半）；
 *  · `keep: 'high'` → 实际保留 **z ≤ 刀口**。
 * three 的裁剪 shader 是「丢掉 n·p + d > 0 的一侧」，两栋各留自己檐口那一半，
 * 裁完的断面在刀口处对齐。
 */
function cutPlane(z: number, keep: 'low' | 'high'): ClipPlane {
  return keep === 'low' ? { n: [0, 0, -1], d: z } : { n: [0, 0, 1], d: -z }
}

/** 檐出 = 檐椽平出 14DK + 飞椽平出 7DK（const.py:242-243） */
const EAVE_DK = 14 + 7

interface Rect {
  x0: number
  x1: number
  z0: number
  z1: number
}

/** 实例在**世界**里的平面矩形：柱网外皮（net）与屋面挑出后的（eave） */
function roofRects(it: BuildingInstance): { net: Rect; eave: Rect } {
  const g = getFloorGrid(it.b)
  const eave = EAVE_DK * it.b.DK
  // 源码只按 0 / 90° 摆抱厦，这里也只处理这两种朝向（转 90° 时面阔进深互换）
  const swap = Math.abs(Math.sin(it.rotation[2])) > 0.5
  const hx = swap ? g.halfY : g.halfX
  const hz = swap ? g.halfX : g.halfY
  const cx = it.location[0]
  const cz = it.location[1]
  return {
    net: { x0: cx - hx, x1: cx + hx, z0: cz - hz, z1: cz + hz },
    eave: { x0: cx - hx - eave, x1: cx + hx + eave, z0: cz - hz - eave, z1: cz + hz + eave },
  }
}

interface Pt {
  /** 世界 z（进深） */
  z: number
  /** 世界高度 */
  h: number
}

/**
 * 屋面坡线（半边剖面，脊 → 檐），单位 m、世界坐标。
 *
 * `getPurlinPos` 的 pts 是「+y 半边」：`pts[0]` 在檐口（y=+halfY），
 * 最后一点在脊（y=0），z 相对柱顶。这里镜像出另一半，并把檐端沿坡向
 * 延长一个出檐（檩只到檐檩，屋面还要再挑出 21DK）。
 */
function roofLines(inst: BuildingInstance): { plus: Pt[]; minus: Pt[] } {
  const b = inst.b
  const pts = getPurlinPos(b)
  /** Blender 里 location = (x, y=进深, z=标高)，three 的 up() 把进深换到 z 轴 */
  const base = inst.location[2] + b.platform_height + b.pillar_height
  const locZ = inst.location[1]
  const eave = EAVE_DK * b.DK

  const toPt = (y: number, z: number): Pt => ({ z: locZ + y, h: base + z })
  const raw = pts.map((p) => toPt(p.y, p.z))
  // 脊在最后一个点（y=0），檐在第一个点；折线必须**单调**（脊 → 檐 → 出檐外端点），
  // 否则求交的分段会跨越整条坡（写成「檐→脊→外」时最后一段会横穿回去）。
  const ridge = raw[raw.length - 1]
  const eavePt = raw[0]
  const dy = eavePt.z - ridge.z
  const dh = eavePt.h - ridge.h
  const len = Math.hypot(dy, dh) || 1
  const ext: Pt = { z: eavePt.z + (dy / len) * eave, h: eavePt.h + (dh / len) * eave }

  const plus = [...raw].reverse()
  plus.push(ext)
  const minus = raw.map((p) => ({ z: 2 * locZ - p.z, h: p.h })).reverse()
  minus.push({ z: 2 * locZ - ext.z, h: ext.h })
  return { plus, minus }
}

/** 两折线求交，返回交点 z（取第一个落在两段内的解） */
function intersect(a: Pt[], b: Pt[]): number | null {
  for (let i = 0; i < a.length - 1; i++) {
    const p1 = a[i]
    const p2 = a[i + 1]
    for (let j = 0; j < b.length - 1; j++) {
      const q1 = b[j]
      const q2 = b[j + 1]
      const d1z = p2.z - p1.z
      const d1h = p2.h - p1.h
      const d2z = q2.z - q1.z
      const d2h = q2.h - q1.h
      const den = d1z * d2h - d1h * d2z
      if (Math.abs(den) < 1e-9) continue
      const t = ((q1.z - p1.z) * d2h - (q1.h - p1.h) * d2z) / den
      const u = ((q1.z - p1.z) * d1h - (q1.h - p1.h) * d1z) / den
      if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) continue
      return p1.z + t * d1z
    }
  }
  return null
}

/** 折线在给定 z 处的高度（线性插值） */
function heightAt(line: Pt[], z: number): number | null {
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]
    const b = line[i + 1]
    const lo = Math.min(a.z, b.z)
    const hi = Math.max(a.z, b.z)
    if (z < lo - 1e-9 || z > hi + 1e-9) continue
    if (Math.abs(b.z - a.z) < 1e-9) return (a.h + b.h) / 2
    const t = (z - a.z) / (b.z - a.z)
    return a.h + t * (b.h - a.h)
  }
  return null
}

/**
 * 计算组合里每个实例的裁剪区域（没有则 null）。
 *
 * 两类：
 *  1. **勾连搭**（`__unionGoulianda`）：前后平行、面阔有重叠的一对，前栋裁后坡、
 *     后栋裁前坡 —— 一刀平面，`mode: 'union'`。
 *  2. **十字 / 抱厦交叉**（`__union_X_Cross` / `__union_T_Cross`）：同一中心、薄而长的
 *     「屋面条」从主建筑中间穿过（四出抱厦的两条抱厦就是 39 m 长的面条屋），
 *     源码用 bool 棱柱把它挖成四个短抱厦。这里换成「主建筑柱网矩形内整段挖掉」
 *     （`mode: 'intersect'`）：切口落在主建筑檐檩线上，外面正好是抱厦该有的长度，
 *     切口被主檐压住看不见。
 */
export function computeSpliceCuts(insts: BuildingInstance[]): (ClipRegion[] | null)[] {
  const cuts: (ClipRegion[] | null)[] = insts.map(() => null)
  const pushPlane = (i: number, p: ClipPlane) => {
    const arr = cuts[i] ?? []
    let reg = arr.find((r) => r.mode === 'union')
    if (!reg) {
      reg = { mode: 'union', planes: [] }
      arr.push(reg)
    }
    reg.planes.push(p)
    cuts[i] = arr
  }

  /** 只有真正出屋面的实例参与（台明/平坐/纯柱网不算） */
  const roofIdx = insts
    .map((it, i) => ({ it, i }))
    .filter(({ it }) => {
      if (it.b.combo_type === 'combo_terrace') return false
      if (it.b.roof_style === 9) return false
      return !!(it.b.is_showBeam || it.b.is_showRafter || it.b.is_showTiles)
    })

  for (let a = 0; a < roofIdx.length; a++) {
    for (let b = a + 1; b < roofIdx.length; b++) {
      const A = roofIdx[a]
      const B = roofIdx[b]
      // 上下叠层（楼阁 / 重檐）不是勾连搭：标高差不能太大
      if (Math.abs(A.it.location[2] - B.it.location[2]) > 0.5) continue
      // 必须同向平行（十字歇山 / 抱厦是转 90° 的）
      const ra = A.it.rotation[2]
      const rb = B.it.rotation[2]
      if (Math.abs(Math.sin(ra - rb)) > 0.05) continue
      if (Math.abs(A.it.location[0] - B.it.location[0]) > 0.6) continue
      const front = A.it.location[1] <= B.it.location[1] ? A : B
      const back = front === A ? B : A
      const gap = back.it.location[1] - front.it.location[1]
      if (gap < 0.2) continue
      /**
       * 只认「进深方向上真的挨着」的一对。上下叠层的楼阁（塔各层 location 差 12 m）
       * 也会被当成前后排，这里用两栋进深之和的一半 + 出檐做上限过滤。
       */
      const depth = (it: BuildingInstance) => 2 * getFloorGrid(it.b).halfY + 2 * EAVE_DK * it.b.DK
      if (gap > (depth(front.it) + depth(back.it)) / 2) continue

      // 面阔要重叠（勾连搭要求平行且面阔相等）
      const ax0 = Math.min(...front.it.netX) + front.it.location[0]
      const ax1 = Math.max(...front.it.netX) + front.it.location[0]
      const bx0 = Math.min(...back.it.netX) + back.it.location[0]
      const bx1 = Math.max(...back.it.netX) + back.it.location[0]
      if (Math.min(ax1, bx1) - Math.max(ax0, bx0) < 0.3) continue

      const la = roofLines(front.it)
      const lb = roofLines(back.it)
      // 前栋的后坡（+z 侧）与后栋的前坡（-z 侧）
      const zc = intersect(la.plus, lb.minus)
      if (zc == null) continue
      // 交点要真的落在两栋之间（排除坡线在自身脊/檐处自交）
      if (zc <= front.it.location[1] + 0.4 || zc >= back.it.location[1] - 0.4) continue

      /**
       * 切口两侧的屋面高度必须接近：平面裁剪是「各裁一半」，若两栋檐高/坡度差太多，
       * 裁完两边的断面不在同一高度 —— 中间会漏一条缝（三卷勾连搭就踩这个）。
       * 源码用布尔求交，交线天然对齐；这里用高度差兜底，差太多就不裁。
       */
      const hA = heightAt(la.plus, zc)
      const hB = heightAt(lb.minus, zc)
      if (hA == null || hB == null || Math.abs(hA - hB) > 0.12) continue

      pushPlane(front.i, cutPlane(zc, 'low'))
      pushPlane(back.i, cutPlane(zc, 'high'))
    }
  }

  /**
   * ---- 十字 / 丁字抱厦（`__union_X_Cross` / `__union_T_Cross`） -------------
   *
   * 源码做的是**双向布尔**：
   *  · 抱厦瓦面 INTERSECT 裁剪体 → 抱厦插进主建筑里面的那段被切掉；
   *  · 主建筑瓦面 DIFFERENCE 裁剪体 → 主檐被抱厦捅穿的地方挖出缺口。
   * 裁剪体本身是「两片屋面交线在平面上的投影，向外 45° 张开，再沿 -Z 挤出」，
   * 也就是**竖向棱柱**。上一次只按柱网矩形挖掉了抱厦中段（正好埋在主体屋面上方，
   * 画面上零像素变化 —— A/B 实测 0/981000），主檐缺口没做，所以看着没裁。
   *
   * 这里换成**三维楔形**（凸区域，落在里面就丢）：
   *  · 抱厦侧：{抱厦带} ∩ {在主建筑柱网以内} ∩ {高于主建筑屋面} —— 切出来的边
   *    正好是两片屋面的交线（斜的），和源码布尔完全一致；
   *  · 主建筑侧：{抱厦带} ∩ {低于抱厦屋面} —— 把被抱厦罩住的那块主檐挖掉，
   *    抱厦的脊/山花才能从缺口里冒出来。
   */
  const planOf = (it: BuildingInstance) => {
    const g = getFloorGrid(it.b)
    const th = it.rotation[2]
    return {
      cx: it.location[0],
      cz: it.location[1],
      /** 面阔方向（世界 xz 单位向量）：局部 x → (cosθ, −sinθ) */
      u: [Math.cos(th), -Math.sin(th)] as [number, number],
      /** 进深方向：局部 z → (sinθ, cosθ) */
      v: [Math.sin(th), Math.cos(th)] as [number, number],
      halfU: g.halfX,
      halfV: g.halfY,
      eave: EAVE_DK * it.b.DK,
      base: it.location[2] + it.b.platform_height + it.b.pillar_height,
    }
  }

  /** 举架剖面（世界高度）：从檐（t 大）到顶（t 小），t 为距本栋中心的距离 */
  const slopeOf = (it: BuildingInstance, axis: 'u' | 'v') => {
    const p = planOf(it)
    const pts = getPurlinPos(it.b)
    const scale = axis === 'u' ? p.halfU / (p.halfV || 1) : 1
    return pts.map((q) => ({ t: q.y * scale, h: p.base + q.z }))
  }

  /** 竖直半空间：沿 d 的坐标 t = d·(p − c)。sign=+1 丢 t > t0，-1 丢 t < t0 */
  const planeT = (d: [number, number], sign: 1 | -1, t0: number): ClipPlane => ({
    n: [d[0] * sign, 0, d[1] * sign],
    d: -t0 * sign,
  })
  /** 斜面：丢「高于 y = a + b·t」的一侧（t 沿 d） */
  const above = (d: [number, number], b: number, a: number): ClipPlane => ({
    n: [-b * d[0], 1, -b * d[1]],
    d: -a,
  })
  /** 斜面：丢「低于 y = a + b·t」的一侧 */
  const below = (d: [number, number], b: number, a: number): ClipPlane => ({
    n: [b * d[0], -1, b * d[1]],
    d: a,
  })

  /**
   * 一段剖面 → 楔形（抱厦与主檐互相插进去的那一块）。
   *
   * 两片屋面相交，唯一自洽的做法是「保留上包络」：每个点只留高的那片，
   * 低的那片丢掉（它被盖住了 / 本来就不该存在）。
   *  · 抱厦：丢「**低于**主檐屋面」的那半 —— `drop: 'below'`；
   *  · 主檐：丢「**低于**抱厦屋面」的那半 —— 同样是 `'below'`。
   * 两侧必须都丢低侧，缺口和补面才会严丝合缝。一旦一侧丢了高侧，
   * 那个位置两边一起消失 —— 直接是个看得到天的洞（工字顶就栽在这）。
   */
  const wedge = (
    d: [number, number],
    w: number,
    t0: number,
    t1: number,
    b: number,
    a: number,
    scope: 'roof' | 'base',
    drop: 'above' | 'below',
  ): ClipRegion => {
    const px = -d[1]
    const pz = d[0]
    // 剖面是「檐→顶」给的（t 由大到小），这里统一成 tLo < tHi，
    // 否则 {t ≥ t0} ∩ {t ≤ t1} 直接是空集（工字顶穿廊就栽在这）。
    const tLo = Math.min(t0, t1)
    const tHi = Math.max(t0, t1)
    return {
      mode: 'intersect',
      scope,
      planes: [
        planeT(d, 1, tLo), // t > tLo
        planeT(d, -1, tHi), // t < tHi
        { n: [px, 0, pz], d: w }, // q·p > −w
        { n: [-px, 0, -pz], d: w }, // q·p < w
        drop === 'above' ? above(d, b, a) : below(d, b, a),
      ],
    }
  }

  for (let ia = 0; ia < roofIdx.length; ia++) {
    for (let ib = 0; ib < roofIdx.length; ib++) {
      if (ia === ib) continue
      const P = roofIdx[ia].it // 抱厦 / 穿廊
      const M = roofIdx[ib].it // 主体
      if (Math.abs(P.location[2] - M.location[2]) > 0.5) continue
      const pp = planOf(P)
      const pm = planOf(M)
      // 主体必须是「团块」，不能本身是面条屋（两条面条互相命中时挡在这里）
      const mU = 2 * pm.halfU
      const mV = 2 * pm.halfV
      if (Math.min(mU, mV) < Math.max(mU, mV) * 0.32) continue
      // 抱厦必须比主体窄得多（横穿方向的半宽）
      if (2 * pp.halfV > 0.7 * Math.min(mU, mV)) continue
      // 中心横穿方向偏移不能太大（四出抱厦 / 工字顶 都是居中）
      const perpOf = (d: [number, number]): [number, number] => [-d[1], d[0]]

      const profP = slopeOf(P, 'v')
      const hRidge = Math.max(...profP.map((q) => q.h))
      const hEaveP = Math.min(...profP.map((q) => q.h))
      const w = pp.halfV + pp.eave
      /** 抱厦横坡（脊→檐的割线斜率） */
      const sP = pp.halfV > 0.5 ? (hRidge - hEaveP) / pp.halfV : 0

      for (const sign of [1, -1] as const) {
        const d: [number, number] = [pp.u[0] * sign, pp.u[1] * sign]
        const perp = perpOf(d)
        /**
         * 两套坐标要分清：`prof` 的 t 是**相对主体中心**量的，平面却钉在世界坐标上，
         * 必须把主体中心在 d / perp 上的投影加回去。四出抱厦主体在原点，漏加也看不出；
         * 工字顶前殿在 z=−13.38、后殿在 z=+11.26，漏加就整体偏 13 m、区域全落在屋外（空裁）。
         */
        const tc = (t: number) => t + d[0] * pm.cx + d[1] * pm.cz
        /** 主体中心在 d 上的投影（`above` 的截距也要跟着它平移） */
        const tc0 = d[0] * pm.cx + d[1] * pm.cz
        /** 横穿带的零点取抱厦自身中心，不能假定主客体都压在原点 */
        const pc = perp[0] * pp.cx + perp[1] * pp.cz
        const tEnd = (pp.cx - pm.cx) * d[0] + (pp.cz - pm.cz) * d[1] + pp.halfU
        const alongM = Math.abs(d[0] * pm.u[0] + d[1] * pm.u[1]) > 0.5
        const tHalfM = alongM ? pm.halfU : pm.halfV
        // 抱厦末端要真的插进主体柱网（贴边也算）
        if (tEnd < tHalfM + 0.25) continue
        // 横穿方向要对得上
        const off = Math.abs((pp.cx - pm.cx) * perp[0] + (pp.cz - pm.cz) * perp[1])
        if (off > 1.2) continue

        const prof = slopeOf(M, alongM ? 'u' : 'v')
        const hTop = Math.max(...prof.map((q) => q.h))
        const tTop = prof[prof.length - 1].t

        /** 抱厦侧：主檐柱网以内 + 高于主檐屋面 → 丢（切口 = 两片屋面交线） */
        const porchRegs: ClipRegion[] = []
        // 剖面分段太多时抽稀到 3 段，避免着色器里塞几十个 if
        const step = Math.max(1, Math.ceil((prof.length - 1) / 3))
        for (let i = 0; i < prof.length - 1; i += step) {
          const p0 = prof[i]
          const p1 = prof[Math.min(i + step, prof.length - 1)]
          if (p0.t - p1.t < 0.05) continue
          if (p1.h > hRidge + 0.3) continue // 高于抱厦脊的部分不会相交
          const b = (p1.h - p0.h) / (p1.t - p0.t)
          // y = a + b·t 里的 t 是相对主体中心的，换成世界 t 要把截距挪 −b·tc0
          const a = p0.h - b * p0.t - b * tc0
          // 抱厦丢「低于主檐屋面」的那半：埋在主体里的部分
          porchRegs.push(wedge(d, w, tc(p0.t), tc(p1.t), b, a, 'roof', 'below'))
        }
        // 主体侧：被抱厦屋面**盖住**的那块主檐（抱厦脊高过主檐时才出现）。
        // 内侧边界取**抱厦真正伸到的地方**（t ≥ tInner），不能放到主建筑内部去。
        const tInner = (pp.cx - pm.cx) * d[0] + (pp.cz - pm.cz) * d[1] - pp.halfU - pp.eave
        const mainRegs: ClipRegion[] = []
        for (const s2 of [1, -1] as const) {
          const q: [number, number] = [perp[0] * s2, perp[1] * s2]
          mainRegs.push({
            mode: 'intersect',
            scope: 'roof',
            planes: [
              { n: [q[0], 0, q[1]], d: -pc }, // 带内：q·p ≥ pc
              { n: [-q[0], 0, -q[1]], d: pc + w }, // 带内：q·p ≤ pc + w
              planeT(d, 1, tc(tInner)), // t ≥ 抱厦内端
              below(q, -sP, hRidge + sP * pc), // 主檐低于抱厦屋面 → 被抱厦盖住 → 丢
            ],
          })
        }

        if (porchRegs.length) {
          cuts[roofIdx[ia].i] = [...(cuts[roofIdx[ia].i] ?? []), ...porchRegs]
        }
        cuts[roofIdx[ib].i] = [...(cuts[roofIdx[ib].i] ?? []), ...mainRegs]
      }
    }
  }

  /**
   * 面条屋的中段还要整段挖掉：抱厦跨过主体中心，剩下的两截才是抱厦。
   * 只对「非屋面」生效（`scope: 'base'`）—— 屋面靠上面的楔形切，
   * 用矩形挖会把交线以内本该露出的那圈屋面一起挖掉（漏缝）。
   */
  for (let a = 0; a < roofIdx.length; a++) {
    for (let b = 0; b < roofIdx.length; b++) {
      if (a === b) continue
      const strip = roofIdx[a].it
      const main = roofIdx[b].it
      if (Math.abs(strip.location[2] - main.location[2]) > 0.5) continue
      if (Math.hypot(strip.location[0] - main.location[0], strip.location[1] - main.location[1]) > 0.6)
        continue
      const rs = roofRects(strip)
      const rm = roofRects(main)
      const sx = rs.net.x1 - rs.net.x0
      const sz = rs.net.z1 - rs.net.z0
      const sMin = Math.min(sx, sz)
      const sMax = Math.max(sx, sz)
      if (sMin > sMax * 0.4) continue // 不是面条屋
      if (sMin * 2.5 > Math.min(rm.net.x1 - rm.net.x0, rm.net.z1 - rm.net.z0)) continue
      if (sMax < Math.max(rm.net.x1 - rm.net.x0, rm.net.z1 - rm.net.z0) - 0.5) continue

      const planes = rectPlanes(rm.net.x0, rm.net.x1, rm.net.z0, rm.net.z1)
      const arr = cuts[roofIdx[a].i] ?? []
      if (arr.some((r) => r.scope === 'base')) continue
      // 两段都要挖：台明/柱网（否则地板重叠、柱子在主屋里乱立）+ 屋面中段
      // （否则面条屋的脊从主体屋顶中间穿出来 —— 用户「没看出裁剪」就是这个）
      arr.push({ mode: 'intersect', scope: 'base', planes })
      arr.push({ mode: 'intersect', scope: 'roof', planes })
      cuts[roofIdx[a].i] = arr
    }
  }

  return cuts
}
