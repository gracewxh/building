/**
 * 正脊（ridge_top）定位拆解：z 与半长分别由什么决定。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getRafterData } from '../../src/core/spec/rafter'
import { getGridData, getTileDim } from '../../src/core/spec/tile'

const DIR = process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'

console.log('模板           rs  dk     L        z        halfX    shoushan  推山    L-halfX  z-脊顶   脊顶z')
for (const f of readdirSync(DIR).sort()) {
  const s = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  const call = s.calls?.['dataRidge.getRidgeData']
  if (!call) continue
  const tcall = s.calls?.['dataTile.getGridData']
  for (const [ri, rec] of call.records.entries()) {
    const b = normalizeBData(rec.bdata ?? s.bdata)
    const dk = b.DK
    const pu = rec.args[2] as number[][]
    const rp = rec.args[1] as number[][]
    const tops = (rec.ret as any[]).filter((x) => x.type === 'ridge_top')
    if (!tops.length) continue
    // 同一层的瓦面脊顶（取 X 向 tile 曲线末点）
    let ridgeZ: number | null = null
    const trec = tcall?.records[ri]
    if (trec) {
      const td = { ...getTileDim(b) } as any
      for (const [k, v] of Object.entries(trec.args[3] as Record<string, number>)) td[k] = v
      const mine = getGridData(b, trec.args[1] as any, (trec.args[2] as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] })), td)
      const gx = mine.find((g) => g.direction === 'X')
      if (gx) ridgeZ = gx.tileCurve.curvePoints[gx.tileCurve.curvePoints.length - 1][2]
    }
    for (const t of tops) {
      const L = t.length
      const z = t.location[2]
      console.log(
        `${f.replace('.json', '').padEnd(12)} ${String(b.roof_style).padStart(2)} ${dk.toFixed(3)} ` +
          `${L.toFixed(4).padStart(8)} ${z.toFixed(4).padStart(8)} ${pu[0][0].toFixed(3).padStart(8)} ` +
          `${(+b.shoushan).toFixed(3).padStart(8)} ${(+b.tuishan).toFixed(2).padStart(5)} ` +
          `${(L - pu[0][0]).toFixed(3).padStart(8)} ${ridgeZ === null ? '-' : (z - ridgeZ).toFixed(3).padStart(8)} ${ridgeZ === null ? '-' : ridgeZ.toFixed(3)}`,
      )
    }
    void rp
  }
}
