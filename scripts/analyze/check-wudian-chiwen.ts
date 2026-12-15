/**
 * 庑殿垂脊与吻兽交汇剪切自检（`npm run check:wudian-chiwen`）
 *
 * 数据层 `diff:ridge` 只校验「发哪几根脊 / 数据字段」，戗脊曲线是渲染层
 * `cornerCurveFrom` 两片瓦面求交算出来的，交汇剪切也只在渲染层发生。
 * 这里用 golden 输入重建整条链，断言庑殿的戗脊端头确实带上了
 * 「中轴 bisect + 轴线横切」两刀，且切口收在吻兽吻身里。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getGridData } from '../../src/core/spec/tile'
import { getTileDim } from '../../src/core/spec/tile'
import { buildTileMesh } from '../../src/core/spec/tile-array'
import { getRidgeData } from '../../src/core/spec/ridge'
import { cornerCurveFrom, buildRidgePieces } from '../../src/scene/ridge-geo'

const DIR = process.env.GOLDEN ?? 'docs/data/golden2/samples'
const CHIWEN_HALF_X = 2.12865 / 2

let wudian = 0
let checked = 0
const bad: string[] = []

for (const file of readdirSync(DIR).sort()) {
  if (!file.endsWith('.json')) continue
  const s = JSON.parse(readFileSync(join(DIR, file), 'utf8'))
  const call = s.calls?.['dataRidge.getRidgeData']
  if (!call) continue
  const refs = new Map<string, any>()
  for (const c of Object.values(s.calls ?? {}) as any[]) {
    for (const r of c.records ?? []) if (r.ret_ref) refs.set(r.ret_ref, r.ret)
  }
  const deref = (v: any, d = 0): any =>
    v && typeof v === 'object' && '__ref__' in v && refs.has(v.__ref__) && d < 3
      ? deref(refs.get(v.__ref__), d + 1)
      : v

  for (const [i, r] of call.records.entries()) {
    const b = normalizeBData(r.bdata ?? s.bdata)
    if (b.roof_style !== 1 || !b.is_showTiles) continue
    wudian++
    const rafterPos = (deref(r.args[1]) as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
    const purlinPos = (deref(r.args[2]) as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
    const rafterData = deref(r.args[3]) as any[]
    const dim = { ...getTileDim(b), ...(r.args[4] ?? {}) } as ReturnType<typeof getTileDim>
    const grids = getGridData(b, rafterData, rafterPos, dim)
    const xi = grids.findIndex((g) => g.direction === 'X')
    const yi = grids.findIndex((g) => g.direction === 'Y')
    if (xi < 0 || yi < 0) continue
    const ridge = getRidgeData(b, rafterPos, purlinPos, rafterData, dim)
    const corner = ridge.find((x) => x.type === 'ridge_corner') as any
    if (!corner) continue
    const curve = cornerCurveFrom(buildTileMesh(grids[xi]), buildTileMesh(grids[yi]), b.DK, dim.tileHeight)
    if (curve.length < 2) continue // 1×1 宝顶退化：没有戗脊，不检查

    const top = ridge.find((x) => x.type === 'ridge_top') as any
    const chiwenX = Math.abs(top.chiwenLocation[0] - (top.wudianChiwenDl ?? 0))
    const cutX = Math.abs(corner.bisectCutPoint[0])
    const pieces = buildRidgePieces(ridge, dim, 0.5, curve)
    const cut = pieces.filter((p) => p.clips?.length)
    checked++
    const tag = `${file}#${i}`
    if (!cut.length) {
      bad.push(`${tag}: 戗脊端头没有切面`)
      continue
    }
    for (const p of cut) {
      const clips = p.clips!
      const mid = clips.find((c) => Math.abs(c.co[0]) < 1e-9 && Math.abs(c.co[1]) < 1e-9 && Math.abs(Math.abs(c.no[1]) - 1) < 1e-9)
      const axis = clips.find((c) => Math.abs(Math.abs(c.co[0]) - cutX) < 1e-6)
      if (!mid || !axis) bad.push(`${tag}: 缺中轴 bisect 或轴线横切 (${JSON.stringify(clips)})`)
    }
    // 切口必须埋在吻身里：吻兽 asset 长 2.12865·s，中心在 chiwenX
    if (Math.abs(cutX - chiwenX) > CHIWEN_HALF_X * dim.tileScale) {
      bad.push(`${tag}: 切口 ${cutX.toFixed(3)} 在吻身之外（中心 ${chiwenX.toFixed(3)}）`)
    }
  }
}

console.log(`庑殿记录 ${wudian} 条，有戗脊且可检查 ${checked} 条`)
if (bad.length) {
  for (const s of bad) console.log('  ✗', s)
  process.exit(1)
}
console.log('庑殿垂脊吻兽剪切自检：全部通过')
