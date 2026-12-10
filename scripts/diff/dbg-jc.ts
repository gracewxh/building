/**
 * 校验仔角梁（jiaoliang_child）的扩展字段 vectors / qiao_point。
 * 基准差分只比 12 个主字段，这两组字段需要单独逐条对撞。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData, type BData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { getRafterData, type RafterItem } from '../../src/core/spec/rafter'

const DIR = 'docs/data/golden2/samples'
const instanceOf = (s: string) => {
  const i = s.lastIndexOf('#')
  return i >= 0 ? s.slice(i + 1) : '?'
}
const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dmax = (a: number[], b: number[]) => Math.max(...sub(a, b).map(Math.abs))

let qpOk = 0, qpTot = 0, qpErr = 0
let vecOk = 0, vecTot = 0, vecErr = 0
const vecWorst: { inst: string; idx: number; e: number }[] = []

for (const f of readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()) {
  const doc = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  if (!doc.ok) continue
  const cp = doc.calls['dataPurlin.getPurlinPos']
  const cr = doc.calls['dataRafter.getRafterData']
  if (!cp || !cr) continue
  const purlins = new Map<string, number[][]>()
  for (const rec of cp.records) purlins.set(instanceOf(rec.stack?.[0] ?? ''), rec.ret as number[][])
  const seen = new Set<string>()
  for (const rec of cr.records) {
    const inst = instanceOf(rec.stack?.[0] ?? '')
    const pts = purlins.get(inst)
    if (!pts) continue
    const sig = `${inst}|${JSON.stringify(rec.ret).length}`
    if (seen.has(sig)) continue
    seen.add(sig)
    const raw = rec.bdata ?? doc.buildings?.[inst]?.bdata ?? doc.bdata
    const b: BData = normalizeBData(raw)
    const mine = getRafterData(b, pts.map((p) => ({ x: p[0], y: p[1], z: p[2] })))
    const jc = mine.find((it: RafterItem) => it.type === 'jiaoliang_child')
    const gjc = (rec.ret as Record<string, unknown>[]).find((it) => it.type === 'jiaoliang_child')
    if (!jc || !gjc) continue
    // qiao_point
    qpTot++
    const e = dmax(gjc.qiao_point as number[], jc.qiao_point!)
    qpErr = Math.max(qpErr, e)
    if (e <= 1e-5) qpOk++
    // vectors
    const gv = gjc.vectors as number[][]
    if (jc.vectors && gv && gv.length === jc.vectors.length) {
      for (let i = 0; i < gv.length; i++) {
        vecTot++
        const e2 = dmax(gv[i], jc.vectors[i])
        vecErr = Math.max(vecErr, e2)
        vecWorst.push({ inst, idx: i, e: e2 })
        if (e2 <= 1e-5) vecOk++
      }
    }
  }
}
vecWorst.sort((a, b) => b.e - a.e)
console.log(`qiao_point: ${qpOk}/${qpTot}  maxErr=${qpErr.toExponential(3)}`)
console.log(`vectors:    ${vecOk}/${vecTot}  maxErr=${vecErr.toExponential(3)}`)
console.log('vectors 最差 8 项:')
for (const w of vecWorst.slice(0, 8)) console.log(`  ${w.inst} v[${w.idx}] ${w.e.toExponential(3)}`)
