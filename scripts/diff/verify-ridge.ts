/**
 * 屋脊数据层差分（`npm run diff:ridge`）
 *
 * 两段输出：
 *   1. 类型序列 —— 每个模板 gold / mine 的 type 序列是否一致（先定「发哪几根脊」）
 *   2. 数值字段 —— 按 type 分组，逐字段比对标量、点列、布尔与三元组
 *
 * 用法：
 *   npm run diff:ridge            全量
 *   npm run diff:ridge -- 悬山    只跑文件名含「悬山」的模板
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getRafterData } from '../../src/core/spec/rafter'
import { getRidgeData, type RidgeItem } from '../../src/core/spec/ridge'
import { getTileDim } from '../../src/core/spec/tile'

const DIR = process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'
const only = process.argv[2]

/** 大数组入参会被折叠成 `{"__ref__":"o9126"}`，指向另一次调用的 `ret` */
function refTable(sample: any): Map<string, unknown> {
  const m = new Map<string, unknown>()
  for (const c of Object.values(sample.calls ?? {}) as any[]) {
    for (const r of c.records ?? []) if (r.ret_ref) m.set(r.ret_ref, r.ret)
  }
  return m
}
const deref = (v: any, m: Map<string, unknown>, depth = 0): any =>
  v && typeof v === 'object' && '__ref__' in v && m.has(v.__ref__) && depth < 3
    ? deref(m.get(v.__ref__), m, depth + 1)
    : v

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** 每类脊件的字段统计：字段名 → 命中/总数/最大绝对误差 */
type FieldStat = Map<string, { ok: number; n: number; max: number; samples: string[] }>

const seqBad: string[] = []
const seqOk: string[] = []
const fieldStat = new Map<string, FieldStat>()
const missing = new Map<string, number>()

function statOf(type: string, field: string) {
  let m = fieldStat.get(type)
  if (!m) fieldStat.set(type, (m = new Map()))
  let s = m.get(field)
  if (!s) m.set(field, (s = { ok: 0, n: 0, max: 0, samples: [] }))
  return s
}

/** gold 的 snake_case → mine 的 camelCase */
const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())

/** 两条点列比较：先比长度，再逐点取最大距离；长度不同返回极大值 */
function compareCurves(gold: number[][], mine: number[][]) {
  if (gold.length !== mine.length) return Number.POSITIVE_INFINITY
  let d = 0
  for (let i = 0; i < gold.length; i++) d = Math.max(d, dist(gold[i], mine[i]))
  return d
}

function cmpField(type: string, field: string, gold: unknown, mine: unknown, tag: string) {
  const s = statOf(type, field)
  s.n++
  let d = 0
  if (typeof gold === 'number' && typeof mine === 'number') d = Math.abs(gold - mine)
  else if (Array.isArray(gold) && Array.isArray(mine)) {
    if (gold.length === 0 && mine.length === 0) d = 0
    else if (typeof gold[0] === 'number')
      d = gold.length === mine.length ? dist(gold as number[], mine as number[]) : Number.POSITIVE_INFINITY
    else if (Array.isArray(gold[0])) d = compareCurves(gold as number[][], mine as number[][])
    else d = JSON.stringify(gold) === JSON.stringify(mine) ? 0 : Number.POSITIVE_INFINITY
  } else d = JSON.stringify(gold) === JSON.stringify(mine) ? 0 : Number.POSITIVE_INFINITY

  if (d <= 1e-4) s.ok++
  else if (s.samples.length < 3) {
    s.samples.push(`${tag} gold=${fmt(gold)} mine=${fmt(mine)}`)
    s.max = Math.max(s.max, Number.isFinite(d) ? d : 1e9)
  } else s.max = Math.max(s.max, Number.isFinite(d) ? d : 1e9)
}

const fmt = (v: unknown) => {
  const s = JSON.stringify(v) ?? String(v)
  return s.length > 60 ? s.slice(0, 57) + '…' : s
}

let tplAll = 0
let tplSeqOk = 0

for (const f of readdirSync(DIR).sort()) {
  if (!f.endsWith('.json')) continue
  if (only && !f.includes(only)) continue
  const s = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  const call = s.calls?.['dataRidge.getRidgeData']
  if (!call) continue
  const tpl = f.replace('.json', '')
  const byRef = refTable(s)
  for (const [ri, rec] of call.records.entries()) {
    const b = normalizeBData(rec.bdata ?? s.bdata)
    // args: [bData, rafterPos, purlinPos, rafterData, tileDim]
    const rafterPos = (deref(rec.args[1], byRef) as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
    const purlinPos = (deref(rec.args[2], byRef) as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
    const rafterData = deref(rec.args[3], byRef) as any[]
    const dimArg = rec.args[4] as Record<string, number> | undefined
    const tileDim = { ...getTileDim(b), ...(dimArg ? normalizeDim(dimArg) : {}) } as any
    const mine = getRidgeData(b, rafterPos, purlinPos, rafterData, tileDim)
    const gold = rec.ret as any[]
    const tag = `${tpl}#${ri}`
    tplAll++

    const gSeq = gold.map((x) => x.type).join(',')
    const mSeq = mine.map((x) => x.type).join(',')
    if (gSeq !== mSeq) seqBad.push(`${tag}\n     gold: ${gSeq}\n     mine: ${mSeq}`)
    else tplSeqOk++

    // 数值：按出现序对齐（序列不一致时取同 type 的第一次出现）
    const pool = new Map<string, any[]>()
    for (const m of mine) {
      const arr = pool.get(m.type) ?? []
      arr.push(m)
      pool.set(m.type, arr)
    }
    const used = new Map<string, number>()
    for (const [i, g] of gold.entries()) {
      const t = g.type as string
      const k = used.get(t) ?? 0
      const m = pool.get(t)?.[k] as RidgeItem | undefined
      used.set(t, k + 1)
      if (!m) {
        missing.set(t, (missing.get(t) ?? 0) + 1)
        continue
      }
      for (const [gkey, gv] of Object.entries(g)) {
        if (gkey === 'type') continue
        const mv = (m as unknown as Record<string, unknown>)[camel(gkey)]
        cmpField(t, gkey, gv, mv, `${tag}/${t}[${i}]`)
      }
    }
  }
}

// ── 输出 ──────────────────────────────────────────────────────────────
console.log(`模板记录 ${tplAll} 条，类型序列全对 ${tplSeqOk}/${tplAll}\n`)

if (seqBad.length) {
  console.log(`类型序列不符 ${seqBad.length} 条：`)
  for (const s of seqBad.slice(0, 8)) console.log('   ' + s)
  if (seqBad.length > 8) console.log(`   …共 ${seqBad.length} 条`)
  console.log()
}

if (missing.size) {
  console.log('缺件（mine 没产出）：')
  for (const [t, n] of missing) console.log(`   ${t.padEnd(16)} 缺 ${n}`)
  console.log()
}

console.log('字段命中率（阈值 1e-4）：')
for (const [type, m] of fieldStat) {
  console.log(`  ${type}`)
  const rows = [...m.entries()].sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n)
  for (const [f, s] of rows) {
    const rate = ((s.ok / s.n) * 100).toFixed(0).padStart(3)
    const flag = s.ok === s.n ? '  ' : '✗ '
    console.log(`    ${flag}${f.padEnd(24)} ${rate}%  (${s.ok}/${s.n})  max=${s.max === 0 ? '0' : s.max.toExponential(2)}`)
    for (const smp of s.samples) console.log(`        ${smp}`)
  }
}

/** golden 的 tileDim 是喂进去的真实值，直接用 */
function normalizeDim(d: Record<string, number>) {
  const key = (a: string, b: string) => d[a] ?? d[b]
  return {
    tileLength: key('tile_length', 'tileLength'),
    tileHeight: key('tile_height', 'tileHeight'),
    tileScale: key('tile_scale', 'tileScale'),
    ridgeTopLength: key('ridge_top_length', 'ridgeTopLength'),
    ridgeTopHeight: key('ridge_top_height', 'ridgeTopHeight'),
    ridgeFrontLength: key('ridge_front_length', 'ridgeFrontLength'),
    ridgeFrontHeight: key('ridge_front_height', 'ridgeFrontHeight'),
    ridgeBackLength: key('ridge_back_length', 'ridgeBackLength'),
    ridgeEndLength: key('ridge_end_length', 'ridgeEndLength'),
    ridgeEndHeight: key('ridge_end_height', 'ridgeEndHeight'),
    chiwenLength: key('chiwen_length', 'chiwenLength'),
    eaveTileWidth: key('eave_tile_width', 'eaveTileWidth'),
    eaveTileLength: key('eave_tile_length', 'eaveTileLength'),
    dripTileWidth: key('drip_tile_width', 'dripTileWidth'),
    circularTileHeight: key('circular_tile_height', 'circularTileHeight'),
    paoshouLengths: d.paoshou_lengths ?? d.paoshouLengths,
  }
}
