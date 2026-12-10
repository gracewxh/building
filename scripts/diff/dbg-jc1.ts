import { readFileSync } from 'node:fs'
import { normalizeBData, type BData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { getRafterData, type RafterItem } from '../../src/core/spec/rafter'
const doc = JSON.parse(readFileSync('docs/data/golden2/samples/三间庑殿带月台.json', 'utf8'))
const cp = doc.calls['dataPurlin.getPurlinPos'], cr = doc.calls['dataRafter.getRafterData']
const pts = cp.records[0].ret as number[][]
const b: BData = normalizeBData(doc.bdata)
const mine = getRafterData(b, pts.map((p) => ({ x: p[0], y: p[1], z: p[2] })))
const jc = mine.find((i: RafterItem) => i.type === 'jiaoliang_child')!
const gjc = (cr.records.flatMap((r: any) => r.ret as any[])).find((i: any) => i.type === 'jiaoliang_child')
const fmt = (v: number[]) => v.map((x) => x.toFixed(4)).join(', ')
console.log('qiao_point gold', fmt(gjc.qiao_point), 'mine', fmt(jc.qiao_point!))
console.log('loc gold', fmt(gjc.location), 'mine', fmt(jc.location))
console.log('rot gold', fmt(gjc.rotation.slice(0, 3)), 'mine', fmt(jc.rotation))
for (let i = 0; i < 6; i++) console.log(`v[${i}] gold ${fmt(gjc.vectors[i])} | mine ${fmt(jc.vectors![i])}`)
