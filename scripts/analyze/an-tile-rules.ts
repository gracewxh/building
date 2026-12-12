/**
 * 瓦面数据层规律总检查：cols / rows / 三条曲线 / 各类标志。
 *
 * 用法：GOLDEN=D:/tmp/golden-tile-full/samples npx tsx scripts/analyze/an-tile-rules.ts
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { getRafterData } from '../../src/core/spec/rafter'
import { resolveDougong } from '../../src/core/spec/dougong'

const DIR = process.env.GOLDEN ?? 'D:/tmp/golden-tile/samples'

type P3 = number[]
const dist = (a: P3, b: P3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const arc = (pts: P3[]) => pts.slice(1).reduce((s, p, i) => s + dist(pts[i], p), 0)

const rows: string[] = []
const bad: string[] = []
const push = (arr: string[], s: string) => arr.push(s)

for (const f of readdirSync(DIR).sort()) {
  const s = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  const call = s.calls?.['dataTile.getGridData']
  if (!call) { bad.push(`NO CALL ${f}`); continue }
  const tpl = f.replace('.json', '')
  for (const rec of call.records) {
    const b = normalizeBData(rec.bdata ?? s.bdata)
    const dk = b.DK
    const tw = b.tile_width
    const dim = rec.args[3] as Record<string, number>
    const tl = dim.tile_length
    const pu = getPurlinPos(b)
    const dg = resolveDougong(b)
    const rpTrue = dg.extend > 1e-9 ? pu.slice(1) : pu
    const rp = rec.args[2] as P3[]
    const qp = b.roof_qiao_point as unknown as number[] | undefined

    for (const g of rec.ret as any[]) {
      const d = g.direction as 'X' | 'Y'
      const tc = g.tile_curve.curve_points as P3[]
      const sc = g.side_curve.curve_points as P3[]
      const ec = g.eave_curve
      const cols = g.tile_cols as number
      const rws = g.tile_rows as number

      // --- cols：起翘点 / 回落 halfX
      const q = qp && qp.length === 3 ? Math.abs(d === 'X' ? qp[0] : qp[1]) : 0
      const potA = q > 1e-9 ? cols === Math.round(q / tw) : null
      const half = d === 'X' ? pu[0].x : pu[0].y
      const potB = Math.abs(q) < 1e-9 ? cols === Math.round(half / tw) : null

      // --- rows：弧长 / 瓦长
      const L = arc(tc)
      const rExp = Math.floor(L / tl)
      // --- tile[0] 瓦口点
      const e0 = tc[0]
      const dy0 = d === 'X' ? e0[1] - pu[0].y : e0[0] - pu[0].x
      const dz0 = e0[2] - pu[0].z

      // --- k 法向系数（尾对齐，末点除外）
      const ks: number[] = []
      for (let i = 0; i < Math.min(tc.length - 1, rp.length); i++) {
        const a = tc[i + 1]
        const p = rp[i]
        const dy = d === 'X' ? a[1] - p[1] : a[0] - p[0]
        ks.push(Math.hypot(dy, a[2] - p[2]) / dk)
      }
      const kSpread = Math.max(...ks) - Math.min(...ks)

      push(rows, `${tpl.padEnd(12)} ${d} cols=${String(cols).padStart(3)} qp/tw=${(q / tw || 0).toFixed(3)} ${potA === null ? '-' : potA ? 'ok' : 'BAD'} | half/tw=${(half / tw).toFixed(3)} ${potB === null ? '-' : potB ? 'ok' : 'BAD'} | rows=${rws} L/tl=${(L / tl).toFixed(3)} ${rExp === rws ? 'ok' : 'BAD'} | 瓦口 dy=${(dy0 / dk).toFixed(3)}K dz=${(dz0 / dk).toFixed(3)}K | k=${ks.length ? kSpread.toFixed(4) : '-'} ${g.is_simple ? 'S' : ''}${g.is_corner ? 'C' : ''}${g.flip_normal ? 'F' : ''}i${g.tile_dir_index} ${g.aca_type} mi=${g.mirror_axis.map((x: boolean) => (x ? 1 : 0)).join('')} mb=${g.mirror_bisect.map((x: boolean) => (x ? 1 : 0)).join('')} rpUsed=${rp.length}/${rpTrue.length}`)
    }
  }
}
console.log(rows.join('\n'))
if (bad.length) console.log('\n!! ' + bad.join('\n!! '))
