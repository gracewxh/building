/**
 * verify-platform.ts — 用 TS 数据层复算 `dataPlatform.getTaimingData`，与黄金库逐件差分
 *
 * 用法：npm run diff:platform
 * 判据：|Δ| ≤ 1e-5（Blender 侧 bData 是 float32，实测误差 ≤1e-6）
 *
 * 实例配对：台明按子建筑（重檐下檐 / 勾连搭各殿）各有 bdata 与扩展柱网，
 * 按 stack 首段 `#` 后的实例名从 doc.buildings 取 bdata、从 getFloorData 取 net。
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData, type BData } from '../../src/core/spec/bdata'
import { getTaimingData, type TaimingItem } from '../../src/core/spec/platform'

const DIR = process.env.GOLDEN_DIR
  ? join(process.env.GOLDEN_DIR, 'samples')
  : 'docs/data/golden2/samples'
const TOL = 1e-5

interface Rec {
  stack?: string[]
  ret: unknown
  bdata?: Record<string, unknown>
  args?: unknown
}

interface Sample {
  template: string
  ok: boolean
  bdata: Record<string, unknown>
  buildings?: Record<string, { bdata: Record<string, unknown> }>
  calls: Record<string, { count: number; records: Rec[] }>
}

function instanceOf(rec: Rec): string {
  const s = rec.stack?.[0] ?? ''
  const i = s.lastIndexOf('#')
  return i >= 0 ? s.slice(i + 1) : '?'
}

function netOf(sample: Sample, inst: string): [number[], number[]] | null {
  const gf = sample.calls['dataBuilding.getFloorData']
  if (!gf) return null
  for (const rec of gf.records) {
    const same = instanceOf(rec) === inst ||
      (rec.stack ?? []).some((x) => x.includes(inst))
    if (!same) continue
    const r = rec.ret as number[][]
    if (Array.isArray(r) && r.length === 2 && Array.isArray(r[0]) && Array.isArray(r[1])) {
      return [r[0], r[1]]
    }
  }
  return null
}

interface Row {
  template: string
  inst: string
  gCount: number
  mCount: number
  worst: number
  where: string
  ok: boolean
}

const fieldStat = new Map<string, [number, number]>()

function chk(name: string, a: number, b: number, worst: { v: number; where: string }): void {
  const d = Math.abs(a - b)
  const st = fieldStat.get(name) ?? [0, 0]
  st[1]++
  if (d <= TOL) st[0]++
  fieldStat.set(name, st)
  if (d > worst.v) {
    worst.v = d
    worst.where = `${name} ${a.toFixed(6)}vs${b.toFixed(6)}`
  }
}

function compareInstance(
  g: Record<string, unknown>,
  m: TaimingItem,
  worst: { v: number; where: string },
): void {
  for (let i = 0; i < 3; i++) {
    chk(`loc.${'xyz'[i]}`, (g.location as number[])[i], m.location[i], worst)
    chk(`dim.${'xyz'[i]}`, (g.dimensions as number[])[i], m.dimensions[i], worst)
  }
  const gm = g.mirror_axis as boolean[] | undefined
  if (gm && m.mirror_axis) {
    for (let i = 0; i < 3; i++) {
      chk(`mir.${'xyz'[i]}`, gm[i] ? 1 : 0, m.mirror_axis[i] ? 1 : 0, worst)
    }
  }
}

function main(): void {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()
  const rows: Row[] = []

  for (const file of files) {
    const sample = JSON.parse(readFileSync(join(DIR, file), 'utf8')) as Sample
    if (!sample.ok) continue
    const c = sample.calls['dataPlatform.getTaimingData']
    if (!c) continue

    for (const rec of c.records) {
      const inst = instanceOf(rec)
      const net = netOf(sample, inst)
      if (!net) {
        rows.push({ template: sample.template, inst, gCount: -1, mCount: -1, worst: 99, where: '无 net', ok: false })
        continue
      }
      const raw = sample.buildings?.[inst]?.bdata ?? rec.bdata ?? sample.bdata
      const b: BData = normalizeBData(raw)
      const mine = getTaimingData(b, net[0], net[1])
      const golden = rec.ret as Record<string, unknown>[]

      const worst = { v: 0, where: '' }
      // 同类按出现顺序配对（side_brick / around 各多件）
      const byType = new Map<string, Record<string, unknown>[]>()
      for (const g of golden) {
        const t = String(g.type)
        const arr = byType.get(t) ?? []
        arr.push(g)
        byType.set(t, arr)
      }
      const seen = new Map<string, number>()
      for (const m of mine) {
        const t = m.type
        const idx = seen.get(t) ?? 0
        seen.set(t, idx + 1)
        const g = byType.get(t)?.[idx]
        if (!g) {
          chk(`${t} 存在性`, 1, 0, worst)
          continue
        }
        compareInstance(g, m, worst)
      }
      rows.push({
        template: sample.template,
        inst,
        gCount: golden.length,
        mCount: mine.length,
        worst: worst.v,
        where: worst.where,
        ok: worst.v <= TOL && golden.length === mine.length,
      })
    }
  }

  const pass = rows.filter((r) => r.ok).length
  const pad = (s: string | number, w: number, left = false) =>
    left ? String(s).padStart(w) : String(s).padEnd(w)
  console.log(`\n台明 getTaimingData 差分（TOL=${TOL}）`)
  console.log(`通过 ${pass} / ${rows.length}  (${(100 * pass / rows.length).toFixed(1)}%)\n`)
  console.log(`${pad('模板', 18)}${pad('实例', 20)}${pad('件数', 10)}${pad('最大误差', 12)}状态`)
  for (const r of rows) {
    if (r.ok) continue
    console.log(
      `${pad(r.template, 18)}${pad(r.inst, 20)}` +
      `${pad(`${r.gCount}/${r.mCount}`, 10)}${pad(r.worst.toExponential(2), 12)}✗ ${r.where}`,
    )
  }
  console.log('\n=== 分层字段命中 ===')
  for (const [name, [ok, total]] of [...fieldStat.entries()].sort()) {
    console.log(`  ${pad(name, 12)} ${String(ok).padStart(4)}/${String(total).padEnd(4)} ${(100 * ok / total).toFixed(1)}%`)
  }
  if (pass !== rows.length) process.exitCode = 1
}

main()
