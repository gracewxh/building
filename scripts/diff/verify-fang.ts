/**
 * 柱间枋差分：`dataFang.getFangData` 的六类构件
 * ---------------------------------------------------------------------------
 *   efang / youedianban / efang_small   额枋族（1:1 同 fangID）
 *   bawangquan                          霸王拳（同一根枋可能两件，按序号配对）
 *   jinfang                             金枋（柱对 + 起止点 + 柱高）
 *
 * 配对键 = `type@fangID[#序号]`，逐字段比对（1e-5）。
 * 霸王拳的 `location` 是**父对象（额枋）局部坐标**，这里比 locLocal。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import {
  getBawangquanData,
  getEfangData,
  getJinfangData,
  type BawangquanItem,
  type FangItem,
  type JinfangItem,
} from '../../src/core/spec/fang'

const SAMPLE_DIR = 'docs/data/golden2/samples'
const TOL = 1e-5
const ONLY = process.argv[2]

type Any = FangItem | BawangquanItem | JinfangItem

/** 每类构件要比的字段（顺序固定，便于统计） */
const FIELDS: Record<string, (it: Any) => number[]> = {
  efang: (it) => nums(it, 'location', 'dimensions', 'rotation'),
  youedianban: (it) => nums(it, 'location', 'dimensions', 'rotation'),
  efang_small: (it) => nums(it, 'location', 'dimensions', 'rotation'),
  // 霸王拳的 location 是父对象（额枋）局部坐标；golden 直接给的是 location
  bawangquan: (it) => {
    const x = it as unknown as { locLocal?: number[]; location: number[]; dimensions: number[]; rotZ: number; bwqX: number }
    return [...(x.locLocal ?? x.location), ...x.dimensions, x.rotZ, x.bwqX]
  },
  jinfang: (it) => {
    const x = it as JinfangItem
    return [...x.location, ...x.dimensions, x.rotation[2], ...x.startPoint, ...x.endPoint, x.pillarHeight]
  },
}

function nums(it: Any, ...keys: string[]): number[] {
  const o = it as unknown as Record<string, number[]>
  return keys.flatMap((k) => o[k] ?? [])
}

const NAMES = ['location.0', 'location.1', 'location.2', 'dim.0', 'dim.1', 'dim.2', 'rot.0', 'rot.1', 'rot.2']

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

/** 按 type@fangID 分组后加序号，保证一对一 */
function keyed(items: Any[]): Map<string, Any> {
  const seen = new Map<string, number>()
  const out = new Map<string, Any>()
  for (const it of items) {
    const base = `${it.type}@${it.fangID}`
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    out.set(n === 0 ? base : `${base}#${n}`, it)
  }
  return out
}

function main() {
  const files = readdirSync(SAMPLE_DIR).filter((f) => f.endsWith('.json'))
  let pass = 0, fail = 0, fieldTotal = 0, fieldErr = 0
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
      if (!net) { fails.push(`${f}/${inst}: 无柱网`); fail++; continue }

      const gold = ((rec.ret as Any[]) ?? []).filter((x) => x.type in FIELDS)
      const mine: Any[] = [
        ...getEfangData(b, net.netX, net.netY),
        ...getBawangquanData(b, net.netX, net.netY),
        ...getJinfangData(b, net.netX, net.netY),
      ]

      let instErr = 0
      const msgs: string[] = []
      const cntG: Record<string, number> = {}
      const cntM: Record<string, number> = {}
      for (const it of gold) cntG[it.type] = (cntG[it.type] ?? 0) + 1
      for (const it of mine) cntM[it.type] = (cntM[it.type] ?? 0) + 1
      for (const t of new Set([...Object.keys(cntG), ...Object.keys(cntM)])) {
        if ((cntG[t] ?? 0) !== (cntM[t] ?? 0)) {
          instErr++
          msgs.push(`${t} count ${cntG[t] ?? 0}≠${cntM[t] ?? 0}`)
        }
      }

      const mapG = keyed(gold)
      const mapM = keyed(mine)
      for (const [k, m] of mapM) {
        const g = mapG.get(k)
        if (!g) { if (msgs.length < 6) msgs.push(`extra ${k}`); instErr++; continue }
        const fm = FIELDS[m.type](m)
        const fg = FIELDS[g.type](g)
        for (let i = 0; i < Math.max(fm.length, fg.length); i++) {
          fieldTotal++
          if (Math.abs((fm[i] ?? 0) - (fg[i] ?? 0)) > TOL) {
            fieldErr++
            instErr++
            if (msgs.length < 6) {
              msgs.push(`${k} ${NAMES[i] ?? `f${i}`} ${(fm[i] ?? 0).toFixed(4)}≠${(fg[i] ?? 0).toFixed(4)}`)
            }
          }
        }
      }
      for (const k of mapG.keys()) if (!mapM.has(k)) { if (msgs.length < 6) msgs.push(`miss ${k}`); instErr++ }

      if (instErr === 0) pass++
      else { fail++; fails.push(`${f}/${inst}: ${msgs.slice(0, 4).join(' | ')}`) }
    }
  }
  console.log(`通过 ${pass} / ${pass + fail}  (${(100 * pass / Math.max(1, pass + fail)).toFixed(1)}%)`)
  console.log(`字段 ${fieldTotal - fieldErr}/${fieldTotal}  (${(100 * (fieldTotal - fieldErr) / Math.max(1, fieldTotal)).toFixed(2)}%)`)
  if (fails.length) {
    console.log('--- 失败明细 ---')
    for (const s of fails.slice(0, 20)) console.log('  ' + s)
  }
}
main()
