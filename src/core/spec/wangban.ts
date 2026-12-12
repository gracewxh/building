/**
 * 望板数据（`dataWangban.getWangbanData`）—— 椽望层，瓦面的基层
 * ---------------------------------------------------------------------------
 * 输入：bData + 椽位剖面（`rafterPos`，= 檩位去掉挑檐桁，檐口在前）+ 椽件数组
 * 输出：与 pyd 同构的构件描述数组（location 是**盒体几何中心**，rotation 是欧拉角）
 *
 * 数据来源：`docs/data/golden-wangban/samples/*.json`（补 hook 后采的 15 个模板、
 * 162 条记录）。`dataWangban.pyd` 无源码，因此每条公式都是「黑盒探测 + 全量对账」
 * 得到的，不是清式推导值 —— 依据写在对应常数旁。
 *
 * ## 坐标与语义（与 pyd 逐位对齐）
 *
 *  · 剖面是**半边**：每点 `(x, y, z)`，`x` = 该层檩的**半长**（通面阔 = 2x，
 *    另一半由 `mirrorAxis[0]` 镜像），`y` = 从檐口向脊递减，`z` = 标高。
 *  · `addCube` 语义：几何中心在 `location`，局部 ±dim/2，欧拉 XYZ。
 *  · `setOrigin(obj, origin_offset)` 只移原点、不动几何；随后 `dimensions.x += extendHyp`
 *    会**以新原点为中心**沿局部 X 拉长 —— 渲染层按「先放盒、再绕 origin 缩放」复原。
 *
 * ## 盒体四类的闭合公式
 *
 * 前后檐 `fb`：逐架一个盒体，取相邻两檩连线
 * ```
 *   location = mid + (0,0,2.75·DK) + n·(1.0·DK)    n = 平面内上法向
 *   rotation = [0, atan2(−u_z, −u_y), −π/2]          局部 X 指向「檐→脊」
 *   dimensions = [|AB| + ΔL, cross, 0.5·DK]
 *   originOffset = [dimensions.x/2, 0, 0]
 *   extendHyp = (dg_extend + 14·DK)/cosθ − 1.8·DK    仅檐口那一架
 * ```
 * 2.75·DK = 檩半径 2 + 椽半径 0.75（椽轴心落在檩上皮）；1.0·DK = 椽半径 0.75 + 半厚 0.25。
 * 两点剖面时上式逐位命中（`scripts/blender/probe-wangban-grid.py` 扫 12 组 (Δy,Δz)）。
 *
 * ΔL（端头修正，由 83 条 `fb` 记录回归）：
 *  · 普通架 `0.75·DK·(tanθ_i − tanθ_{i+1})` —— 与上层坡度的斜切差（0.75 = 椽半径）；
 *  · 脊架（剖面末点 y≈0）`+DK·tanθ` —— 望板越过脊檩压住另一半；
 *  · 卷棚（末点 y>0）与单架：0。
 *
 * `cross` = `i === 0 ? x₁ : max(x_i, x_{i+1})`（檐口架只到第 1 架檩，翼角另算；
 * 其余架取包络：推山取外端、收山取山花线）。33 条记录零例外。
 *
 * 两山 `lr`：同一生成器换成「沿 X 下坡」
 * ```
 *   rotation = [0, atan2(−u_z, −u_x), −π]
 *   location = mid + (0,0,2.75·DK) + n·(1.0·DK)      n 在 (x,z) 平面
 *   cross    = i===0 ? y₁ : max(y_i, y_{i+1})
 * ```
 * **只在 x 变小的架出现**（山面坡存在）：33 条记录「x 递减架数」与 `lr` 件数 33/33 相等。
 *
 * 山花补齐 `tympanum`：剖面里**只要出现 x 变大**（收山后山花线又退回外侧）就发一件；
 * 几何同第 0 架 `fb`，只把 cross 放宽到山花线 `x_last`，`mirrorAxis` 为 `[false,true,false]`。33/33。
 *
 * 压飞尾 `flywang`：由**飞椽**派生，一条 `rafter_fly` 一件
 * ```
 *   L = 飞椽长 − 1.8·DK
 *   location = 飞椽中心 + u·(L/2) + n·(0.25·DK)
 * ```
 * 35 条记录：`ΔL/DK = 1.800 ± 0.000`、`along/L = 1.000 ± 0.000`、`法向/DK = 0.250 ± 0.000`。
 *
 * ## 尚未实现（下一批）
 *  · `bisect`（山面 45° 切角，fb 33 件 / lr 46 件 / tympanum 13 件）——
 *    数据层的出现判据还没定死，几何层需要按半空间裁盒体，放到「翼角」那批一起做
 *  · `corner_rafter` / `corner_flyrafter`（翼角 bmesh，49 件）
 *  · `wangban_juanpeng`（卷棚曲线 + bevel）
 *  · `bofeng` / `xiangyanban` / `shanwall`（山面收头，23 件）
 */

import type { BData } from './bdata'
import { resolveDougong } from './dougong'
import type { RafterItem, Triple } from './rafter'

export type WangbanType =
  | 'wangban_fb'
  | 'wangban_lr'
  | 'wangban_tympanum'
  | 'wangban_flywang'

export interface WangbanItem {
  type: WangbanType
  location: Triple
  rotation: Triple
  dimensions: Triple
  /** 檐口端沿局部 X 的额外拉长（`dimensions.x += extendHyp`，以 originOffset 为中心） */
  extendHyp: number
  /** `setOrigin` 的原点偏移（局部坐标，通常 = [dimensions.x/2, 0, 0]） */
  originOffset: Triple
  mirrorAxis: [boolean, boolean, boolean]
  mirrorBisect: [boolean, boolean, boolean]
  mirrorMerge: boolean
}

/** 望板厚 = 0.5·DK（162/162 记录 `dimensions.z` 逐位相等） */
const THICK_DK = 0.5
/** 椽轴心高出檩中心 = 檩半径 2 + 椽半径 0.75 */
const SEAT_DK = 2.75
/** 椽轴心 → 望板中面 = 椽半径 0.75 + 半厚 0.25 */
const OFFSET_DK = 1
/** 檐口端收进 = 里口木厚 1.8·DK（= `lkm` 的 dimensions.z） */
const EAVE_TRIM_DK = 1.8
/** 端头斜切系数 = 椽半径 0.75·DK */
const MITER_DK = 0.75
/** 压飞望板：比飞椽短 1.8·DK，中面比飞椽轴心高 0.25·DK */
const FLY_CUT_DK = 1.8
const FLY_OFF_DK = 0.25
const EPS = 1e-9

interface Bay {
  /** 沿坡向单位向量（平面内两分量：(水平, z)） */
  u: [number, number]
  /** 上法向（同平面两分量） */
  n: [number, number]
  /** 坡长 */
  len: number
  /** 举高 / 步长 = |Δz/Δ水平| */
  tan: number
}

/** 相邻两点的坡向几何（平面 = yz 或 xz） */
function bayOf(a0: number, a1: number, z0: number, z1: number): Bay {
  const da = a1 - a0
  const dz = z1 - z0
  const len = Math.hypot(da, dz)
  if (len < EPS) return { u: [1, 0], n: [0, 1], len: 0, tan: 0 }
  const u: [number, number] = [da / len, dz / len]
  // 上法向：把 u 顺时针转 90°（檐口侧 u 指向脊、dz>0，此式恒朝上）
  const n: [number, number] = [u[1], -u[0]]
  const tan = Math.abs(da) < EPS ? 0 : Math.abs(dz / da)
  return { u, n, len, tan }
}

/** 欧拉 XYZ（Blender 顺序 R = Rz·Ry·Rx）作用于局部 +X */
function localX(rotation: Triple): Triple {
  const [, ry, rz] = rotation
  // Ry(ry)·x̂ = (cos ry, 0, −sin ry)，再乘 Rz(rz)
  const x = Math.cos(ry)
  const z = -Math.sin(ry)
  return [x * Math.cos(rz), x * Math.sin(rz), z]
}

/**
 * `dataWangban.getWangbanData` 的复刻
 *
 * @param b         参数快照
 * @param rafterPos 椽位剖面（`getPurlinPos` 去掉挑檐桁，**檐口在前**）
 * @param rafter    椽件数组（`getRafterData` 的输出，压飞尾望板要用飞椽）
 */
export function getWangbanData(
  b: BData,
  rafterPos: readonly { x: number; y: number; z: number }[],
  rafter: readonly RafterItem[],
): WangbanItem[] {
  const items: WangbanItem[] = []
  const pts = rafterPos
  const nb = pts.length - 1
  if (!b.use_wangban || nb < 1) return items

  const dk = b.DK
  const dg = resolveDougong(b)
  /** 檐椽平出 = 挑檐桁外移 + 檐椽出挑（与 `rafter.ts` 的 yEave 同一来源） */
  const eaveOut = dg.extend + 14 * dk
  const mirrorXY: [boolean, boolean, boolean] = [true, true, false]
  const noBisect: [boolean, boolean, boolean] = [false, false, false]
  /** 脊架：剖面末点落在脊线（y≈0）；卷棚末点 y>0 不算 */
  const hasRidge = Math.abs(pts[pts.length - 1].y) < 1e-6

  // -------------------------------------------------------------- 前后檐 fb
  const first: WangbanItem[] = []
  for (let i = 0; i < nb; i++) {
    const A = pts[i]
    const B = pts[i + 1]
    const g = bayOf(A.y, B.y, A.z, B.z)
    const isRidge = i === nb - 1 && hasRidge
    /** 端头修正：脊架加长 DK·tanθ；其余架按与上层坡度的斜切差收短 */
    let dL = 0
    if (isRidge) dL = dk * g.tan
    else if (i + 1 < nb) {
      const next = bayOf(B.y, pts[i + 2].y, B.z, pts[i + 2].z)
      dL = MITER_DK * dk * (g.tan - next.tan)
    }

    const cross = i === 0 ? pts[1].x : Math.max(A.x, B.x)
    const length = g.len + dL
    const my = (A.y + B.y) / 2 + g.u[0] * (dL / 2) + g.n[0] * OFFSET_DK * dk
    const mz = (A.z + B.z) / 2 + g.u[1] * (dL / 2) + SEAT_DK * dk + g.n[1] * OFFSET_DK * dk

    const item: WangbanItem = {
      type: 'wangban_fb',
      location: [cross / 2, my, mz],
      rotation: [0, Math.atan2(-g.u[1], -g.u[0]), -Math.PI / 2],
      dimensions: [length, cross, THICK_DK * dk],
      // 檐口架：沿坡再拉长到檐口（水平出挑 / cosθ），扣掉里口木厚
      extendHyp: i === 0 ? eaveOut * Math.hypot(1, g.tan) - EAVE_TRIM_DK * dk : 0,
      originOffset: [length / 2, 0, 0],
      mirrorAxis: mirrorXY,
      mirrorBisect: noBisect,
      mirrorMerge: true,
    }
    items.push(item)
    if (i === 0) first.push(item)
  }

  // --------------------------------------------- 山花补齐 tympanum（收山之后）
  //
  // 判据：剖面里出现 x 变大 → 山花线又退回外侧。33/33 记录命中。
  let gableShrunk = false
  for (let i = 0; i < nb; i++) if (pts[i + 1].x > pts[i].x + 1e-6) gableShrunk = true
  if (gableShrunk && first.length) {
    const base = first[0]
    const gableX = pts[pts.length - 1].x
    items.push({
      ...base,
      type: 'wangban_tympanum',
      location: [gableX / 2, base.location[1], base.location[2]],
      dimensions: [base.dimensions[0], gableX, base.dimensions[2]],
      extendHyp: 0,
      // pyd 对山花补齐只镜 Y，不镜 X —— 照抄（docs/62 已知偏差）
      mirrorAxis: [false, true, false],
      mirrorMerge: false,
    })
  }

  // ------------------------------------------------------- 压飞尾 flywang
  //
  // 一条飞椽一件：从飞椽中点出发，沿飞椽方向铺到「长 − 1.8DK」，
  // 中面比飞椽轴心高 0.25DK。35 条记录三项比值方差全为 0。
  /** 压飞尾望板的铺开宽度：檐口第 1 架檩的半长（= 檐口架 fb 的 cross） */
  const flyCrossFB = pts[1].x
  const flyCrossLR = pts[1].y
  for (const r of rafter) {
    if (r.type !== 'rafter_fly') continue
    const u = localX(r.rotation)
    const isFB = Math.abs(u[1]) >= Math.abs(u[0])
    // 上法向：在 (下坡平面, z) 内把 u 逆时针转 90°
    const n: Triple =
      Math.abs(u[1]) >= Math.abs(u[0])
        ? [0, -u[2], u[1]] // FB：沿 y 下坡
        : [-u[2], 0, u[0]] // LR：沿 x 下坡
    const L = r.dimensions[0] - FLY_CUT_DK * dk
    const cross = isFB ? flyCrossFB : flyCrossLR
    // 横向中心恒为 cross/2；飞椽记录里的 x 只是「椽阵首根」的位置，不能当板心
    const px = isFB ? cross / 2 : r.location[0] + u[0] * (L / 2) + n[0] * FLY_OFF_DK * dk
    const py = isFB ? r.location[1] + u[1] * (L / 2) + n[1] * FLY_OFF_DK * dk : cross / 2
    const pz = r.location[2] + u[2] * (L / 2) + n[2] * FLY_OFF_DK * dk
    items.push({
      type: 'wangban_flywang',
      location: [px, py, pz],
      rotation: [...r.rotation] as Triple,
      dimensions: [L, cross, THICK_DK * dk],
      extendHyp: 0,
      originOffset: [0, 0, 0],
      mirrorAxis: mirrorXY,
      mirrorBisect: noBisect,
      mirrorMerge: false,
    })
  }

  // -------------------------------------------------------------- 两山 lr
  //
  // 只在 x 变小的架出现（山面坡存在）。33 条记录判据零例外。
  for (let i = 0; i < nb; i++) {
    const A = pts[i]
    const B = pts[i + 1]
    if (!(B.x < A.x - 1e-6)) continue
    const g = bayOf(A.x, B.x, A.z, B.z)
    // 两山的「末架」恒按脊架处理：只有一架的腰檐（y 末点不在 0）实测也 +DK·tanθ，
    // 七间重檐歇山#0 下檐 lr 1.02387 = |AB| 0.98387 + 0.04（= DK·tan0.5）
    const isRidge = i === nb - 1
    let dL = 0
    if (isRidge) dL = dk * g.tan
    else if (i + 1 < nb) {
      // 端头修正取**同一架前后檐的坡度差**（y/z 方向），不是 x/z：
      // 七间歇山周围廊 lr 架0 = 1.956016 与同架 fb 逐位相等（ΔL 仅 −0.146DK）；
      // 若用 x/z 坡度差会因收山得到 −1.5DK，实测否定（三间庑殿 lr 架1 残差 3 mm 见 docs/62）
      const here = bayOf(A.y, B.y, A.z, B.z)
      const next = bayOf(B.y, pts[i + 2].y, B.z, pts[i + 2].z)
      dL = MITER_DK * dk * (here.tan - next.tan)
    }

    const cross = i === 0 ? pts[1].y : Math.max(A.y, B.y)
    const length = g.len + dL
    const mx = (A.x + B.x) / 2 + g.u[0] * (dL / 2) + g.n[0] * OFFSET_DK * dk
    const mz = (A.z + B.z) / 2 + g.u[1] * (dL / 2) + SEAT_DK * dk + g.n[1] * OFFSET_DK * dk

    items.push({
      type: 'wangban_lr',
      location: [mx, cross / 2, mz],
      rotation: [0, Math.atan2(-g.u[1], -g.u[0]), -Math.PI],
      dimensions: [length, cross, THICK_DK * dk],
      extendHyp: i === 0 ? eaveOut * Math.hypot(1, g.tan) - EAVE_TRIM_DK * dk : 0,
      originOffset: [length / 2, 0, 0],
      mirrorAxis: mirrorXY,
      mirrorBisect: noBisect,
      mirrorMerge: true,
    })
  }

  return items
}
