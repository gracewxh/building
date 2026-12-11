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

export interface SpliceCut {
  /** 世界 z 坐标（进深方向）的裁剪面 */
  z: number
  /** 'low' = 保留 z ≤ 面（前侧）；'high' = 保留 z ≥ 面（后侧） */
  keep: 'low' | 'high'
}

/** 檐出 = 檐椽平出 14DK + 飞椽平出 7DK（const.py:242-243） */
const EAVE_DK = 14 + 7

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
 * 计算组合里每个实例的勾连搭裁剪面（没有则 null）。
 *
 * 只处理「前后平行、面阔有重叠」的一对：前栋的后坡 × 后栋的前坡。
 * 抱厦 / 十字 / 转角等拼接（__union_T_Cross 等）暂不处理，保持 null。
 */
export function computeSpliceCuts(insts: BuildingInstance[]): (SpliceCut[] | null)[] {
  const cuts: (SpliceCut[] | null)[] = insts.map(() => null)
  const pushCut = (i: number, c: SpliceCut) => {
    const arr = cuts[i] ?? []
    const prev = arr.find((x) => x.keep === c.keep)
    if (!prev) arr.push(c)
    else if (c.keep === 'low') prev.z = Math.min(prev.z, c.z)
    else prev.z = Math.max(prev.z, c.z)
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

      pushCut(front.i, { z: zc, keep: 'low' })
      pushCut(back.i, { z: zc, keep: 'high' })
    }
  }
  return cuts
}
