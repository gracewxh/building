/**
 * 屋脊（getRidgeData）规律检查。
 *
 * 目标：把 6 类脊件的关键量拆成「剖面 / 檩位 / 瓦尺寸」的函数。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'

const DIR = process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'
const only = process.argv[2]

interface Row {
  tpl: string
  type: string
  rs: string
  dk: number
  o: any
}

const rows: Row[] = []
for (const f of readdirSync(DIR).sort()) {
  if (only && !f.includes(only)) continue
  const s = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  const call = s.calls?.['dataRidge.getRidgeData']
  if (!call) continue
  for (const rec of call.records) {
    const b = normalizeBData(rec.bdata ?? s.bdata)
    for (const it of rec.ret ?? []) {
      rows.push({ tpl: f.replace('.json', ''), type: it.type, rs: String(b.roof_style), dk: b.DK, o: it })
    }
  }
}

/** 按类型分组统计 */
const groups = new Map<string, Row[]>()
for (const r of rows) {
  const a = groups.get(r.type) ?? []
  a.push(r)
  groups.set(r.type, a)
}

for (const [type, list] of groups) {
  console.log(`\n===== ${type}  ${list.length} 件`)
  const keys = new Set<string>()
  for (const r of list) for (const k of Object.keys(r.o)) keys.add(k)
  for (const k of keys) {
    if (k === 'type') continue
    const vals = list.map((r) => r.o[k])
    const nums = vals.filter((v) => typeof v === 'number')
    if (nums.length === vals.length) {
      // 数值：看是否恒定 / 与 DK 成比例
      const dks = list.map((r) => r.dk)
      const perDk = vals.map((v: number, i) => v / dks[i])
      const uniq = (a: number[]) => new Set(a.map((x) => x.toFixed(4))).size
      if (uniq(vals) === 1) console.log(`  ${k}: 恒 = ${vals[0]}`)
      else if (uniq(perDk) === 1) console.log(`  ${k}: = ${perDk[0].toFixed(4)}·DK`)
      else if (uniq(perDk) <= 3) console.log(`  ${k}: ≈ ${[...new Set(perDk.map((x) => x.toFixed(3)))].join('/')}·DK`)
      else console.log(`  ${k}: 变 [${Math.min(...nums).toFixed(3)}, ${Math.max(...nums).toFixed(3)}]`)
    } else if (vals.every((v) => Array.isArray(v))) {
      const lens = [...new Set(vals.map((v: any[]) => v.length))]
      console.log(`  ${k}: 数组 长度 {${lens.join(',')}}`)
    } else {
      const u = [...new Set(vals.map((v) => JSON.stringify(v)))]
      console.log(`  ${k}: {${u.slice(0, 4).join(', ')}${u.length > 4 ? ` …${u.length} 种` : ''}}`)
    }
  }
}
