/**
 * verify-rafter.ts — 用 TS 数据层复算 `getRafterData`，与黄金库逐件差分
 *
 * 用法：npm run diff:rafter
 * 判据：|Δ| ≤ 1e-5（location / rotation / dimensions / array 全部字段）
 *
 * 配对方式：同一 building 实例的 getRafterData + getPurlinPos（靠 stack 签名）。
 * 比对范围：前后檐（FB）+ 两山（LR）+ 无 side 的角部件（'NA'：山花 / 角梁 / 由戗 / 罗锅椽）。
 * 后者在 pyd 里没有 `side`，靠 `type` 归入 'NA' 组逐件比对。
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData, type BData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { getRafterData, type RafterItem } from '../../src/core/spec/rafter'

const DIR = process.env.GOLDEN_DIR
  ? join(process.env.GOLDEN_DIR, 'samples')
  : 'docs/data/golden2/samples'
const TOL = 1e-5

interface Sample {
  template: string
  ok: boolean
  bdata: Record<string, unknown>
  buildings?: Record<string, { bdata: Record<string, unknown> }>
  calls: Record<string, { count: number; records: Rec[] }>
}

interface Rec {
  stack?: string[]
  ret: unknown
  bdata?: Record<string, unknown>
}

const pad = (s: string | number, w: number, left = false) =>
  left ? String(s).padStart(w) : String(s).padEnd(w)

function instanceOf(rec: Rec): string {
  const s = rec.stack?.[0] ?? ''
  const i = s.lastIndexOf('#')
  return i >= 0 ? s.slice(i + 1) : '?'
}

/**
 * pyd 的件属于哪一侧
 *
 * 判据优先级：`aca_type` 后缀（`_fb` / `_lr`）→ `side` 字段。
 * 返回 null 表示「本轮不比的件」（`rafter_tympanum` 山花、`corner_beam` 角梁等，
 * `side` 与 `aca_type` 都为空，见 docs/11 Q44）。
 */
/**
 * 已知未实现的件类型（不参与实例判定，只单独统计件数）。
 *
 * 仔角梁 `jiaoliang_child` 已于 T5 闭合（见 rafter.ts 注释与 docs/20），从清单移除。
 * 保留空 Set 与机制，后续再有未实现件加入即可。
 */
const KNOWN_MISSING = new Set<string>([])

/**
 * 「只比 xy」的件类型 —— 当前**为空**。
 *
 * 老角梁曾是唯一成员（z / rot.y / dim.x 依赖翼角起翘，缺该项）。
 * 起翘解析式闭合后（见 `rafter.ts` 里 jiaoliang 段注释：h′ = 半跨，
 * `sz0 = 檐檩z − (14+δ)DK·m₁ + 2·liangtou·(2DK + (14+δ)DK²/h′)`），
 * 41/41 全字段通过，这里保留机制但清空清单 —— 以后再有「半边闭合」的件，
 * 加进来即可，不必改 `maxDiff`。
 */
const XY_ONLY = new Set<string>([])

/** 无 `side` / `aca_type` 的角部件（山花、角梁、由戗、罗锅椽），按 'NA' 单独归组 */
const NO_SIDE_TYPES = new Set([
  'rafter_tympanum',
  'jiaoliang',
  'jiaoliang_child',
  'youqiang',
  'rafter_curve',
])

function sideOf(it: Record<string, unknown>): 'FB' | 'LR' | 'NA' | null {
  const at = String(it.aca_type ?? '')
  if (at.endsWith('_fb')) return 'FB'
  if (at.endsWith('_lr')) return 'LR'
  const s = String(it.side ?? '')
  if (s === 'FB' || s === 'LR') return s
  if (NO_SIDE_TYPES.has(String(it.type ?? ''))) return 'NA'
  return null
}

interface Keyed {
  key: string
  it: Record<string, unknown>
}

/**
 * 每个字段的累计命中数（字段名 → [通过件数, 总件数]）。
 *
 * 为什么需要：角梁的 xy 已闭合、z 待 T5，若只看「实例是否全对」会得到 0/41，
 * 看不出已经解决了多少。分层之后能读到「loc.xy 41/41 · loc.z 0/41」这种进度。
 */
const fieldStat = new Map<string, [number, number]>()

function maxDiff(
  g: Record<string, unknown>,
  m: RafterItem,
  xyOnly = false,
): { err: number; where: string } {
  let worst = 0
  let where = ''
  const chk = (name: string, a: number, b: number) => {
    const d = Math.abs(a - b)
    const st = fieldStat.get(name) ?? [0, 0]
    st[1]++
    if (d <= TOL) st[0]++
    fieldStat.set(name, st)
    if (d > worst) {
      worst = d
      where = `${name} ${a.toFixed(6)}vs${b.toFixed(6)}`
    }
  }
  const gl = g.location as number[]
  const gr = g.rotation as number[]
  const gd = g.dimensions as number[]
  for (let i = 0; i < 3; i++) {
    // xyOnly 时跳过 loc.z（依赖翼角起翘，见 XY_ONLY 注释）
    if (!xyOnly || i < 2) chk(`loc.${'xyz'[i]}`, gl[i], m.location[i])
    if (!xyOnly) {
      chk(`rot.${'xyz'[i]}`, gr[i], m.rotation[i])
      chk(`dim.${'xyz'[i]}`, gd[i], m.dimensions[i])
    }
  }
  const ga = g.array as { count: number; offset: number[] } | null
  if (ga && m.array) {
    chk('arr.count', ga.count, m.array.count)
    for (let i = 0; i < 3; i++) chk(`arr.off.${'xyz'[i]}`, ga.offset[i], m.array.offset[i])
  } else if (!!ga !== !!m.array) {
    chk('array 存在性', ga ? 1 : 0, m.array ? 1 : 0)
  }
  // 可选扩展字段（仔角梁 qiao_point / vectors）：只统计，不进主判据 err。
  // 它们是 bmesh 内部建模点，float32 二次舍入后有 ~1e-5 残差，不影响构件定位。
  const soft = (name: string, a: number, b: number) => {
    const st = fieldStat.get(name) ?? [0, 0]
    st[1]++
    if (Math.abs(a - b) <= TOL) st[0]++
    fieldStat.set(name, st)
  }
  const gqp = g.qiao_point as number[] | undefined
  if (gqp && m.qiao_point) for (let i = 0; i < 3; i++) soft(`qp.${'xyz'[i]}`, gqp[i], m.qiao_point[i])
  const gv = g.vectors as number[][] | undefined
  if (gv && m.vectors && gv.length === m.vectors.length) {
    for (let i = 0; i < gv.length; i++)
      for (let j = 0; j < 3; j++) soft(`vec[${i}].${'xyz'[j]}`, gv[i][j], m.vectors[i][j])
  }
  return { err: worst, where }
}

function main(): void {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()
  const rows: {
    template: string
    instance: string
    rs: number
    n: number
    cnt: string
    err: number
    where: string
    ok: boolean
  }[] = []
  const typeStat = new Map<string, [number, number]>()
  const missingStat = new Map<string, number>()

  for (const f of files) {
    const doc = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Sample
    if (!doc.ok) continue
    const cp = doc.calls['dataPurlin.getPurlinPos']
    const cr = doc.calls['dataRafter.getRafterData']
    if (!cp || !cr) continue

    const purlins = new Map<string, number[][]>()
    for (const rec of cp.records) {
      const inst = instanceOf(rec)
      purlins.set(inst, rec.ret as number[][])
    }

    const seen = new Set<string>()
    for (const rec of cr.records) {
      const inst = instanceOf(rec)
      const pts = purlins.get(inst)
      if (!pts) continue
      const sig = `${inst}|${JSON.stringify(rec.ret).length}|${(rec.ret as unknown[]).length}`
      if (seen.has(sig)) continue
      seen.add(sig)

      const raw = rec.bdata ?? doc.buildings?.[inst]?.bdata ?? doc.bdata
      const b: BData = normalizeBData(raw)
      // 默认用 golden 快照檩位（隔离层间误差）；RECOMPUTE_PURLIN=1 时改用
      // 本实现 getPurlinPos(b) 的 double 结果，用于诊断 Q48 浮点边界。
      const srcPts = process.env.RECOMPUTE_PURLIN
        ? getPurlinPos(b).map((p) => [p.x, p.y, p.z] as [number, number, number])
        : pts
      const mine = getRafterData(
        b,
        srcPts.map((p) => ({ x: p[0], y: p[1], z: p[2] })),
      )

      const gAll = (rec.ret as Record<string, unknown>[])
        .map((it) => ({ it, sd: sideOf(it) }))
        .filter((x): x is { it: Record<string, unknown>; sd: 'FB' | 'LR' | 'NA' } => x.sd !== null)
      const byTypeG = new Map<string, Keyed[]>()
      for (const { it, sd } of gAll) {
        const t = `${String(it.type)}|${sd}`
        const arr = byTypeG.get(t) ?? []
        arr.push({ key: t, it })
        byTypeG.set(t, arr)
      }
      const byTypeM = new Map<string, RafterItem[]>()
      for (const it of mine) {
        const t = `${it.type}|${it.side ?? 'FB'}`
        const arr = byTypeM.get(t) ?? []
        arr.push(it)
        byTypeM.set(t, arr)
      }

      let worst = 0
      let where = ''
      const types = new Set([...byTypeG.keys(), ...byTypeM.keys()])
      let countOk = true
      for (const t of types) {
        const gs = byTypeG.get(t) ?? []
        const ms = byTypeM.get(t) ?? []
        const st = typeStat.get(t) ?? [0, 0]
        if (gs.length !== ms.length) {
          const bare = t.split('|')[0]
          if (KNOWN_MISSING.has(bare) && ms.length === 0) {
            // 已知未实现：只记件数，不拉低实例判定
            missingStat.set(bare, (missingStat.get(bare) ?? 0) + gs.length)
            continue
          }
          countOk = false
          where = `${t} 件数 ${ms.length}≠${gs.length}`
          worst = Infinity
          st[1]++
          typeStat.set(t, st)
          continue
        }
        let typeWorst = 0
        const xyOnly = XY_ONLY.has(t.split('|')[0])
        for (let i = 0; i < gs.length; i++) {
          const d = maxDiff(gs[i].it, ms[i], xyOnly)
          if (d.err > typeWorst) typeWorst = d.err
          if (d.err > worst) {
            worst = d.err
            where = `${t}[${i}] ${d.where}`
          }
        }
        if (typeWorst <= TOL) st[0]++
        else st[1]++
        typeStat.set(t, st)
      }

      rows.push({
        template: doc.template,
        instance: inst,
        rs: b.roof_style,
        n: Math.floor(b.rafter_count / 2),
        cnt: `${mine.length}/${gAll.length}`,
        err: worst,
        where,
        ok: countOk && worst <= TOL,
      })
    }
  }

  console.log('')
  console.log(
    [
      pad('template', 22),
      pad('instance', 18),
      pad('rs', 3, true),
      pad('n', 3, true),
      pad('件数', 8, true),
      pad('maxΔ', 11, true),
      '位置',
    ].join(' '),
  )
  for (const r of rows) {
    console.log(
      [
        pad(r.template.slice(0, 22), 22),
        pad(r.instance.slice(-18), 18),
        pad(r.rs, 3, true),
        pad(r.n, 3, true),
        pad(r.cnt, 8, true),
        pad(Number.isFinite(r.err) ? r.err.toExponential(2) : '-', 11, true),
        r.ok ? '✓' : r.where,
      ].join(' '),
    )
  }

  const bad = rows.filter((r) => !r.ok)
  const pass = rows.length - bad.length
  console.log('')
  console.log(`通过 ${pass} / ${rows.length}  (${((100 * pass) / Math.max(1, rows.length)).toFixed(1)}%)`)
  console.log('')
  console.log('--- 按件类型 ---')
  for (const [t, [a, c]] of [...typeStat].sort()) {
    console.log(`  ${pad(t, 22)} ${pad(a, 2, true)}/${pad(a + c, 2, true)}`)
  }
  if (missingStat.size) {
    console.log('')
    console.log('--- 已知未实现（依赖翼角 T5，不计入判定）---')
    for (const [t, n] of [...missingStat].sort()) {
      console.log(`  ${pad(t, 22)} 缺 ${n} 件`)
    }
  }
  console.log('')
  console.log('--- 字段分层（每件逐字段比对）---')
  for (const [k, [a, c]] of [...fieldStat].sort()) {
    const pct = ((100 * a) / Math.max(1, c)).toFixed(1)
    console.log(`  ${pad(k, 12)} ${pad(a, 3, true)}/${pad(c, 3, true)}  ${pad(pct + '%', 6, true)}`)
  }

  if (bad.length) {
    console.log('')
    console.log('--- 失败明细（前 15）---')
    for (const r of bad.slice(0, 15)) {
      console.log(
        `  ${pad(r.template.slice(0, 20), 20)} ${pad(r.instance.slice(-16), 16)} ` +
          `rs=${r.rs} ${r.where} max=${Number.isFinite(r.err) ? r.err.toExponential(2) : '∞'}`,
      )
    }
  }
}

main()
