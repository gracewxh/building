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
   * 作用范围：`roof` 只裁屋面层（檩/椽/梁，源码 skip 台基柱网墙体的那几组布尔）；
   * `all` 整栋都裁（四出抱厦这种“面条屋”连台明和柱网也要裁，否则地板重叠、柱子在
   * 主建筑内部乱立）。
   */
  scope?: 'roof' | 'all'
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
   * ---- 十字 / 抱厦交叉 ------------------------------------------------
   *
   * 判据（对应 `__getSpliceType` 方案五 + 丁字抱厦那几支）：
   *  · 中心重合（抱厦与主建筑同原点，四出抱厦的 5 个子建筑 location 全是 0）；
   *  · 同标高（楼阁上下层差 3.97 m，靠这条排掉）；
   *  · 一栋「薄而长」：短边 ≤ 长边的 40%，且短边只有主建筑短边的 1/2.5 以下
   *    —— 两条抱厦互相之间也满足中心重合，靠这个比例把它们自己排除（4.16 vs 5.56 不够）。
   *
   * 命中后，把「面条屋」在主建筑柱网矩形内整段挖掉：剩下两段正好是抱厦，
   * 切口落在主建筑檐檩线上，被主檐的挑出压住。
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
      const mx = rm.net.x1 - rm.net.x0
      const mz = rm.net.z1 - rm.net.z0
      const sMin = Math.min(sx, sz)
      const sMax = Math.max(sx, sz)
      const mMin = Math.min(mx, mz)
      if (sMin > sMax * 0.4) continue // 不是面条屋
      if (sMin * 2.5 > mMin) continue // 主建筑不够大（两条抱厦互相命中时挡在这里）
      // 面条屋必须真的伸出主建筑之外，否则是上下叠层
      if (sMax < Math.max(mx, mz) - 0.5) continue

      const arr = cuts[roofIdx[a].i] ?? []
      if (arr.some((r) => r.mode === 'intersect')) continue
      arr.push({
        mode: 'intersect',
        scope: 'all',
        planes: rectPlanes(rm.net.x0, rm.net.x1, rm.net.z0, rm.net.z1),
      })
      cuts[roofIdx[a].i] = arr
    }
  }

  return cuts
}
