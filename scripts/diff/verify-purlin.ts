/**
 * verify-purlin.ts — 用 TS 数据层复算 `getPurlinPos`，与黄金库逐点差分
 *
 * 用法：npm run diff:purlin
 * 判据：|Δ| ≤ 1e-5（Blender 侧 bData 是 float32，6.4 米量级本身就有 ~8e-7 量化误差）
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData, type BData } from '../../src/core/spec/bdata'
import { getPurlinPos, purlinStepCount } from '../../src/core/spec/purlin'

const DIR = process.env.GOLDEN_DIR
  ? join(process.env.GOLDEN_DIR, 'samples')
  : 'docs/data/golden2/samples'
const TOL = 1e-5

interface Sample {
  template: string
  ok: boolean
  bdata: Record<string, unknown>
  buildings?: Record<string, { bdata: Record<string, unknown> }>
  calls: Record<string, { count: number; records: Rec[] }>
}

interface Rec {
  stack?: string[]
  ret: number[][]
  /** Q39：调用时刻的 bData 快照（golden2 起才有） */
  bdata?: Record<string, unknown>
  args?: unknown[]
}

interface Row {
  template: string
  instance: string
  rs: number
  n: number
  ptsGolden: number
  ptsMine: number
  errY: number
  errZ: number
  errX: number
  err: number
  where: string
  ok: boolean
}

const pad = (s: string | number, w: number, left = false) =>
  left ? String(s).padStart(w) : String(s).padEnd(w)

const f6 = (v: number) => v.toFixed(6)

function instanceOf(rec: Rec): string {
  const s = rec.stack?.[0] ?? ''
  const i = s.lastIndexOf('#')
  return i >= 0 ? s.slice(i + 1) : '?'
}

function main(): void {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()
  const seen = new Set<string>()
  const rows: Row[] = []

  for (const f of files) {
    const doc = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Sample
    if (!doc.ok) continue
    const call = doc.calls['dataPurlin.getPurlinPos']
    if (!call) continue

    for (const rec of call.records) {
      const inst = instanceOf(rec)
      const key = `${doc.template}|${inst}|${JSON.stringify(rec.ret)}`
      if (seen.has(key)) continue
      seen.add(key)

      // 优先级：调用时刻快照（golden2）> 实例快照（buildings）> 根对象
      const raw = rec.bdata ?? doc.buildings?.[inst]?.bdata ?? doc.bdata
      const b: BData = normalizeBData(raw)
      const g = rec.ret
      const mine = getPurlinPos(b)

      let errY = 0
      let errZ = 0
      let errX = 0
      let worst = 0
      let where = ''
      const m = Math.min(g.length, mine.length)
      for (let i = 0; i < m; i++) {
        const dy = Math.abs(g[i][1] - mine[i].y)
        const dz = Math.abs(g[i][2] - mine[i].z)
        const dx = Math.abs(g[i][0] - mine[i].x)
        errY = Math.max(errY, dy)
        errZ = Math.max(errZ, dz)
        errX = Math.max(errX, dx)
        for (const [k, v] of [
          ['y', dy],
          ['z', dz],
          ['x', dx],
        ] as const) {
          if (v > worst) {
            worst = v
            where = `${k}@${i}`
          }
        }
      }

      const structOk = g.length === mine.length
      rows.push({
        template: doc.template,
        instance: inst,
        rs: b.roof_style,
        n: purlinStepCount(b),
        ptsGolden: g.length,
        ptsMine: mine.length,
        errY,
        errZ,
        errX,
        err: structOk ? worst : Number.POSITIVE_INFINITY,
        where: structOk ? where : `点数 TS ${mine.length} ≠ 黄金 ${g.length}`,
        ok: structOk && worst <= TOL,
      })
    }
  }

  console.log('')
  console.log(
    [
      pad('template', 22),
      pad('instance', 18),
      pad('rs', 3, true),
      pad('n', 3, true),
      pad('pts', 7, true),
      pad('Δy', 10, true),
      pad('Δz', 10, true),
      pad('Δx', 10, true),
      '位置',
    ].join(' '),
  )
  for (const r of rows) {
    const pts = r.ptsGolden === r.ptsMine ? String(r.ptsGolden) : `${r.ptsGolden}/${r.ptsMine}`
    console.log(
      [
        pad(r.template.slice(0, 22), 22),
        pad(r.instance.slice(-18), 18),
        pad(r.rs, 3, true),
        pad(r.n, 3, true),
        pad(pts, 7, true),
        pad(Number.isFinite(r.errY) ? f6(r.errY) : '-', 10, true),
        pad(Number.isFinite(r.errZ) ? f6(r.errZ) : '-', 10, true),
        pad(Number.isFinite(r.errX) ? f6(r.errX) : '-', 10, true),
        r.ok ? '✓' : r.where,
      ].join(' '),
    )
  }

  const bad = rows.filter((r) => !r.ok)
  const pass = rows.length - bad.length
  console.log('')
  console.log(`通过 ${pass} / ${rows.length}  (${((100 * pass) / Math.max(1, rows.length)).toFixed(1)}%)`)

  const groups = new Map<string, [number, number]>()
  for (const r of rows) {
    const k = `roof_style=${r.rs}`
    const g = groups.get(k) ?? [0, 0]
    if (r.ok) g[0]++
    else g[1]++
    groups.set(k, g)
  }
  console.log('')
  for (const [k, [a, c]] of [...groups].sort()) {
    console.log(`  ${pad(k, 16)} ${pad(a, 2, true)}/${pad(a + c, 2, true)}`)
  }

  if (bad.length) {
    console.log('')
    console.log('--- 失败明细 ---')
    for (const r of bad.slice(0, 20)) {
      console.log(
        `  ${pad(r.template.slice(0, 20), 20)} ${pad(r.instance.slice(-16), 16)} ` +
          `rs=${r.rs} n=${r.n} ${r.where} max=${r.err.toExponential(2)}`,
      )
    }
  }
}

main()
