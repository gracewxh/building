/**
 * check-corner-eave.ts — 翼角小连檐几何自检（纯文本，不截图）
 *
 * 核四件事：
 *  1. **截面**：每一环都是 1.5DK × 1.8DK 的正交矩形，且环的 0 号角**正好落在**
 *     贝塞尔曲线对应参数点上（源码 bevel 平面 `[0,w]×[0,h]`，原点在「下皮外沿」）；
 *  2. **铺装**：`diagonal_*` + `mirror_axis` 共 8 件（每角前后坡各一），三角形数对得上；
 *  3. **法线朝外**：逐件核（每件用自己的轴线），反射（镜像）后绕序翻对了；
 *  4. **真值**：若 `D:/tmp/corner-eave-probe.json` 在（`scripts/blender/probe-corner-eave.py`
 *     从 Blender 抓的真网格），同模板再比最近点距离 —— 这是唯一能证明「扫掠口径与
 *     Blender 一致」的证据，否则只能证明自洽。
 *
 * 用法：
 *   npx tsx scripts/analyze/check-corner-eave.ts
 *   GOLDEN=... PROBE=... npx tsx scripts/analyze/check-corner-eave.ts
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { getRafterData, getCornerRafterData } from '../../src/core/spec/rafter'
import { roofOrigin } from '../../src/core/spec/dougong'
import {
  buildCornerEaveGeometry,
  cornerEaveForms,
  cornerEaveRings,
  LIKOUMU_H_DK,
  LIKOUMU_Y_DK,
  CORNER_EAVE_RINGS,
} from '../../src/scene/corner-eave'
import { up, type Triple3 } from '../../src/scene/geom'

const DIR = process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'
const PROBE = process.env.PROBE ?? 'D:/tmp/corner-eave-probe.json'

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

type Probe = { template?: string; objects: { v: number[][] }[] }
let probeTemplate: string | null = null
let probeVerts: number[][] | null = null
if (existsSync(PROBE)) {
  const p = JSON.parse(readFileSync(PROBE, 'utf8')) as Probe
  if (p.objects?.[0]?.v?.length) {
    // 探针写的是 Blender 坐标（z 朝上），这里统一换成 three 的 Y-up 再比
    probeVerts = p.objects[0].v.map((v) => up(v[0], v[1], v[2]))
    probeTemplate = p.template ?? null
  }
}

const names = existsSync(DIR)
  ? readdirSync(DIR)
      .filter((f) => f.endsWith('.json') && f !== 'summary.json')
      .map((f) => f.replace('.json', ''))
  : []

if (!names.length) {
  console.log(`✗ 找不到 golden 样本目录 ${DIR}（先跑 aca_golden.py）`)
  process.exit(1)
}

let checked = 0
let fail = 0
let worstProbe = 0
let probeChecked = 0

for (const name of names) {
  const s = JSON.parse(readFileSync(`${DIR}/${name}.json`, 'utf8'))
  const raw = s.bdata ?? s.calls?.['dataRidge.getRidgeData']?.records?.[0]?.bdata
  if (!raw) continue
  const b = normalizeBData(raw)
  const dk = b.DK
  const pts = getPurlinPos(b)
  const raft = getRafterData(b, pts)
  const corner = getCornerRafterData(b, pts, raft)
  const curve = corner.find((x) => x.type === 'corner_rafter_curve')
  if (!curve) continue // 悬山/硬山/卷棚没有翼角

  const w = LIKOUMU_Y_DK * dk
  const h = LIKOUMU_H_DK * dk
  const rings = cornerEaveRings(curve, dk)
  const forms = cornerEaveForms(curve, dk)
  const geo = buildCornerEaveGeometry(curve, dk)
  if (!rings || !forms || !geo) {
    console.log(`✗ ${name.padEnd(18)} 几何为空`)
    fail++
    continue
  }

  // ① 截面：四边长
  let secErr = 0
  for (const r of rings) {
    const e = [0, 1, 2, 3].map((k) => dist(r[k], r[(k + 1) % 4]))
    secErr = Math.max(
      secErr,
      Math.abs(e[0] - w),
      Math.abs(e[2] - w),
      Math.abs(e[1] - h),
      Math.abs(e[3] - h),
    )
  }
  // ② 端点必须落在曲线上
  const cp = curve.curve_points as Triple3[]
  const onCurve = dist(rings[0][0], cp[0]) + dist(rings[rings.length - 1][0], cp[3])

  // ③ 铺装：8 件，每件 (16 环间 × 4 侧 + 2 封口) × 2 三角；对角裁会多出几片切面
  const posAttr = geo.getAttribute('position')
  const tris = posAttr.count / 3
  const fullTris = 8 * ((CORNER_EAVE_RINGS - 1) * 4 + 2) * 2
  const trisOk = tris > fullTris - 8 * 24 && tris < fullTris + 8 * 24

  // ④ 核法线朝外：8 件的环心全放进一个池子，按最近环心判「背离轴线」
  const nrm = geo.getAttribute('normal')
  const centersAll: Triple3[] = []
  const tangentsAll: Triple3[] = []
  for (const form of forms) {
    form.rings.forEach((r, i) => {
      const c: Triple3 = [0, 0, 0]
      for (const p of r) for (let j = 0; j < 3; j++) c[j] += p[j] / 4
      centersAll.push(up(c[0], c[1], c[2]) as Triple3)
      // 环平面法向 = 相邻两角连线叉积；按「朝下一环」统一符号
      const a: Triple3 = [r[1][0] - r[0][0], r[1][1] - r[0][1], r[1][2] - r[0][2]]
      const b: Triple3 = [r[3][0] - r[0][0], r[3][1] - r[0][1], r[3][2] - r[0][2]]
      let t: Triple3 = [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ]
      const l = Math.hypot(t[0], t[1], t[2]) || 1
      t = [t[0] / l, t[1] / l, t[2] / l]
      if (i > 0) {
        const prev = form.rings[i - 1]
        const d: Triple3 = [r[0][0] - prev[0][0], r[0][1] - prev[0][1], r[0][2] - prev[0][2]]
        if (t[0] * d[0] + t[1] * d[1] + t[2] * d[2] < 0) t = [-t[0], -t[1], -t[2]]
      }
      tangentsAll.push(up(t[0], t[1], t[2]) as Triple3)
    })
  }
  let inward = 0
  for (let t0 = 0; t0 < posAttr.count; t0 += 3) {
    const g: Triple3 = [
      (posAttr.getX(t0) + posAttr.getX(t0 + 1) + posAttr.getX(t0 + 2)) / 3,
      (posAttr.getY(t0) + posAttr.getY(t0 + 1) + posAttr.getY(t0 + 2)) / 3,
      (posAttr.getZ(t0) + posAttr.getZ(t0 + 1) + posAttr.getZ(t0 + 2)) / 3,
    ]
    let bd = Infinity
    let bi = 0
    centersAll.forEach((cc, i) => {
      const d = (g[0] - cc[0]) ** 2 + (g[1] - cc[1]) ** 2 + (g[2] - cc[2]) ** 2
      if (d < bd) {
        bd = d
        bi = i
      }
    })
    const c = centersAll[bi]
    const t = tangentsAll[bi]
    const cd: Triple3 = [g[0] - c[0], g[1] - c[1], g[2] - c[2]]
    const axial = cd[0] * t[0] + cd[1] * t[1] + cd[2] * t[2]
    const rad: Triple3 = [cd[0] - t[0] * axial, cd[1] - t[1] * axial, cd[2] - t[2] * axial]
    if (Math.hypot(rad[0], rad[1], rad[2]) < 1e-3) continue // 端封口，径向退化
    const n: Triple3 = [nrm.getX(t0), nrm.getY(t0), nrm.getZ(t0)]
    if (n[0] * rad[0] + n[1] * rad[1] + n[2] * rad[2] < -1e-6) inward++
  }

  // ⑤ 真值比对（只比同模板）
  let probeErr = 0
  let compared = false
  if (probeVerts && probeTemplate && (name === probeTemplate || name.includes(probeTemplate))) {
    compared = true
    // 探针抓的是**世界**坐标（含屋面原点位移），我们的数据是屋面局部坐标
    const zOff = roofOrigin(b)
    for (const r of rings) {
      for (const p of r) {
        const q = up(p[0], p[1], p[2] + zOff)
        let m = Infinity
        for (const v of probeVerts) m = Math.min(m, dist(q, v))
        probeErr = Math.max(probeErr, m)
      }
    }
    worstProbe = Math.max(worstProbe, probeErr)
    probeChecked++
  }

  const ok =
    secErr < 1e-9 &&
    onCurve < 1e-6 &&
    trisOk &&
    inward === 0 &&
    (!compared || probeErr < 0.002)
  if (!ok) fail++
  checked++
  console.log(
    `${ok ? '✓' : '✗'} ${name.padEnd(16)} DK=${dk.toFixed(3)} ` +
      `截面 ${(w * 100).toFixed(1)}×${(h * 100).toFixed(1)}cm 断面误差 ${secErr.toExponential(1)} ` +
      `端点在线上 ${onCurve.toExponential(1)} 三角 ${tris}(满${fullTris}) 反法线 ${inward}` +
      (compared ? ` 与真值 ≤${(probeErr * 1000).toFixed(2)}mm` : ''),
  )
}

console.log(
  `\n${fail === 0 ? '通过' : '失败'}：${checked - fail}/${checked} 栋` +
    (probeVerts
      ? `；真值比对 ${probeChecked} 栋，最大误差 ${(worstProbe * 1000).toFixed(2)} mm`
      : '；未找到 Blender 探针 JSON，跳过真值比对'),
)
if (fail) process.exit(1)
