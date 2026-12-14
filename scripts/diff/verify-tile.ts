/**
 * 瓦面数据层差分（`npm run diff:tile`）
 *
 * 逐模板、逐方向比对 `getGridData` 的：三条曲线点列、行列数、各类标志。
 * 只比数值，不出图。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getRafterData } from '../../src/core/spec/rafter'
import { getGridData, getTileDim, type TileGridItem } from '../../src/core/spec/tile'

const DIR = process.env.GOLDEN ?? 'docs/data/golden-tile/samples'
const only = process.argv[2]

/**
 * 记录里的入参/返回可能被折叠成 `{"__ref__":"o9126"}`（大数组只存一份，
 * 在别的调用的 `ret_ref` 上）。不展开就会拿到对象而不是点列。
 */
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

interface Stat {
  n: number
  curves: Record<string, { max: number; sum: number; n: number }>
  colsBad: string[]
  rowsBad: string[]
  flagBad: string[]
  lenBad: string[]
}

const st: Stat = { n: 0, curves: {}, colsBad: [], rowsBad: [], flagBad: [], lenBad: [] }

const addCurve = (name: string, d: number) => {
  const o = (st.curves[name] ??= { max: 0, sum: 0, n: 0 })
  o.max = Math.max(o.max, d)
  o.sum += d
  o.n++
}

function cmpCurve(name: string, gold: number[][], mine: number[][], tag: string) {
  if (gold.length !== mine.length) {
    st.lenBad.push(`${tag} ${name} gold=${gold.length} mine=${mine.length}`)
    return
  }
  for (let i = 0; i < gold.length; i++) addCurve(name, dist(gold[i], mine[i]))
}

function cmpOne(tag: string, g: any, m: TileGridItem) {
  st.n++
  cmpCurve('tile_curve', g.tile_curve.curve_points, m.tileCurve.curvePoints, tag)
  cmpCurve('side_curve', g.side_curve.curve_points, m.sideCurve.curvePoints, tag)
  cmpCurve('eave_curve', g.eave_curve.curve_points, m.eaveCurve.curvePoints, tag)
  if (g.tile_cols !== m.tileCols) st.colsBad.push(`${tag} gold=${g.tile_cols} mine=${m.tileCols}`)
  if (g.tile_rows !== m.tileRows) st.rowsBad.push(`${tag} gold=${g.tile_rows} mine=${m.tileRows}`)
  const flags: Array<[string, unknown, unknown]> = [
    ['flip', g.flip_normal, m.flipNormal],
    ['idx', g.tile_dir_index, m.tileDirIndex],
    ['aca', g.aca_type, m.acaType],
    ['simple', g.is_simple, m.isSimple],
    ['corner', g.is_corner, m.isCorner],
    ['boolIn', g.is_bool_inside, m.isBoolInside],
    ['mi', JSON.stringify(g.mirror_axis), JSON.stringify(m.mirrorAxis)],
    ['mb', JSON.stringify(g.mirror_bisect), JSON.stringify(m.mirrorBisect)],
  ]
  for (const [k, gv, mv] of flags) {
    if (JSON.stringify(gv) !== JSON.stringify(mv)) st.flagBad.push(`${tag} ${k} gold=${JSON.stringify(gv)} mine=${JSON.stringify(mv)}`)
  }
}

let tplOk = 0
let tplAll = 0

for (const f of readdirSync(DIR).sort()) {
  if (!f.endsWith('.json')) continue
  if (only && !f.includes(only)) continue
  const s = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  const call = s.calls?.['dataTile.getGridData']
  if (!call) continue
  const tpl = f.replace('.json', '')
  // 大记录里入参可能被折叠成 `{"__ref__":"o9126"}`，指向任意一次调用的 `ret`
  const byRef = refTable(s)
  for (const [ri, rec] of call.records.entries()) {
    const b = normalizeBData(rec.bdata ?? s.bdata)
    const dim = rec.args[3] as Record<string, number>
    const tileDim = { ...getTileDim(b), ...normalizeDim(dim) }
    const rafter = deref(rec.args[1], byRef) as any[]
    const prof = (deref(rec.args[2], byRef) as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
    const mine = getGridData(b, rafter, prof, tileDim)
    const gold = rec.ret as any[]
    tplAll++
    const before = st.lenBad.length + st.colsBad.length + st.rowsBad.length + st.flagBad.length
    if (mine.length !== gold.length) {
      st.lenBad.push(`${tpl}#${ri} 网格数 gold=${gold.length} mine=${mine.length}`)
      continue
    }
    for (let i = 0; i < gold.length; i++) cmpOne(`${tpl}#${ri}/${gold[i].direction}`, gold[i], mine[i])
    if (st.lenBad.length + st.colsBad.length + st.rowsBad.length + st.flagBad.length === before) tplOk++
  }
}

/** golden 的 tileDim 是喂进去的真实值，直接用它（比推算更准） */
function normalizeDim(d: Record<string, number>) {
  const key = (a: string, b: string) => d[a] ?? d[b]
  return {
    tileLength: key('tile_length', 'tileLength')!,
    tileHeight: key('tile_height', 'tileHeight')!,
    tileScale: key('tile_scale', 'tileScale')!,
    ridgeTopLength: key('ridge_top_length', 'ridgeTopLength')!,
    ridgeTopHeight: key('ridge_top_height', 'ridgeTopHeight')!,
    ridgeFrontLength: key('ridge_front_length', 'ridgeFrontLength')!,
    ridgeFrontHeight: key('ridge_front_height', 'ridgeFrontHeight')!,
    ridgeBackLength: key('ridge_back_length', 'ridgeBackLength')!,
    ridgeEndLength: key('ridge_end_length', 'ridgeEndLength')!,
    ridgeEndHeight: key('ridge_end_height', 'ridgeEndHeight')!,
    chiwenLength: key('chiwen_length', 'chiwenLength')!,
    eaveTileWidth: key('eave_tile_width', 'eaveTileWidth')!,
    eaveTileLength: key('eave_tile_length', 'eaveTileLength')!,
    dripTileWidth: key('drip_tile_width', 'dripTileWidth')!,
    circularTileHeight: key('circular_tile_height', 'circularTileHeight')!,
    paoshouLengths: (d.paoshou_lengths ?? d.paoshouLengths) as unknown as number[],
  } as any
}

console.log(`记录 ${tplAll} 条，网格 ${st.n} 个\n`)
console.log('曲线残差（m）：')
for (const [k, v] of Object.entries(st.curves)) {
  console.log(`  ${k.padEnd(12)} n=${String(v.n).padStart(3)} mean=${(v.sum / v.n).toFixed(6)} max=${v.max.toFixed(6)}`)
}
const show = (title: string, arr: string[]) => {
  console.log(`\n${title}：${arr.length}`)
  for (const s of arr.slice(0, 12)) console.log('   ' + s)
  if (arr.length > 12) console.log(`   …共 ${arr.length} 条`)
}
show('列数不符', st.colsBad)
show('行数不符', st.rowsBad)
show('点列长度不符', st.lenBad)
show('标志不符', st.flagBad)
console.log(`\n全对记录 ${tplOk}/${tplAll}`)
