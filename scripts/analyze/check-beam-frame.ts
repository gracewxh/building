/**
 * 上层梁架数值核验：把 getUpperFrameData() 的结果与 golden2 的
 * `calls['dataBeam.getBeamData']` 50 条记录逐件对比（类型 / 位置 / 尺寸 / 镜像）。
 *
 * 用法：npx tsx scripts/analyze/check-beam-frame.ts [--verbose]
 */
import { readFileSync, readdirSync } from 'node:fs'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getUpperFrameData, type FrameBoxItem } from '../../src/core/spec/beam-frame'
import type { BeamItem } from '../../src/core/spec/beam'

const dir = 'docs/data/golden2/samples'
const verbose = process.argv.includes('--verbose')
const EPS = 2e-3

type Row = {
  type: string
  loc: [number, number, number]
  dim: [number, number, number]
  rot: [number, number, number]
  mirror: [boolean, boolean, boolean]
}

const r3 = (v: number) => +v.toFixed(4)
const row = (
  type: string, loc: number[], dim: number[], rot: number[], mirror: boolean[],
): Row => ({
  type,
  loc: [r3(loc[0]), r3(loc[1]), r3(loc[2])],
  dim: [r3(dim[0]), r3(dim[1]), r3(dim[2])],
  rot: [r3(rot[0]), r3(rot[1]), r3(rot[2])],
  mirror: [!!mirror[0], !!mirror[1], !!mirror[2]],
})

function actualRows(d: ReturnType<typeof getUpperFrameData>): Row[] {
  const out: Row[] = []
  for (const b of d.beams as BeamItem[]) {
    out.push(row(b.kind, [b.x, b.y, b.z], [b.width, b.head + b.tail, b.height],
      [0, -b.rz, 0], [false, false, false]))
  }
  for (const x of d.boxes as FrameBoxItem[]) {
    out.push(row(x.type, [x.x, x.y, x.z], x.dim, [0, 0, x.rotZ], x.mirror))
  }
  return out
}

const expectedRows = (items: any[]): Row[] => items.map((it) =>
  row(it.type, it.location, it.dimensions, it.rotation ?? [0, 0, 0], it.mirror ?? [false, false, false]))

const near = (a: number, b: number) => Math.abs(a - b) <= EPS
const same = (a: Row, b: Row) =>
  a.type === b.type
  && a.loc.every((v, i) => near(v, b.loc[i]))
  && a.dim.every((v, i) => Math.abs(v - b.dim[i]) <= 1e-2)
  && a.rot.every((v, i) => Math.abs(v - b.rot[i]) <= EPS)
  && a.mirror.every((v, i) => v === b.mirror[i])

let records = 0
let failures = 0
let matched = 0
const byType = new Map<string, number>()

for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
  const d = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'))
  const c = d.calls?.['dataBeam.getBeamData']
  const recs: any[] = c?.records ?? (Array.isArray(c) ? c : [])
  for (const [ri, rec] of recs.entries()) {
    const b = normalizeBData(rec.bdata)
    const exp = expectedRows(rec.ret ?? [])
    const got = actualRows(getUpperFrameData(b))
    records++
    for (const e of exp) byType.set(e.type, (byType.get(e.type) ?? 0) + 1)

    const used = new Set<number>()
    const missing: Row[] = []
    for (const e of exp) {
      const i = got.findIndex((g, idx) => !used.has(idx) && same(e, g))
      if (i < 0) missing.push(e)
      else used.add(i)
    }
    const extra = got.filter((_, i) => !used.has(i))
    if (missing.length || extra.length) {
      failures++
      console.log(`FAIL ${f} #${ri} rs=${b.roof_style} dg=${b.use_dg} hall=${b.hallway_side} rc=${b.rafter_count}`)
      if (verbose) {
        for (const x of missing.slice(0, 8)) console.log('  缺/错', JSON.stringify(x))
        for (const x of extra.slice(0, 8)) console.log('  多/错', JSON.stringify(x))
      }
    } else {
      matched += exp.length
    }
  }
}

console.log(`\n${records - failures}/${records} 条记录一致；${matched} 件逐件命中`)
console.log('golden 类型分布:', [...byType].map(([k, v]) => `${k}:${v}`).join(' '))
if (failures) process.exitCode = 1
