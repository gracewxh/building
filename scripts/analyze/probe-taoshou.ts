/**
 * 套兽探针：把 golden 里所有 ridge_corner 的 taoshou_location / taoshou_rotation
 * 连同该栋的 DK、记录入参（椽位/檩位）与我的戗脊曲线端点一起打出来，用于反解基准点与朝向。
 *
 *   npx tsx scripts/analyze/probe-taoshou.ts [样本目录]
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getRidgeData } from '../../src/core/spec/ridge'
import { getTileDim } from '../../src/core/spec/tile'

const DIR = process.argv[2] ?? process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'
const f = (v: number) => (typeof v === 'number' ? v.toFixed(4) : '—')
const vec = (v: number[] | null | undefined) => (v ? `[${v.map(f).join(', ')}]` : 'null')

const rows: string[] = []
for (const file of readdirSync(DIR).sort()) {
  if (!file.endsWith('.json') || file === 'summary.json') continue
  const s = JSON.parse(readFileSync(join(DIR, file), 'utf8'))
  const call = s.calls?.['dataRidge.getRidgeData']
  if (!call) continue
  for (const [ri, rec] of (call.records as any[]).entries()) {
    const b = normalizeBData(rec.bdata ?? s.bdata)
    const gold = rec.ret as any[]
    if (!gold?.some?.((g) => g.type === 'ridge_corner')) continue
    const rafterPos = (rec.args[1] as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
    const purlinPos = (rec.args[2] as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
    const rafterData = rec.args[3] as any[]
    const dimArg = rec.args[4] as Record<string, number> | undefined
    const tileDim = { ...getTileDim(b), ...(dimArg ?? {}) } as any
    const mine = getRidgeData(b, rafterPos, purlinPos, rafterData, tileDim) as any[]
    const myCorner = mine.filter((it) => it.type === 'ridge_corner')
    let ci = 0
    for (const g of gold) {
      if (g.type !== 'ridge_corner') continue
      const m = myCorner[ci++] ?? null
      const loc = g.taoshou_location as number[] | null
      rows.push(
        [
          s.template,
          `#${ri}`,
          `c${ci - 1}`,
          `DK=${f(b.DK)}`,
          `x=${b.x_rooms}y=${b.y_rooms}`,
          `loc=${vec(loc)}`,
          `rot=${vec(g.taoshou_rotation)}`,
          loc ? `loc/DK=[${loc.map((n: number) => f(n / b.DK)).join(',')}]` : '',
          `myEnd=${vec(m?.curvePoints?.[m.curvePoints.length - 1])}`,
          `myFirst=${vec(m?.curvePoints?.[0])}`,
          `rad=${rafterPos.length}`,
          `pur=${purlinPos.length}`,
        ].join('  '),
      )
    }
  }
}
console.log(rows.join('\n'))
console.log(`\n共 ${rows.length} 条`)
