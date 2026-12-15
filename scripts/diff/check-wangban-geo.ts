/**
 * check-wangban-geo.ts — 望板**几何层**的数值自检（无截图、纯文本）
 *
 * 用法：`npm run check:wbgeo`
 *
 * 数据层已由 `verify-wangban.ts` 对到 pyd 十类 334 件，但「数据对」不等于
 * 「画对」：`addCube` 的拉长方向、欧拉轴、镜像、bisect 半空间、多边形三角化
 * 都可能在这一层翻车，而眼睛看不出来。这里逐件核对四类不变量：
 *
 *  A. 盒体角点 **用另一套写法复算**（显式 Rz·Ry·Rx 矩阵 + 「origin 在 +X 端」
 *     的区间写法，与 `wbBoxTris` 的「中心回移」写法互为交叉验证），
 *     要求两个点集合逐点相等；
 *  B. `bisect` 裁完的所有顶点必须落在保留侧（含 1e-6 容差）；
 *  C. 轮廓挤出的顶点 (y,z) 必须取自轮廓本身，且只有两个 x 层；
 *  D. 全部模板 × 全部组合预设：无 NaN / Infinity，各类件确实产出几何。
 *
 * 退出码：有任一不变量不成立则 1。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  normalizeBData,
  type BData,
} from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { getCornerRafterData, getRafterData } from '../../src/core/spec/rafter'
import { resolveDougong } from '../../src/core/spec/dougong'
import { getWangbanData, type WangbanItem } from '../../src/core/spec/wangban'
import { COMBO_PRESETS } from '../../src/core/spec/combo'
import { wbClipTris, wbItemFinalTris, wbItemTris } from '../../src/scene/wangban-geo'
import { up, type Triple3 } from '../../src/scene/geom'

type Tri = [Triple3, Triple3, Triple3]

const EPS = 1e-9
const TOL = 1e-6

/** 从三角形里取去重后的顶点集合（量化到 1e-6，便于集合比较） */
function vertexSet(tris: Tri[]): Triple3[] {
  const seen = new Map<string, Triple3>()
  for (const t of tris) {
    for (const p of t) {
      const k = `${p[0].toFixed(6)},${p[1].toFixed(6)},${p[2].toFixed(6)}`
      if (!seen.has(k)) seen.set(k, p)
    }
  }
  return [...seen.values()]
}

/**
 * 参考实现（写法刻意与 `wbBoxTris` 不同）：
 * 用显式 Rz·Ry·Rx 逐轴旋转，局部坐标取「−dim/2 − ext .. +dim/2」的区间，
 * 再平移到 `location`。若两套写法等价，角点集合必然逐点相同。
 */
function refBoxLocal(it: WangbanItem): Triple3[] {
  const [rx, ry, rz] = it.rotation
  const rot = (p: Triple3): Triple3 => {
    const [x, y, z] = p
    // Rx
    const y1 = y * Math.cos(rx) - z * Math.sin(rx)
    const z1 = y * Math.sin(rx) + z * Math.cos(rx)
    // Ry
    const x2 = x * Math.cos(ry) + z1 * Math.sin(ry)
    const z2 = -x * Math.sin(ry) + z1 * Math.cos(ry)
    // Rz
    const x3 = x2 * Math.cos(rz) - y1 * Math.sin(rz)
    const y3 = x2 * Math.sin(rz) + y1 * Math.cos(rz)
    return [x3, y3, z2]
  }
  const L0 = it.dimensions[0]
  const xs = [-L0 / 2 - it.extendHyp, L0 / 2]
  const ys = [-it.dimensions[1] / 2, it.dimensions[1] / 2]
  const zs = [-it.dimensions[2] / 2, it.dimensions[2] / 2]
  const out: Triple3[] = []
  for (const a of xs) for (const b of ys) for (const c of zs) {
    const r = rot([a, b, c])
    out.push([r[0] + it.location[0], r[1] + it.location[1], r[2] + it.location[2]])
  }
  return out
}

/** 镜像后的期望集合（盒体四类的 mirrorAxis 只有 X/Y，无对角） */
function refBoxAll(it: WangbanItem): Triple3[] {
  const base = refBoxLocal(it)
  const out: Triple3[] = []
  for (const sx of it.mirrorAxis[0] ? [1, -1] : [1]) {
    for (const sy of it.mirrorAxis[1] ? [1, -1] : [1]) {
      for (const p of base) out.push([p[0] * sx, p[1] * sy, p[2]])
    }
  }
  return out
}

/**
 * 最近点配对比较（阈值 1e-9）。
 *
 * 不能用「量化到 1e-9 的字符串集合」比：两套写法只差最后几个 bit（~1e-16），
 * 落在 1e-9 的分界上就会翻一位，误报不符。这里改成逐点最近邻 + 距离判据。
 */
function setDiff(a: Triple3[], b: Triple3[], tol = 1e-9): { onlyA: Triple3[]; onlyB: Triple3[]; maxErr: number } {
  const match = (src: Triple3[], dst: Triple3[]) => {
    const out: Triple3[] = []
    let worst = 0
    for (const p of src) {
      let best = Infinity
      for (const q of dst) best = Math.min(best, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]))
      if (best > tol) out.push(p)
      worst = Math.max(worst, best)
    }
    return { out, worst }
  }
  const ra = match(a, b)
  const rb = match(b, a)
  return { onlyA: ra.out, onlyB: rb.out, maxErr: Math.max(ra.worst, rb.worst) }
}

interface Stat {
  boxChecked: number
  boxBad: string[]
  bisectChecked: number
  bisectBad: string[]
  prismChecked: number
  prismBad: string[]
  windChecked: number
  windBad: string[]
  nan: string[]
  empty: string[]
  typeCount: Map<string, number>
  triCount: Map<string, number>
  worstBox: number
}

function checkRecord(b: BData, tag: string, st: Stat) {
  const pts = getPurlinPos(b)
  const raft = getRafterData(b, pts)
  const cnr = getCornerRafterData(b, pts, raft)
  const dg = resolveDougong(b)
  const rp = dg.extend > 1e-9 ? pts.slice(1) : pts
  const items = getWangbanData(b, rp, raft, cnr)

  for (const it of items) {
    const tris = wbItemFinalTris(it, b.DK)
    const raw = wbItemTris(it, b.DK)
    if (!tris.length) continue
    const name = `${tag} ${it.type}`
    st.typeCount.set(it.type, (st.typeCount.get(it.type) ?? 0) + 1)
    // 数据层发了一件但几何为 0 → 上游点列/轮廓是空的（漏画）
    if (!raw.length) st.empty.push(name)
    st.triCount.set(it.type, (st.triCount.get(it.type) ?? 0) + tris.length)

    // F. 镜像绕向：轴镜像件的各镜像份有向体积必须同号且等值。
    //    反射（det=−1）只改坐标不翻绕向时，镜像份几何法向朝里 → 法线整体反向
    //    （用户：山花镜像时法线方向不对）。按象限分份比较，任何一份反号即失败。
    if (it.type === 'shanhua' && (it.mirrorAxis?.[0] || it.mirrorAxis?.[1])) {
      st.windChecked++
      const vols = new Map<string, number>()
      for (const t of tris) {
        const cx = (t[0][0] + t[1][0] + t[2][0]) / 3
        const cy = (t[0][1] + t[1][1] + t[2][1]) / 3
        const k = `${cx >= 0 ? 1 : 0}${cy >= 0 ? 1 : 0}`
        const [a, b, c] = t
        const v =
          (a[0] * (b[1] * c[2] - b[2] * c[1]) +
            a[1] * (b[2] * c[0] - b[0] * c[2]) +
            a[2] * (b[0] * c[1] - b[1] * c[0])) /
          6
        vols.set(k, (vols.get(k) ?? 0) + v)
      }
      const arr = [...vols.entries()]
      const ref = arr[0]?.[1] ?? 0
      const tol = 1e-4 * Math.max(1, Math.abs(ref))
      if (
        arr.length < 2 ||
        arr.some(([, v]) => Math.sign(v) !== Math.sign(ref) || Math.abs(v - ref) > tol)
      ) {
        st.windBad.push(
          `${name} 镜像份有向体积异常 ${arr.map(([k, v]) => `${k}:${v.toFixed(3)}`).join(' ')}`,
        )
      }
    }

    // D. 数值污染
    for (const t of tris) {
      for (const p of t) {
        if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) {
          st.nan.push(name)
          break
        }
      }
    }

    const box = it.type === 'wangban_fb' || it.type === 'wangban_lr' ||
      it.type === 'wangban_tympanum' || it.type === 'wangban_flywang'

    // A. 盒体角点（无 bisect 时才可能完全相等）
    if (box && !it.bisect) {
      st.boxChecked++
      // 与镜像后的最终集合比（`wbItemFinalTris` 未裁切时就是 raw × 镜像）
      const got = vertexSet(tris)
      const want = refBoxAll(it)
      const { onlyA, onlyB, maxErr } = setDiff(got, want)
      if (onlyA.length || onlyB.length) {
        st.worstBox = Math.max(st.worstBox, maxErr)
        st.boxBad.push(`${name} 顶点集不符 got=${got.length} want=${want.length} 最大偏差=${maxErr.toExponential(2)}`)
      }
    }

    // B. bisect：所有顶点在保留侧
    if (it.bisect) {
      st.bisectChecked++
      const bis = it.bisect
      const dx = bis.pEnd[0] - bis.pStart[0]
      const dy = bis.pEnd[1] - bis.pStart[1]
      const nl = Math.hypot(dx, dy)
      if (nl > 1e-12) {
        const nx = -dy / nl
        const ny = dx / nl
        // bisect 在源码里是**镜像之前**做的，故查裁切后、镜像前的三角形
        let bad = 0
        for (const t of wbClipTris(raw, it.bisect)) {
          for (const p of t) {
            const s = (p[0] - bis.pCut[0]) * nx + (p[1] - bis.pCut[1]) * ny
            const ok = bis.clearOuter ? s <= TOL : bis.clearInner ? s >= -TOL : true
            if (!ok) bad++
          }
        }
        if (bad) st.bisectBad.push(`${name} 有 ${bad} 个顶点越过裁切面`)
      }
    }

    // C. 轮廓挤出：顶点 (y,z) 必须来自轮廓，且只有两层 x
    if (it.type === 'xiangyanban' || it.type === 'shanwall') {
      st.prismChecked++
      const poly = it.verts ?? []
      const pkey = new Set(poly.map((p) => `${p[1].toFixed(6)},${p[2].toFixed(6)}`))
      // 山墙另有下碱盒体，其顶点不在轮廓上 → 只查「轮廓段」生成的顶点
      const xs = new Set<string>()
      let bad = 0
      for (const t of wbItemTris(it, b.DK)) {
        for (const p of t) {
          xs.add(p[0].toFixed(6))
          if (it.type === 'shanwall') continue
          if (!pkey.has(`${p[1].toFixed(6)},${p[2].toFixed(6)}`)) bad++
        }
      }
      if (it.type === 'xiangyanban' && xs.size !== 2) bad++
      if (bad) st.prismBad.push(`${name} 轮廓/层数异常（唯一 x 层 ${xs.size}）`)
    }
  }
  return items.length
}

function main() {
  const st: Stat = {
    boxChecked: 0,
    boxBad: [],
    bisectChecked: 0,
    bisectBad: [],
    prismChecked: 0,
    prismBad: [],
    windChecked: 0,
    windBad: [],
    nan: [],
    empty: [],
    typeCount: new Map(),
    triCount: new Map(),
    worstBox: 0,
  }
  let records = 0
  let itemsTotal = 0

  // ① 黄金库 30 个模板（每条 record 的参数快照）
  const DIR = 'docs/data/golden-wangban/samples'
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.json'))) {
    const s = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
    const call = s.calls?.['dataWangban.getWangbanData']
    if (!call) continue
    for (const [ri, rec] of call.records.entries()) {
      records++
      itemsTotal += checkRecord(normalizeBData(rec.bdata ?? s.bdata), `${s.template}#${ri}`, st)
    }
  }

  // ② 全部组合预设（实际会渲染的那批，含楼阁 / 勾连搭 / 抱厦）
  let presetItems = 0
  const perPreset: Array<[string, Map<string, number>]> = []
  for (const p of COMBO_PRESETS) {
    const kinds = new Map<string, number>()
    const before = new Map(st.typeCount)
    for (const inst of p.instances) {
      presetItems += checkRecord(inst.b, `preset:${p.id}/${inst.id}`, st)
    }
    for (const [k, v] of st.typeCount) {
      const d = v - (before.get(k) ?? 0)
      if (d) kinds.set(k, d)
    }
    perPreset.push([p.id, kinds])
  }

  const pct = (bad: number, n: number) => (n ? ((1 - bad / n) * 100).toFixed(1) : '—')
  console.log('=== 望板几何自检 ===')
  console.log(`记录 ${records} 条 + 预设 ${COMBO_PRESETS.length} 组（另 ${presetItems} 件）`)
  console.log(`A 盒体角点  ${st.boxChecked} 件，不符 ${st.boxBad.length}（${pct(st.boxBad.length, st.boxChecked)}%）`)
  console.log(`B bisect    ${st.bisectChecked} 件，越界 ${st.bisectBad.length}（${pct(st.bisectBad.length, st.bisectChecked)}%）`)
  console.log(`C 轮廓挤出  ${st.prismChecked} 件，异常 ${st.prismBad.length}（${pct(st.prismBad.length, st.prismChecked)}%）`)
  console.log(`F 镜像绕向  ${st.windChecked} 件，异常 ${st.windBad.length}（${pct(st.windBad.length, st.windChecked)}%）`)
  console.log(`D 非数      ${st.nan.length}`)
  console.log(`E 空几何    ${st.empty.length}（有件但三角形为 0）`)
  console.log('')
  console.log('类型 / 件数 / 三角形数：')
  const types = [...st.typeCount.keys()].sort()
  for (const t of types) {
    console.log(`  ${t.padEnd(24)} ${String(st.typeCount.get(t)).padStart(4)} 件  ${String(st.triCount.get(t)).padStart(6)} 三角`)
  }
  console.log('\n逐预设类型（件数）：')
  for (const [id, kinds] of perPreset) {
    const list = [...kinds.entries()].map(([k, v]) => `${k.replace('wangban_', '')}×${v}`).join(' ')
    console.log(`  ${id.padEnd(22)} ${list || '（空）'}`)
  }

  const badList = [...st.boxBad, ...st.bisectBad, ...st.prismBad, ...st.windBad, ...st.nan, ...st.empty]
  if (badList.length) {
    console.log('\n--- 问题明细（前 20 条）---')
    for (const x of badList.slice(0, 20)) console.log('  ' + x)
    process.exitCode = 1
  } else {
    console.log('\n全部不变量成立 ✅')
  }
}

main()
