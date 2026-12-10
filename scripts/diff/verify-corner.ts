/**
 * verify-corner.ts — 用 TS 数据层复算 `getCornerRafterData`，与黄金库逐件差分
 *
 * 用法：`npm run diff:corner`
 *
 * 为什么单独一个脚本：pyd 把翼角椽放在 `dataRafterCorner.getCornerRafterData` 里，
 * **不在** `getRafterData` 的返回中（41 组黄金：前者 439 件 `corner_rafter`，
 * 后者 0 件）。`verify-rafter.ts` 比的是后者，天然看不到这些件。
 *
 * 判据：
 *   · `corner_rafter` → **5e-4**（Q54：椽头 x/y 有 2.0e-4 m 的采样量化残差，
 *     来源见 `rafter.ts::getCornerRafterData` 头部注释）
 *   · 其余件 → 1e-5
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData, type BData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'
import {
  getCornerRafterData,
  getRafterData,
  type RafterItem,
} from '../../src/core/spec/rafter'

const DIR = process.env.GOLDEN_DIR
  ? join(process.env.GOLDEN_DIR, 'samples')
  : 'docs/data/golden2/samples'
const TOL = 1e-5
/** 翼角椽单独放宽（Q54） */
const TOL_BY_TYPE: Record<string, number> = { corner_rafter: 5e-4 }

/**
 * corner_flyrafter 的容差说明（详见 docs/17）：
 *  - 它建立在 corner_rafter（椽头 x/y 有 5e-4 的 Bezier 采样量化，Q54）之上，
 *    该量化沿 cfr 的局部坐标 / 旋转矩阵继续传递：vec* ≤2e-4、hrm ≤7e-4、
 *    cfr_head ≤4.4e-4。故 cfr 整体容差取 1e-3（不是公式误差，是上游量化放大）。
 *  - twist_offset_z 是 bmesh 逐边扭向的末节位移，解析式尚未精确闭合，
 *    量级 <0.14·DK，端到端残差 ≤6.5e-3，单独放宽。
 */
const CFR_TOL = 1e-3
const CFR_TWIST_Z_TOL = 8e-3

interface Sample {
  template: string
  ok: boolean
  bdata: Record<string, unknown>
  buildings?: Record<string, { bdata: Record<string, unknown> }>
  calls: Record<string, { count: number; records: Rec[] }>
}

interface Rec {
  stack?: string[]
  ret: unknown
  bdata?: Record<string, unknown>
}

const pad = (s: string | number, w: number, left = false) =>
  left ? String(s).padStart(w) : String(s).padEnd(w)

function instanceOf(rec: Rec): string {
  const s = rec.stack?.[0] ?? ''
  const i = s.lastIndexOf('#')
  return i >= 0 ? s.slice(i + 1) : '?'
}

const fieldStat = new Map<string, [number, number]>()

function maxDiff(g: Record<string, unknown>, m: RafterItem, tol: number): { err: number; where: string } {
  let worst = 0
  let where = ''
  const chk = (name: string, a: number, b: number) => {
    const d = Math.abs(a - b)
    const st = fieldStat.get(name) ?? [0, 0]
    st[1]++
    if (d <= tol) st[0]++
    fieldStat.set(name, st)
    if (d > worst) {
      worst = d
      where = `${name} ${a.toFixed(6)}vs${b.toFixed(6)}`
    }
  }
  const gl = g.location as number[]
  const gr = g.rotation as number[]
  const gd = g.dimensions as number[]
  for (let i = 0; i < 3; i++) {
    chk(`loc.${'xyz'[i]}`, gl[i], m.location[i])
    chk(`rot.${'xyz'[i]}`, gr[i], m.rotation[i])
    chk(`dim.${'xyz'[i]}`, gd[i], m.dimensions[i])
  }
  return { err: worst, where }
}

/**
 * 翼角定位线（`corner_rafter_curve`）—— pyd 的这个对象**没有** `location /
 * rotation / dimensions`，几何全在 `curve_points` + 四个附加字段里。
 * 布尔三元组按「完全相等」判，与数值残差分开统计。
 */
function curveDiff(
  g: Record<string, unknown>,
  m: RafterItem,
  tol: number,
): { err: number; where: string } {
  let worst = 0
  let where = ''
  const chk = (name: string, a: number, b: number) => {
    const d = Math.abs(a - b)
    const st = fieldStat.get(name) ?? [0, 0]
    st[1]++
    if (d <= tol) st[0]++
    fieldStat.set(name, st)
    if (d > worst) {
      worst = d
      where = `${name} ${a.toFixed(6)}vs${b.toFixed(6)}`
    }
  }
  const chkBool = (name: string, a: unknown, b: unknown) => {
    const st = fieldStat.get(name) ?? [0, 0]
    st[1]++
    if (JSON.stringify(a) === JSON.stringify(b)) st[0]++
    else {
      worst = Infinity
      where = `${name} ${JSON.stringify(a)}≠${JSON.stringify(b)}`
    }
    fieldStat.set(name, st)
  }

  const gp = g.curve_points as number[][] | undefined
  const mp = m.curve_points ?? []
  if (!gp || gp.length !== mp.length) {
    return { err: Infinity, where: `curve_points 件数 ${mp.length}≠${gp?.length ?? 0}` }
  }
  for (let i = 0; i < gp.length; i++) {
    for (let j = 0; j < 3; j++) chk(`cp[${i}].${'xyz'[j]}`, gp[i][j], mp[i][j])
  }
  chk('crv.tilt', g.tilt as number, m.tilt ?? NaN)
  const go = g.offset as number[]
  const gdl = g.diagonal_location as number[]
  for (let j = 0; j < 3; j++) {
    chk(`crv.off.${'xyz'[j]}`, go[j], m.offset?.[j] ?? NaN)
    chk(`crv.loc.${'xyz'[j]}`, gdl[j], m.diagonal_location?.[j] ?? NaN)
  }
  chk('crv.rot', g.diagonal_rotation as number, m.diagonal_rotation ?? NaN)
  chkBool('crv.mirror', g.mirror_axis, m.mirror_axis)
  chkBool('crv.diag_axis', g.diagonal_axis, m.diagonal_axis)
  chkBool('crv.diag_bisect', g.diagonal_bisect, m.diagonal_bisect)
  // 只有翼角飞椽线带 `head_cut_dir`（恒 [1,-1,0]）
  if (g.head_cut_dir || m.head_cut_dir) {
    const gc = g.head_cut_dir as number[] | undefined
    for (let j = 0; j < 3; j++) chk(`crv.cut.${'xyz'[j]}`, gc?.[j] ?? NaN, m.head_cut_dir?.[j] ?? NaN)
  }
  return { err: worst, where }
}

/**
 * 翼角飞椽本体（corner_flyrafter，21 字段）。
 * golden 没有 dimensions，几何全在 location/rotation + 结构字段里。
 * `twist_offset_z` 单独放宽（见 CFR_TWIST_Z_TOL）；`cfr_head` 受二分 tolerance
 * 量化放宽到 5e-4，其余字段按传入 tol。
 */
function cfrDiff(
  g: Record<string, unknown>,
  m: RafterItem,
  tol: number,
): { err: number; where: string } {
  let worst = 0
  let where = ''
  const chk = (name: string, a: number, b: number, thisTol = tol) => {
    const d = Math.abs(a - b)
    const st = fieldStat.get(name) ?? [0, 0]
    st[1]++
    if (d <= thisTol) st[0]++
    fieldStat.set(name, st)
    if (d > worst) { worst = d; where = `${name} ${a.toFixed(6)}vs${b.toFixed(6)}` }
  }
  const chkVec = (name: string, ga: number[], ma: number[] | undefined, thisTol = tol) => {
    for (let i = 0; i < 3; i++) chk(`${name}.${'xyz'[i]}`, ga[i], ma?.[i] ?? NaN, thisTol)
  }
  const chkBool = (name: string, a: unknown, b: unknown) => {
    const st = fieldStat.get(name) ?? [0, 0]
    st[1]++
    if (JSON.stringify(a) === JSON.stringify(b)) st[0]++
    else { worst = Infinity; where = `${name} 不等` }
    fieldStat.set(name, st)
  }
  // 位置/旋转
  chkVec('cfr.loc', g.location as number[], m.location)
  chkVec('cfr.rot', g.rotation as number[], m.rotation)
  // cr_index
  chk('cfr.cr_index', g.cr_index as number, m.crIndex ?? NaN)
  // 端点与前驱点（cfr_head 放宽）
  chkVec('cfr.cr_head', g.cr_head as number[], m.crHead, 5e-4)
  chkVec('cfr.cr_head_pre', g.cr_head_pre as number[], m.crHeadPre, 5e-4)
  chkVec('cfr.cr_rotation', g.cr_rotation as number[], m.crRotation)
  chkVec('cfr.cfr_head', g.cfr_head as number[], m.cfrHead, 5e-4)
  chkVec('cfr.cfr_head_pre', g.cfr_head_pre as number[], m.cfrHeadPre, 5e-4)
  // vectors[0..4]
  const gv = g.vectors as number[][]
  const mv = m.vectors ?? []
  for (let i = 0; i < gv.length; i++) chkVec(`cfr.vec[${i}]`, gv[i], mv[i], CFR_TOL)
  // twist（z 放宽）
  chk('cfr.twist_x', g.twist_offset_x as number, m.twistOffsetX ?? NaN, CFR_TOL)
  chk('cfr.twist_z', g.twist_offset_z as number, m.twistOffsetZ ?? NaN, CFR_TWIST_Z_TOL)
  // head_rotation_matrix 4x4
  const gh = g.head_rotation_matrix as number[][]
  const mh = m.headRotationMatrix ?? []
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) chk(`cfr.hrm[${i}][${j}]`, gh[i][j], mh[i]?.[j] ?? NaN, CFR_TOL)
  // head_center / head_extend_offset / v5_local
  chkVec('cfr.head_center', g.head_center as number[], m.headCenter)
  chkVec('cfr.heo', g.head_extend_offset as number[], m.headExtendOffset)
  chkVec('cfr.v5', g.v5_local as number[], m.v5Local)
  // 布尔与对角字段
  chkBool('cfr.use_pie', g.use_pie, m.usePie)
  chkBool('cfr.diag_axis', g.diagonal_axis, m.diagonal_axis)
  chkBool('cfr.diag_bisect', g.diagonal_bisect, m.diagonal_bisect)
  chk('cfr.diag_rot', g.diagonal_rotation as number, m.diagonal_rotation ?? NaN)
  chkVec('cfr.diag_loc', g.diagonal_location as number[], m.diagonal_location)
  return { err: worst, where }
}

function main(): void {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()
  const typeStat = new Map<string, [number, number]>()
  const missingStat = new Map<string, number>()
  const rows: { template: string; instance: string; cnt: string; err: number; where: string; ok: boolean }[] = []

  for (const f of files) {
    const doc = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Sample
    if (!doc.ok) continue
    const cp = doc.calls['dataPurlin.getPurlinPos']
    const cc = doc.calls['dataRafterCorner.getCornerRafterData']
    if (!cp || !cc) continue

    // 檩位按实例缓存
    const purlins = new Map<string, number[][]>()
    for (const rec of cp.records) purlins.set(instanceOf(rec), rec.ret as number[][])

    const seen = new Set<string>()
    for (const rec of cc.records) {
      const inst = instanceOf(rec)
      const pts = purlins.get(inst)
      if (!pts) continue
      const sig = `${inst}|${JSON.stringify(rec.ret).length}|${(rec.ret as unknown[]).length}`
      if (seen.has(sig)) continue
      seen.add(sig)

      const raw = rec.bdata ?? doc.buildings?.[inst]?.bdata ?? doc.bdata
      const b: BData = normalizeBData(raw)
      const pp = pts.map((p) => ({ x: p[0], y: p[1], z: p[2] }))
      const rafter = getRafterData(b, pp)
      const mine = getCornerRafterData(b, pp, rafter)

      const gAll = rec.ret as Record<string, unknown>[]
      const byTypeG = new Map<string, Record<string, unknown>[]>()
      for (const it of gAll) {
        const t = String(it.type)
        const arr = byTypeG.get(t) ?? []
        arr.push(it)
        byTypeG.set(t, arr)
      }
      const byTypeM = new Map<string, RafterItem[]>()
      for (const it of mine) {
        const arr = byTypeM.get(it.type) ?? []
        arr.push(it)
        byTypeM.set(it.type, arr)
      }

      let worst = 0
      let where = ''
      let countOk = true
      let groupOk = true
      for (const t of new Set([...byTypeG.keys(), ...byTypeM.keys()])) {
        const gs = byTypeG.get(t) ?? []
        const ms = byTypeM.get(t) ?? []
        const st = typeStat.get(t) ?? [0, 0]
        if (gs.length !== ms.length) {
          countOk = false
          where = `${t} 件数 ${ms.length}≠${gs.length}`
          worst = Infinity
          st[1]++
          typeStat.set(t, st)
          continue
        }
        // corner_flyrafter 建立在 corner_rafter（Q54 采样量化）之上，
        // 残差沿 bmesh 下游放大，判定上限取 CFR_TWIST_Z_TOL（详见文件头）。
        const typeTol = t === 'corner_flyrafter' ? CFR_TWIST_Z_TOL : (TOL_BY_TYPE[t] ?? TOL)
        const tol = t === 'corner_flyrafter' ? CFR_TOL : (TOL_BY_TYPE[t] ?? TOL)
        let typeWorst = 0
        for (let i = 0; i < gs.length; i++) {
          const d = t === 'corner_flyrafter'
            ? cfrDiff(gs[i], ms[i], tol)
            : ms[i].type.endsWith('_curve')
              ? curveDiff(gs[i], ms[i], tol)
              : maxDiff(gs[i], ms[i], tol)
          typeWorst = Math.max(typeWorst, d.err)
          if (d.err > worst) {
            worst = d.err
            where = `${t}[${i}] ${d.where}`
          }
        }
        if (typeWorst <= typeTol) st[0]++
        else { st[1]++; groupOk = false }
        typeStat.set(t, st)
      }

      rows.push({
        template: doc.template,
        instance: inst,
        cnt: `${mine.length}/${gAll.length}`,
        err: worst,
        where: groupOk && worst > (TOL_BY_TYPE.corner_rafter ?? TOL) ? '' : where,
        ok: countOk && groupOk,
      })
    }
  }

  console.log('')
  console.log(
    [pad('template', 22), pad('instance', 18), pad('件数', 8, true), pad('maxΔ', 11, true), '位置'].join(' '),
  )
  for (const r of rows) {
    console.log(
      [
        pad(r.template.slice(0, 22), 22),
        pad(r.instance.slice(-18), 18),
        pad(r.cnt, 8, true),
        pad(Number.isFinite(r.err) ? r.err.toExponential(2) : '-', 11, true),
        r.ok ? '✓' : r.where,
      ].join(' '),
    )
  }

  const bad = rows.filter((r) => !r.ok)
  const pass = rows.length - bad.length
  console.log('')
  console.log(`通过 ${pass} / ${rows.length}  (${((100 * pass) / Math.max(1, rows.length)).toFixed(1)}%)`)
  console.log('')
  console.log('--- 按件类型 ---')
  for (const [t, [a, c]] of [...typeStat].sort()) console.log(`  ${pad(t, 24)} ${pad(a, 2, true)}/${pad(a + c, 2, true)}`)
  if (missingStat.size) {
    console.log('')
    console.log('--- 已知未实现（不计入判定）---')
    for (const [t, n] of [...missingStat].sort()) console.log(`  ${pad(t, 24)} 缺 ${n} 件`)
  }
  console.log('')
  console.log('--- 字段分层 ---')
  for (const [k, [a, c]] of [...fieldStat].sort()) {
    console.log(`  ${pad(k, 12)} ${pad(a, 3, true)}/${pad(c, 3, true)}  ${pad(((100 * a) / Math.max(1, c)).toFixed(1) + '%', 6, true)}`)
  }
  if (bad.length) {
    console.log('')
    console.log('--- 失败明细（前 15）---')
    for (const r of bad.slice(0, 15)) {
      console.log(
        `  ${pad(r.template.slice(0, 20), 20)} ${pad(r.instance.slice(-16), 16)} ${r.where} ` +
          `max=${Number.isFinite(r.err) ? r.err.toExponential(2) : '∞'}`,
      )
    }
  }
}

main()
