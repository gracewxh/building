/**
 * 雀替附着校验（docs/46）
 * ---------------------------------------------------------------------------
 * golden2 里**没有**雀替记录（源码把它登记成 `queti#<fangID>` 的墙，不进
 * `dataWall.getWallData`），所以这里做的是「依附关系」的差分：
 *
 *   1. 每一件雀替必须能对上 golden 里同 `fangID` 的额枋；
 *   2. 雀替顶面 = 该额枋底面 −（use_smallfang ? 6DK : 0）     ← 源码 zoffset 同口径
 *   3. 雀替落在额枋两端柱中心上（x 或 y 对齐，另一个轴对齐）；
 *   4. 大中小变体与净面宽一致；
 *   5. 只有檐面 / 两山的额枋才有雀替，且每道额枋恰好两件（硬山两山除外）。
 *
 * 四条是**拿 golden 的额枋反查**，不是自己跟自己比；第 5 条是结构性不变量。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import type { FangItem } from '../../src/core/spec/fang'
import {
  getQuetiData,
  pickVariant,
  QUETI_DEFAULT_DK,
  QUETI_H_DK,
  SMALL_FANG_STACK_DK,
} from '../../src/core/spec/queti'

const SAMPLE_DIR = 'docs/data/golden2/samples'
const TOL = 1e-5
const ONLY = process.argv[2]

function instOf(stack: string[]): string {
  const s = stack[0] ?? ''
  const i = s.lastIndexOf('#')
  return i >= 0 ? s.slice(i + 1) : s
}
interface NetRec { netX: number[]; netY: number[] }
function buildNetMap(doc: any): Map<string, NetRec> {
  const out = new Map<string, NetRec>()
  const gf = doc.calls?.['dataBuilding.getFloorData']
  if (!gf) return out
  for (const rec of gf.records) {
    const ret = rec.ret
    if (!Array.isArray(ret) || ret.length !== 2 || !Array.isArray(ret[0])) continue
    const inst = instOf(rec.stack ?? [])
    if (!out.has(inst)) out.set(inst, { netX: ret[0], netY: ret[1] })
  }
  return out
}

function main() {
  const files = readdirSync(SAMPLE_DIR).filter((f) => f.endsWith('.json'))
  let pass = 0, fail = 0, checks = 0, bad = 0
  const fails: string[] = []

  for (const f of files) {
    if (ONLY && !f.includes(ONLY)) continue
    const doc = JSON.parse(readFileSync(join(SAMPLE_DIR, f), 'utf8'))
    const c = doc.calls?.['dataFang.getFangData']
    if (!c) continue
    const netMap = buildNetMap(doc)

    for (const rec of c.records) {
      const inst = instOf(rec.stack ?? [])
      const raw = doc.buildings?.[inst]?.bdata ?? doc.bdata
      const b = normalizeBData(raw)
      const net = netMap.get(inst)
      if (!net) continue
      const dk = b.DK
      const goldEfang = ((rec.ret as FangItem[]) ?? []).filter((x) => x.type === 'efang')
      const byID = new Map(goldEfang.map((x) => [x.fangID, x]))
      const mine = getQuetiData(b, net.netX, net.netY)

      const msgs: string[] = []
      let err = 0
      const perFang = new Map<string, number>()

      for (const q of mine) {
        perFang.set(q.fangID, (perFang.get(q.fangID) ?? 0) + 1)
        const g = byID.get(q.fangID)
        checks++
        if (!g) {
          err++; bad++
          if (msgs.length < 4) msgs.push(`雀替无对应额枋 ${q.fangID}`)
          continue
        }
        // 2. 顶面贴额枋底（有由额垫板/小额枋时再让 6DK）
        const wantTop = g.location[2] - g.dimensions[2] / 2 - (b.use_smallfang ? SMALL_FANG_STACK_DK * dk : 0)
        if (Math.abs(q.location[2] - wantTop) > TOL) {
          err++; bad++
          if (msgs.length < 4) msgs.push(`${q.fangID} 顶面 ${q.location[2].toFixed(5)}≠${wantTop.toFixed(5)}`)
        }
        // 3. 柱中心：一个轴对齐两端，另一个轴对齐额枋中心
        const half = g.fangLength / 2
        const endsX = [g.location[0] - half, g.location[0] + half]
        const endsY = [g.location[1] - half, g.location[1] + half]
        const alongX = Math.abs(g.rotation[2]) < 0.1 || Math.abs(Math.abs(g.rotation[2]) - Math.PI) < 0.1
        const okPos = alongX
          ? endsX.some((v) => Math.abs(v - q.location[0]) < TOL) && Math.abs(g.location[1] - q.location[1]) < TOL
          : endsY.some((v) => Math.abs(v - q.location[1]) < TOL) && Math.abs(g.location[0] - q.location[0]) < TOL
        if (!okPos) {
          err++; bad++
          if (msgs.length < 4) msgs.push(`${q.fangID} 端柱位不符 ${q.location.map((v) => +v.toFixed(3))}`)
        }
        // 4. 变体
        if (q.variant !== pickVariant(g.fangLength - b.pillar_diameter)) {
          err++; bad++
          if (msgs.length < 4) msgs.push(`${q.fangID} 变体 ${q.variant} 与净面宽不符`)
        }
        // 比例：y/z 按 dk 等比
        const s = dk / QUETI_DEFAULT_DK
        if (Math.abs(q.scale[1] - s) > 1e-9 || Math.abs(q.scale[2] - s) > 1e-9) {
          err++; bad++
          if (msgs.length < 4) msgs.push(`${q.fangID} 缩放 ${q.scale.map((v) => +v.toFixed(4))}`)
        }
      }

      // 5. 檐面 / 两山的额枋必须恰好两件，内部额枋 0 件
      const ny = net.netY.length
      const nx = net.netX.length
      const ying = new Set([4, 7])
      for (const g of goldEfang) {
        const [h, t] = g.fangID.split('#')
        const [i0, j0] = h.split('/').map(Number)
        const [i1, j1] = t.split('/').map(Number)
        const alongX = j0 === j1
        const perimeter = alongX
          ? j0 === 0 || j0 === ny - 1
          : (i0 === 0 || i0 === nx - 1) && !ying.has(b.roof_style)
        const want = perimeter ? 2 : 0
        const n = perFang.get(g.fangID) ?? 0
        if (n !== want) {
          err++; bad++
          if (msgs.length < 6) msgs.push(`${g.fangID} 雀替 ${n} 件（应 ${want}）`)
        }
      }

      if (err === 0) pass++
      else {
        fail++
        fails.push(`${f}/${inst}: ${msgs.slice(0, 3).join(' | ')}`)
      }
    }
  }
  console.log(`通过 ${pass} / ${pass + fail}  (${(100 * pass / Math.max(1, pass + fail)).toFixed(1)}%)`)
  console.log(`附着校验 ${checks - bad}/${checks}  (${(100 * (checks - bad) / Math.max(1, checks)).toFixed(2)}%)`)
  if (fails.length) {
    console.log('--- 失败明细 ---')
    for (const s of fails.slice(0, 20)) console.log('  ' + s)
  }
}
main()
