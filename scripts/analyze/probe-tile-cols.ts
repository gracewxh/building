/**
 * 瓦面行列数探针：逐模板逐方向打出 gold 的 tileCols / tileRows 与我的取整前比值，
 * 用来看边界差 1 究竟是哪一个取整口径。
 *
 *   npx tsx scripts/analyze/probe-tile-cols.ts [样本目录] [模板过滤]
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getGridData, getTileDim, type TileDim } from '../../src/core/spec/tile'

const DIR = process.argv[2] ?? process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'
const only = process.argv[3]
const f = (v: number) => (typeof v === 'number' ? v.toFixed(4) : '—')

for (const file of readdirSync(DIR).sort()) {
  if (!file.endsWith('.json') || file === 'summary.json') continue
  if (only && !file.includes(only)) continue
  const s = JSON.parse(readFileSync(join(DIR, file), 'utf8'))
  const call = s.calls?.['dataTile.getGridData']
  if (!call) continue
  for (const [ri, rec] of (call.records as any[]).entries()) {
    const b = normalizeBData(rec.bdata ?? s.bdata)
    const rafter = rec.args?.[1] as any[]
    const prof = ((rec.args?.[2] as number[][]) ?? []).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
    const dim = { ...getTileDim(b), ...((rec.args?.[3] as TileDim) ?? {}) } as TileDim
    const gold = (rec.ret as any[]) ?? []
    const mItems: any[] = getGridData(b, rafter, prof, dim) as any[]
    const line: string[] = []
    for (const g of gold) {
      const d = g.direction as 'X' | 'Y'
      const m = mItems.find((it) => it.direction === d)
      const qp = b.roof_qiao_point as number[] | undefined
      const qpRec = (rec.bdata?.roof_qiao_point ?? null) as number[] | null
      const q = Math.abs(qp?.[d === 'X' ? 0 : 1] ?? 0)
      const tw = b.tile_width
      const twG = (dim as any).eaveTileWidth
      const arc = m?.tileCurve?.curvePoints
        ? m.tileCurve.curvePoints.reduce((n = 0, p: number[], i: number) => {
            if (i === 0) return 0
            const pr = m.tileCurve.curvePoints[i - 1]
            return n + Math.hypot(p[0] - pr[0], p[1] - pr[1], p[2] - pr[2])
          }, 0)
        : NaN
      const span = d === 'X' ? m?.sideCurve?.curvePoints?.[0]?.[0] ?? NaN : m?.sideCurve?.curvePoints?.[0]?.[1] ?? NaN
      line.push(
        `${d}: cols gold=${g.tile_cols} mine=${m?.tileCols} q/tw=${f(q / tw)} span/tw=${f(Math.abs(span) / tw)} span=${f(Math.abs(span))}` +
          `  rows gold=${g.tile_rows} mine=${m?.tileRows} arc=${f(arc)} L=${f(dim.tileLength)} arc/L=${f(arc / dim.tileLength)}`,
      )
    }
    const gCount = gold.length
    console.log(
      `${s.template}#${ri} DK=${f(b.DK)} rs=${b.roof_style} gold项=${gCount} mine项=${mItems.length}\n   ` +
        line.join('\n    '),
    )
  }
}
