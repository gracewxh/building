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
const COVERED: WangbanType[] = [
  'wangban_fb',
  'wangban_lr',
  'wangban_tympanum',
  'wangban_flywang',
  'wangban_corner_rafter',
  'wangban_corner_flyrafter',
  'wangban_juanpeng',
  'bofeng',
  'xiangyanban',
  'shanwall',
]
/** 点列类：没有盒体字段，单独比点列 */
const CORNER: string[] = ['wangban_corner_rafter', 'wangban_corner_flyrafter']
const STRICT = 1e-5
const GEOM_POS = 0.05
const GEOM_ROT = 0.01

interface GoldenBisect {
  pStart?: number[]
  pCut?: number[]
  pEnd?: number[]
  clear_outer?: boolean
  clear_inner?: boolean
}

interface GoldenItem {
  type: string
  location: number[]
  origin?: number[]
  cr_ends?: number[][]
  cr_start_points?: number[][]
  cr_rotations?: number[][]
  cfr_heads?: number[][]
  cfr_locations?: number[][]
  cfr_rotations?: number[][]
  yan_rotation?: number[]
  rotation?: number[]
  dimensions?: number[]
  extend_hyp?: number
  origin_offset?: number[]
  mirror_axis?: boolean[]
  mirror_bisect?: boolean[]
  mirror_merge?: boolean
  bisect?: GoldenBisect | null
}

interface Rec {
  bdata: Record<string, unknown>
  args: [unknown, Array<[number, number, number]>, unknown[], unknown[]?]
  ret: GoldenItem[]
}

interface Sample {
  template: string
  bdata: Record<string, unknown>
  calls?: Record<string, { count: number; records: Rec[] }>
}

/** golden 的翼角快照是 snake_case，转成数据层的 camelCase 字段 */
function normCorner(list: unknown[]) {
  return list.map((raw) => {
    const x = raw as Record<string, unknown>
    const arr = (v: unknown, fb: unknown) => (Array.isArray(v) ? v : fb)
    return {
      type: x.type as string,
      location: x.location as number[],
      rotation: (x.rotation as number[]) ?? [0, 0, 0],
      dimensions: (x.dimensions as number[]) ?? [0, 0, 0],
      mirror_axis: arr(x.mirror_axis, [false, false, false]),
      mirror_bisect: arr(x.mirror_bisect, [false, false, false]),
      array: null,
      bisect: null,
      layer: 0,
      startPoint: x.start_point,
      endPoint: x.end_point,
      vectors: x.vectors,
      curve_points: x.curve_points,
      diagonal_axis: x.diagonal_axis,
      diagonal_bisect: x.diagonal_bisect,
      diagonal_rotation: x.diagonal_rotation,
      diagonal_location: x.diagonal_location,
    }
  })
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
  /** bisect：件数命中 / 三点最大偏差 / clear 标志命中 */
  const bisectStat = { both: 0, hasMineOnly: 0, hasGoldOnly: 0, noBoth: 0, worst: 0, worstName: '', clearBad: 0, clearBadName: '' }
  const mirrorBad: string[] = []
  const fieldStat = new Map<string, number[]>()
  /** 翼角点列残差：最大偏差（m） */
  const ptStat: Record<string, number> = {}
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
      const mine = getWangbanData(b, prof, rec.args[2] as never, normCorner(rec.args[3] ?? []) as never)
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
          const dLoc = gi.location ? dist(gi.location, mi.location as unknown as number[]) : 0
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
          // ---- bisect / mirror 字段 ----
          const gb = gi.bisect
          const mb = mi.bisect
          if (gb && mb) {
            bisectStat.both++
            const dB = Math.max(
              dist(gb.pStart ?? [0, 0, 0], mb.pStart as unknown as number[]),
              dist(gb.pCut ?? [0, 0, 0], mb.pCut as unknown as number[]),
              dist(gb.pEnd ?? [0, 0, 0], mb.pEnd as unknown as number[]),
            )
            if (dB > bisectStat.worst) {
              bisectStat.worst = dB
              bisectStat.worstName = `${where} ${t}`
            }
            if ((gb.clear_outer ?? false) !== mb.clearOuter || (gb.clear_inner ?? false) !== mb.clearInner) {
              bisectStat.clearBad++
              bisectStat.clearBadName = `${where} ${t}`
            }
          } else if (gb && !mb) {
            bisectStat.hasGoldOnly++
          } else if (!gb && mb) {
            bisectStat.hasMineOnly++
          } else {
            bisectStat.noBoth++
          }
          const gma = gi.mirror_axis ?? []
          const gmb = gi.mirror_bisect ?? []
          if (gma.length === 3 && gma.some((v, k) => v !== mi.mirrorAxis[k])) mirrorBad.push(`${where} ${t} axis`)
          if (gmb.length === 3 && gmb.some((v, k) => v !== mi.mirrorBisect[k])) mirrorBad.push(`${where} ${t} bisectAxis`)
          if (gi.mirror_merge !== undefined && gi.mirror_merge !== null && gi.mirror_merge !== mi.mirrorMerge)
            mirrorBad.push(`${where} ${t} merge`)

          if (t === 'xiangyanban' || t === 'shanwall') {
            const g = gi as unknown as {
              verts?: number[][]
              xyb_width?: number
              shanqiang_width?: number
              tile_base?: number
              bottom?: { height: number; length: number; width: number; location: number[] }
            }
            const gv = g.verts ?? []
            const mv = (mi.verts ?? []) as unknown as number[][]
            let e = gv.length === mv.length ? 0 : Infinity
            let at = 0
            if (gv.length === mv.length) {
              for (let i = 0; i < gv.length; i++)
                for (let k = 0; k < 3; k++) {
                  const d = Math.abs(gv[i][k] - mv[i][k])
                  if (d > e) {
                    e = d
                    at = i
                  }
                }
            }
            e = Math.max(
              e,
              Math.abs((g.xyb_width ?? 0) - (mi.xybWidth ?? 0)),
              Math.abs((g.shanqiang_width ?? 0) - (mi.shanqiangWidth ?? 0)),
              Math.abs((g.tile_base ?? 0) - (mi.tileBase ?? 0)),
            )
            if (g.bottom && mi.bottom) {
              e = Math.max(
                e,
                Math.abs(g.bottom.height - mi.bottom.height),
                Math.abs(g.bottom.length - mi.bottom.length),
                Math.abs(g.bottom.width - mi.bottom.width),
                dist(g.bottom.location, mi.bottom.location as unknown as number[]),
              )
            }
            const key = `${t}.verts`
            const pkey = `${key}@`
            if (e > (ptStat[key] ?? 0)) {
              ptStat[key] = e
              ptStat[pkey] = `${where} 点#${at} (mine ${mv.length} / gold ${gv.length})` as unknown as number
            }
            if (e > GEOM_POS) rows.push({ template: where, where: `${t} 轮廓`, err: e, rotErr: 0 })
            continue
          }

          if (t === 'bofeng') {
            const g = gi as unknown as {
              ridgeCurveVerts?: number[][]
              bofengHeight?: number
              bofengExt?: number
              bofengWidth?: number
            }
            const gv = g.ridgeCurveVerts ?? []
            const mv = (mi.ridgeCurveVerts ?? []) as unknown as number[][]
            let e = gv.length === mv.length ? 0 : Infinity
            let at = 0
            if (gv.length === mv.length) {
              for (let i = 0; i < gv.length; i++)
                for (let k = 0; k < 3; k++) {
                  const d = Math.abs(gv[i][k] - mv[i][k])
                  if (d > e) {
                    e = d
                    at = i
                  }
                }
            }
            const e2 = Math.max(
              e,
              Math.abs((g.bofengHeight ?? 0) - (mi.bofengHeight ?? 0)),
              Math.abs((g.bofengExt ?? 0) - (mi.bofengExt ?? 0)),
              Math.abs((g.bofengWidth ?? 0) - (mi.bofengWidth ?? 0)),
            )
            const key = `${t}.ridgeCurveVerts`
            const pkey = `${key}@`
            const prev = (ptStat[pkey] as unknown as string) ?? ''
            if (e2 > (ptStat[key] ?? 0)) {
              ptStat[key] = e2
              ptStat[pkey] = `${where} 点#${at} (mine ${mv.length} / gold ${gv.length})` as unknown as number
            } else if (!prev) {
              ptStat[key] = ptStat[key] ?? 0
              ptStat[pkey] = `${where} (mine ${mv.length} / gold ${gv.length})` as unknown as number
            }
            if (e2 > GEOM_POS) rows.push({ template: where, where: `${t} 点列`, err: e2, rotErr: 0 })
            continue
          }

          if (t === 'wangban_juanpeng') {
            const g = gi as unknown as {
              curve_points?: number[][]
              curve_height?: number
              curve_width?: number
              curve_resolution?: number
            }
            const ptMax = (a?: number[][], m?: number[][]) => {
              if (!a || !m) return a?.length === m?.length ? 0 : Infinity
              if (a.length !== m.length) return Infinity
              let mx = 0
              for (let i = 0; i < a.length; i++)
                for (let k = 0; k < 3; k++) mx = Math.max(mx, Math.abs(a[i][k] - m[i][k]))
              return mx
            }
            const e = Math.max(
              dLoc,
              ptMax(g.curve_points, mi.curvePoints as unknown as number[][]),
              Math.abs((g.curve_height ?? 0) - (mi.curveHeight ?? 0)),
              Math.abs((g.curve_width ?? 0) - (mi.curveWidth ?? 0)),
              Math.abs((g.curve_resolution ?? 0) - (mi.curveResolution ?? 0)),
            )
            const key = `${t}.curve_points`
            if (e > (ptStat[key] ?? 0)) {
              ptStat[key] = e
              ptStat[`${key}@`] = `${where} (mine ${mi.curvePoints?.length} / gold ${g.curve_points?.length})` as unknown as number
            }
            if (e > GEOM_POS) rows.push({ template: where, where: `${t} 点列`, err: e, rotErr: 0 })
            continue
          }

          if (CORNER.includes(t as string)) {
            const ptMax = (g?: number[][], m?: number[][]) => {
              if (!g || !m || g.length !== m.length) return g?.length === m?.length ? 0 : Infinity
              let mx = 0
              for (let i = 0; i < g.length; i++)
                for (let k = 0; k < 3; k++) mx = Math.max(mx, Math.abs(g[i][k] - m[i][k]))
              return mx
            }
            const pairs2: Array<[string, number[][], number[][]]> = [
              ['cr_ends', gi.cr_ends ?? [], mi.crEnds ?? []],
              ['cr_start_points', gi.cr_start_points ?? [], mi.crStartPoints ?? []],
              ['cr_rotations', gi.cr_rotations ?? [], mi.crRotations ?? []],
              ['cfr_heads', gi.cfr_heads ?? [], mi.cfrHeads ?? []],
              ['cfr_locations', gi.cfr_locations ?? [], mi.cfrLocations ?? []],
              ['cfr_rotations', gi.cfr_rotations ?? [], mi.cfrRotations ?? []],
            ]
            for (const [k, g2, m2] of pairs2) {
              if (!g2.length && !m2.length) continue
              const key = `${t}.${k}`
              const e2 = ptMax(g2, m2)
              if (e2 > (ptStat[key] ?? 0)) {
                ptStat[key] = e2
                ptStat[`${key}@`] = `${where} (mine ${m2.length} / gold ${g2.length})` as unknown as number
              }
            }
            const dOrigin = gi.origin ? dist(gi.origin, (mi.origin ?? mi.location) as unknown as number[]) : 0
            const dYan = gi.yan_rotation ? dist(gi.yan_rotation, (mi.yanRotation ?? [0, 0, 0]) as unknown as number[]) : 0
            if (dLoc > GEOM_POS || dOrigin > GEOM_POS || dYan > 1e-3) {
              rows.push({ template: where, where: `${t} 点列`, err: Math.max(dLoc, dOrigin, dYan), rotErr: 0 })
            }
            continue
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

  console.log('')
  console.log('--- 翼角点列（最大偏差 m）---')
  for (const [k, v] of Object.entries(ptStat).sort()) {
    if (k.endsWith('@')) continue
    const at = ptStat[`${k}@`]
    console.log(`  ${pad(k, 38)} ${v.toExponential(2)}  ${at ? String(at) : ''}`)
  }

  console.log('')
  console.log('--- bisect（45° 剪裁）---')
  console.log(
    `  两边都有 ${bisectStat.both} | 只有黄金 ${bisectStat.hasGoldOnly} | 只有 TS ${bisectStat.hasMineOnly} | 两边都无 ${bisectStat.noBoth}`,
  )
  console.log(
    `  三点最大偏差 ${bisectStat.worst.toFixed(4)} m ${bisectStat.worst ? '(' + bisectStat.worstName + ')' : ''}`,
  )
  console.log(`  clear 标志不符 ${bisectStat.clearBad} ${bisectStat.clearBad ? '(' + bisectStat.clearBadName + ')' : ''}`)
  console.log(`  镜像字段不符 ${mirrorBad.length}${mirrorBad.length ? '  ' + mirrorBad.slice(0, 4).join(' / ') : ''}`)

  const geomOk = rows.filter((r) => !Number.isNaN(r.err))
  console.log('')
  console.log(`几何未通过 ${geomOk.length} 件（>0.05 m 或 >0.01 rad）`)
  for (const r of geomOk.slice(0, 15)) {
    console.log(`  ${pad(r.template.slice(0, 26), 26)} ${pad(r.where, 22)} pos ${r.err.toFixed(3)} rot ${r.rotErr.toFixed(4)}`)
  }
}

main()
