/**
 * verify-wangban.ts — 用 TS 数据层复算 `getWangbanData`，与黄金库逐件差分
 *
 * 用法：npm run diff:wangban
 *
 * 判据分两级（望板盒体有端头斜切近似，1e-5 不现实）：
 *  · 严格：|Δ| ≤ 1e-5 —— 位置/旋转/尺寸全部字段
 *  · 几何：|Δlocation| ≤ 0.05 m、|Δdimensions| ≤ 0.05 m、|Δrotation| ≤ 0.01 rad
 *
 * 配对：同一 record 内按 `type` 分组；件数相同按序配对，不同按最近邻配对。
 * 目前只比已闭合的四类（fb / lr / tympanum / flywang），其余类型只统计件数。
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData, type BData } from '../../src/core/spec/bdata'
import { getWangbanData, type WangbanItem, type WangbanType } from '../../src/core/spec/wangban'

const DIR = process.env.GOLDEN_DIR ?? 'docs/data/golden-wangban'
const COVERED: WangbanType[] = ['wangban_fb', 'wangban_lr', 'wangban_tympanum', 'wangban_flywang']
const STRICT = 1e-5
const GEOM_POS = 0.05
const GEOM_ROT = 0.01

interface GoldenItem {
  type: string
  location: number[]
  rotation?: number[]
  dimensions?: number[]
  extend_hyp?: number
  origin_offset?: number[]
  mirror_axis?: boolean[]
  mirror_merge?: boolean
}

interface Rec {
  bdata: Record<string, unknown>
  args: [unknown, Array<[number, number, number]>, unknown[]]
  ret: GoldenItem[]
}

interface Sample {
  template: string
  bdata: Record<string, unknown>
  calls?: Record<string, { count: number; records: Rec[] }>
}

const pad = (s: string | number, w: number, left = false) =>
  left ? String(s).padStart(w) : String(s).padEnd(w)

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** 把黄金件与 TS 件按类型配对 */
function pairByType(gold: GoldenItem[], mine: WangbanItem[], type: string) {
  const g = gold.filter((x) => x.type === type)
  const m = mine.filter((x) => x.type === type)
  const pairs: Array<[GoldenItem, WangbanItem]> = []
  if (g.length === m.length) {
    g.forEach((x, i) => pairs.push([x, m[i]]))
  } else {
    // 最近邻配对（多余的件不计入字段统计，只记件数差）
    const used = new Set<number>()
    for (const x of g) {
      let best = -1
      let bd = Infinity
      m.forEach((y, i) => {
        if (used.has(i)) return
        const d = dist(x.location, y.location as unknown as number[])
        if (d < bd) {
          bd = d
          best = i
        }
      })
      if (best >= 0) {
        used.add(best)
        pairs.push([x, m[best]])
      }
    }
  }
  return { pairs, gCount: g.length, mCount: m.length }
}

function main() {
  const files = readdirSync(join(DIR, 'samples')).filter((f) => f.endsWith('.json'))
  const typeStat = new Map<string, [number, number]>()
  const fieldStat = new Map<string, number[]>()
  const missingStat = new Map<string, number>()
  const rows: Array<{ template: string; where: string; err: number; rotErr: number }> = []
  const worst: Array<{ name: string; loc: number; dim: number; ext: number }> = []

  for (const f of files) {
    const s = JSON.parse(readFileSync(join(DIR, 'samples', f), 'utf8')) as Sample
    const call = s.calls?.['dataWangban.getWangbanData']
    if (!call) continue
    for (const [ri, rec] of call.records.entries()) {
      const b: BData = normalizeBData(rec.bdata ?? s.bdata)
      // 黄金记录里剖面是 [x,y,z] 数组，转成 Vec3
      const prof = (rec.args[1] ?? []).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
      const mine = getWangbanData(b, prof, rec.args[2] as never)
      const where = `${s.template}#${ri}`

      // 未实现类型只统计件数
      for (const x of rec.ret) {
        if (COVERED.includes(x.type as WangbanType)) continue
        missingStat.set(x.type, (missingStat.get(x.type) ?? 0) + 1)
      }

      for (const t of COVERED) {
        const { pairs, gCount, mCount } = pairByType(rec.ret, mine, t)
        const ok = gCount === mCount && pairs.length === gCount
        const st = typeStat.get(t) ?? [0, 0]
        typeStat.set(t, [st[0] + (ok ? pairs.length : 0), st[1] + Math.max(gCount, mCount)])
        if (!ok) {
          rows.push({ template: where, where: `${t} 件数 ${mCount}≠${gCount}`, err: NaN, rotErr: NaN })
        }

        for (const [gi, mi] of pairs) {
          const dLoc = dist(gi.location, mi.location as unknown as number[])
          const dDim = gi.dimensions ? dist(gi.dimensions, mi.dimensions as unknown as number[]) : 0
          // 旋转按 2π 归一（pyd 的 lr 用 +π，TS 用 −π，是同一个姿态）
          const dRot = gi.rotation
            ? Math.max(
                ...gi.rotation.map((v, k) => {
                  let d = Math.abs(v - (mi.rotation as number[])[k]) % (2 * Math.PI)
                  if (d > Math.PI) d = 2 * Math.PI - d
                  return d
                }),
              )
            : 0
          const dExt = Math.abs((gi.extend_hyp ?? 0) - mi.extendHyp)
          const dOo = gi.origin_offset
            ? dist(gi.origin_offset, mi.originOffset as unknown as number[])
            : 0
          for (const [k, v] of Object.entries({ location: dLoc, dimensions: dDim, rotation: dRot, extendHyp: dExt, originOffset: dOo })) {
            const arr = fieldStat.get(k) ?? []
            arr.push(v)
            fieldStat.set(k, arr)
          }
          const err = Math.max(dLoc, dDim, dExt, dOo)
          if (err > GEOM_POS || dRot > GEOM_ROT) {
            rows.push({ template: where, where: `${t}`, err, rotErr: dRot })
          }
          worst.push({ name: `${where} ${t}`, loc: dLoc, dim: dDim, ext: dExt })
        }
      }
    }
  }

  const pct = (arr: number[], f: (v: number) => boolean) =>
    ((100 * arr.filter(f).length) / Math.max(1, arr.length)).toFixed(1)

  console.log('')
  console.log('--- 件数 ---')
  for (const [t, [a, c]] of [...typeStat].sort()) {
    console.log(`  ${pad(t, 18)} ${pad(a, 3, true)}/${pad(c, 3, true)}  ${pad(((100 * a) / Math.max(1, c)).toFixed(1) + '%', 6, true)}`)
  }

  console.log('')
  console.log('--- 字段（逐件）---')
  for (const k of ['location', 'dimensions', 'rotation', 'extendHyp', 'originOffset']) {
    const arr = (fieldStat.get(k) ?? []).sort((x, y) => x - y)
    if (!arr.length) continue
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length
    const p95 = arr[Math.floor(arr.length * 0.95)]
    console.log(
      `  ${pad(k, 14)} mean ${mean.toExponential(2)}  p95 ${p95.toExponential(2)}  ` +
        `max ${arr[arr.length - 1].toExponential(2)}  ` +
        `≤1e-5 ${pad(pct(arr, (v) => v <= STRICT) + '%', 6, true)}`,
    )
  }

  if (missingStat.size) {
    console.log('')
    console.log('--- 未实现类型（不计入判定）---')
    for (const [t, n] of [...missingStat].sort()) console.log(`  ${pad(t, 24)} ${n} 件`)
  }

  console.log('')
  console.log('--- 残差最大的 6 件 ---')
  for (const w of worst.sort((a, b) => Math.max(b.loc, b.dim) - Math.max(a.loc, a.dim)).slice(0, 6)) {
    console.log(`  ${pad(w.name.slice(0, 44), 44)} loc ${w.loc.toFixed(4)}  dim ${w.dim.toFixed(4)}  ext ${w.ext.toFixed(4)}`)
  }

  const geomOk = rows.filter((r) => !Number.isNaN(r.err))
  console.log('')
  console.log(`几何未通过 ${geomOk.length} 件（>0.05 m 或 >0.01 rad）`)
  for (const r of geomOk.slice(0, 15)) {
    console.log(`  ${pad(r.template.slice(0, 26), 26)} ${pad(r.where, 22)} pos ${r.err.toFixed(3)} rot ${r.rotErr.toFixed(4)}`)
  }
}

main()
