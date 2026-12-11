/**
 * verify-balcony.ts — 平坐栏杆数据层对账（`dataBalcony.getBalconyRailingData`）
 *
 * 用法：`npm run diff:balcony`
 *
 * 覆盖范围：golden2 里只有两组样本真正调用过这个函数
 *   · 楼阁示例-B.平坐  1 次 / 12 副栏杆
 *   · 楼阁示例-塔      3 次（三层平坐）
 * 其余 28 个模板的 `use_balcony_railing` 为 false，源码根本不做栏杆，无从对账。
 *
 * 判据：1e-5（全部是直接四则运算，没有采样量化）。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getRailingData, type RailingRun } from '../../src/core/spec/balcony'

const SAMPLE_DIR = 'docs/data/golden2/samples'
const TOL = 1e-5

function instOf(stack: string[]): string {
  const s = stack[0] ?? ''
  const i = s.lastIndexOf('#')
  return i >= 0 ? s.slice(i + 1) : s
}

const KEYS3 = ['x', 'y', 'z'] as const

function numDiff(a: number | undefined, b: number | undefined): number {
  if (a == null || b == null) return a == null && b == null ? 0 : Infinity
  return Math.abs(a - b)
}

function arrDiff(a: number[] | undefined, b: number[] | undefined): number {
  if (!a || !b) return a == b ? 0 : Infinity
  if (a.length !== b.length) return Infinity
  let m = 0
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]))
  return m
}

function runDiff(mine: RailingRun, gold: any): { max: number; where: string } {
  let max = 0
  let where = ''
  const take = (d: number, tag: string) => {
    if (d > max) {
      max = d
      where = tag
    }
  }
  if (mine.id !== gold.id) return { max: Infinity, where: `id ${mine.id}≠${gold.id}` }
  take(arrDiff(mine.location, gold.location), 'location')
  take(Math.abs(mine.rotation[2] - gold.rotation[2]), 'rotZ')
  take(Math.abs(mine.length - gold.length), 'length')
  if (mine.sectionCount !== gold.sectionCount) return { max: Infinity, where: `sectionCount ${mine.sectionCount}≠${gold.sectionCount}` }

  const gp = gold.parts as any[]
  if (mine.parts.length !== gp.length) return { max: Infinity, where: `parts ${mine.parts.length}≠${gp.length}` }
  mine.parts.forEach((p: any, i) => {
    const g = gp[i]
    if (p.type !== g.type) {
      max = Infinity
      where = `part[${i}] type ${p.type}≠${g.type}`
      return
    }
    take(arrDiff(p.dim, g.dim), `part[${i}].${p.type}.dim`)
    take(arrDiff(p.loc, g.loc), `part[${i}].${p.type}.loc`)
    take(arrDiff(p.locFirst, g.locFirst), `part[${i}].${p.type}.locFirst`)
    take(numDiff(p.vaseH, g.vaseH), `part[${i}].${p.type}.vaseH`)
    take(numDiff(p.offsetX, g.offsetX), `part[${i}].${p.type}.offsetX`)
    if (p.count != null && g.count != null && p.count !== g.count) {
      max = Infinity
      where = `part[${i}].${p.type}.count ${p.count}≠${g.count}`
    }
  })
  return { max, where }
}

function main() {
  const files = readdirSync(SAMPLE_DIR).filter((f) => f.endsWith('.json'))
  let pass = 0
  let fail = 0
  let totalRuns = 0
  const fails: string[] = []

  for (const f of files) {
    const doc = JSON.parse(readFileSync(join(SAMPLE_DIR, f), 'utf8'))
    const c = doc.calls?.['dataBalcony.getBalconyRailingData']
    if (!c) continue
    for (const rec of c.records) {
      const inst = instOf(rec.stack ?? [])
      const raw = doc.buildings?.[inst]?.bdata ?? doc.bdata
      if (!raw) continue
      const b = normalizeBData(raw)
      const gold = (rec.ret ?? []) as any[]
      const mine = getRailingData(b)
      totalRuns += mine.length
      if (mine.length !== gold.length) {
        fail++
        fails.push(`${f} ${inst}: 副数 ${mine.length}≠${gold.length}`)
        continue
      }
      let worst = 0
      let where = ''
      for (let i = 0; i < mine.length; i++) {
        const d = runDiff(mine[i], gold[i])
        if (d.max > worst) {
          worst = d.max
          where = `${mine[i].id} ${d.where}`
        }
      }
      if (worst <= TOL) pass++
      else {
        fail++
        fails.push(`${f} ${inst}: maxΔ ${worst.toExponential(2)} @ ${where}`)
      }
    }
  }

  console.log(`\n平坐栏杆：通过 ${pass} / ${pass + fail}  副数合计 ${totalRuns}`)
  for (const s of fails.slice(0, 12)) console.log('  ✗', s)
  if (fail === 0) console.log('  全部 1e-5 内命中')
  process.exitCode = fail === 0 ? 0 : 1
}

main()
