/**
 * 侧边（翼角）曲线探针：gold 的 `side_curve` 相对 `tile_curve` 的横移 / 抬高是多少，
 * 并跟 bData 里可能相关的量（起翘 / 出冲 / 斗口 / 屋顶式）对一遍。
 *
 *   npx tsx scripts/analyze/probe-side-curve.ts [样本目录] [模板过滤]
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'

const DIR = process.argv[2] ?? process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'
const only = process.argv[3]
const f = (v: number) => v.toFixed(3)

for (const file of readdirSync(DIR).sort()) {
  if (!file.endsWith('.json') || file === 'summary.json') continue
  if (only && !file.includes(only)) continue
  const s = JSON.parse(readFileSync(join(DIR, file), 'utf8'))
  const call = s.calls?.['dataTile.getGridData']
  if (!call) continue
  for (const [ri, rec] of (call.records as any[]).entries()) {
    const b = normalizeBData(rec.bdata ?? s.bdata)
    const dk = b.DK
    for (const g of (rec.ret as any[]) ?? []) {
      const d = g.direction as 'X' | 'Y'
      const tc = g.tile_curve.curve_points as number[][]
      const sc = g.side_curve.curve_points as number[][]
      if (sc.length !== tc.length) {
        console.log(`${s.template}#${ri}/${d} 点数不等 tile=${tc.length} side=${sc.length}`)
        continue
      }
      const shifts: string[] = []
      for (let i = 0; i < tc.length; i++) {
        const k = d === 'X' ? 0 : 1
        const lat = sc[0][k] - tc[0][k]
        const dz = sc[i][2] - tc[i][2]
        if (i === 0 || i === 1 || i === tc.length - 1) {
          shifts.push(`i${i}: dLat=${f((sc[i][k] - tc[i][k]) / dk)}DK dz=${f(dz / dk)}DK`)
        }
      }
      console.log(
        `${s.template}#${ri}/${d} rs=${b.roof_style} DK=${f(dk)} qiqiao=${b.qiqiao} chong=${b.chong} ` +
          `shoushan=${f(b.shoushan ?? 0)} | ${shifts.join('  ')}`,
      )
    }
  }
}
