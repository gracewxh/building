/**
 * 柱数据严格差分：dataPillar.getPillarData
 * 按 stack inst 配对子建筑 bdata + getFloorData 扩展柱网，逐字段比对（1e-5）。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData, type BData } from '../../src/core/spec/bdata'
import { getPillarData, type PillarItem } from '../../src/core/spec/pillar'

const SAMPLE_DIR = 'docs/data/golden2/samples'
const TOL = 1e-5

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

function keyOf(it: PillarItem): string {
  // 用 (type, 位置) 做配对键；zhuding 用 parentPillarID
  if (it.type === 'zhuding') return `zhuding@${it.parentPillarID}`
  const p = it.location
  return `${it.type}@${p[0].toFixed(5)},${p[1].toFixed(5)},${p[2].toFixed(5)}`
}

function main() {
  const files = readdirSync(SAMPLE_DIR).filter((f) => f.endsWith('.json'))
  let pass = 0, fail = 0
  let fieldTotal = 0, fieldErr = 0
  const fails: string[] = []

  for (const f of files) {
    const doc = JSON.parse(readFileSync(join(SAMPLE_DIR, f), 'utf8'))
    const c = doc.calls?.['dataPillar.getPillarData']
    if (!c) continue
    const netMap = buildNetMap(doc)

    for (const rec of c.records) {
      const inst = instOf(rec.stack ?? [])
      const raw = doc.buildings?.[inst]?.bdata ?? doc.bdata
      const b: BData = normalizeBData(raw)
      const net = netMap.get(inst)
      if (!net) { fails.push(`${doc.template}/${inst}: 无柱网`); fail++; continue }

      const gold = rec.ret as PillarItem[]
      const mine = getPillarData(b, net.netX, net.netY)

      // 按 type 分组计数
      const cntG: Record<string, number> = {}
      const cntM: Record<string, number> = {}
      for (const it of gold) cntG[it.type] = (cntG[it.type] ?? 0) + 1
      for (const it of mine) cntM[it.type] = (cntM[it.type] ?? 0) + 1

      // 逐字段比对（按 key 配对）
      const mapG = new Map<string, PillarItem>()
      for (const it of gold) mapG.set(keyOf(it), it)
      let instErr = 0
      const errMsgs: string[] = []

      // 类型计数
      for (const t of new Set([...Object.keys(cntG), ...Object.keys(cntM)])) {
        if ((cntG[t] ?? 0) !== (cntM[t] ?? 0)) {
          instErr++
          errMsgs.push(`${t} count ${cntG[t] ?? 0}≠${cntM[t] ?? 0}`)
        }
      }

      for (const it of mine) {
        const k = keyOf(it)
        const g = mapG.get(k)
        if (!g) continue // 计数差异已记
        for (let i = 0; i < 3; i++) {
          fieldTotal++
          if (Math.abs(it.location[i] - g.location[i]) > TOL ||
              Math.abs(it.dimensions[i] - g.dimensions[i]) > TOL ||
              Math.abs(it.rotation[i] - (g.rotation[i] ?? 0)) > TOL) {
            fieldErr++
            instErr++
            if (errMsgs.length < 4) {
              errMsgs.push(`${it.type}@${k} loc=${it.location.map((x) => x.toFixed(4))}/${g.location.map((x) => x.toFixed(4))} dim=${it.dimensions.map((x) => x.toFixed(4))}/${g.dimensions.map((x) => x.toFixed(4))}`)
            }
          }
        }
      }

      if (instErr === 0) pass++
      else {
        fail++
        fails.push(`${doc.template}/${inst}: ${errMsgs.join(' | ')}`)
      }
    }
  }

  console.log(`通过 ${pass} / ${pass + fail}  (${(100 * pass / (pass + fail)).toFixed(1)}%)`)
  console.log(`字段 ${fieldTotal - fieldErr}/${fieldTotal}  (${(100 * (fieldTotal - fieldErr) / fieldTotal).toFixed(2)}%)`)
  if (fails.length) {
    console.log('--- 失败明细 ---')
    for (const s of fails.slice(0, 30)) console.log('  ' + s)
  }
}

main()
