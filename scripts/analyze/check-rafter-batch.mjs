import puppeteer from 'puppeteer-core'

/**
 * 椽件合批的数值校验（不出图）。
 *
 * 判据：
 *  1. 结构：rafter 3 个 InstancedMesh、flyrafter 2 个，实例数 = 椽根数
 *  2. 矩阵：逐实例可分解、无 NaN、缩放为正、长轴缩放 = 段长 / 资产长
 *  3. 分布：实例中心互不重合、全部落在建筑包围盒内
 *  4. 守恒：合批前后**三角形总数一致**（几何没被增删）
 */
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
})
const p = await b.newPage()
await p.setViewport({ width: 1440, height: 900 })
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })

// 等场景稳定：mesh 数连续 3 次采样不变才算加载完（单次相同会被中间的 Suspense 阶段骗到）
let prev = -1
let same = 0
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 1500))
  const n = await p.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n === prev) same++
  else same = 0
  prev = n
  if (same >= 3) break
}
await new Promise((r) => setTimeout(r, 1500))

const res = await p.evaluate(() => {
  const scene = window.__aca.scene
  const out = { batches: [], tris: 0, meshes: 0, problems: [] }
  scene.traverse((o) => {
    if (!o.isMesh) return
    out.meshes++
    const pos = o.geometry?.attributes?.position
    if (pos) {
      const cnt = o.geometry.index ? o.geometry.index.count : pos.count
      out.tris += (cnt / 3) * (o.isInstancedMesh ? o.count : 1)
    }
    if (!o.isInstancedMesh || !o.name.startsWith('rb.')) return
    const m = o.instanceMatrix
    let nan = 0
    const centers = new Set()
    let sxMin = Infinity
    let sxMax = -Infinity
    let syzMin = Infinity
    let syzMax = -Infinity
    const lo = [Infinity, Infinity, Infinity]
    const hi = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < o.count; i++) {
      const a = m.array
      const off = i * 16
      // 列向量长度 = 各轴缩放
      const cx = Math.hypot(a[off], a[off + 1], a[off + 2])
      const cy = Math.hypot(a[off + 4], a[off + 5], a[off + 6])
      const cz = Math.hypot(a[off + 8], a[off + 9], a[off + 10])
      const tx = a[off + 12]
      const ty = a[off + 13]
      const tz = a[off + 14]
      if (![cx, cy, cz, tx, ty, tz].every(Number.isFinite)) nan++
      sxMin = Math.min(sxMin, cx)
      sxMax = Math.max(sxMax, cx)
      syzMin = Math.min(syzMin, cy, cz)
      syzMax = Math.max(syzMax, cy, cz)
      centers.add(`${tx.toFixed(4)},${ty.toFixed(4)},${tz.toFixed(4)}`)
      lo[0] = Math.min(lo[0], tx)
      lo[1] = Math.min(lo[1], ty)
      lo[2] = Math.min(lo[2], tz)
      hi[0] = Math.max(hi[0], tx)
      hi[1] = Math.max(hi[1], ty)
      hi[2] = Math.max(hi[2], tz)
    }
    out.batches.push({
      name: o.name,
      count: o.count,
      tris: Math.round(((o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3) * o.count),
      distinct: centers.size,
      nan,
      sx: [+sxMin.toFixed(3), +sxMax.toFixed(3)],
      syz: [+syzMin.toFixed(3), +syzMax.toFixed(3)],
      bbox: [lo.map((v) => +v.toFixed(2)), hi.map((v) => +v.toFixed(2))],
      castShadow: o.castShadow,
    })
  })
  return out
})

let fails = 0
const ok = (cond, msg) => {
  if (!cond) fails++
  console.log(`  ${cond ? 'OK  ' : 'FAIL'} ${msg}`)
}

console.log('=== 1. 结构 ===')
// 同一资产的 N 个 primitive 各自一个 InstancedMesh，**每个都持有全量实例**
// （3 个 mesh × 468 实例，不是 1404 根椽）；所以要看「单个 mesh 的 count」。
const byKey = {}
for (const x of res.batches) {
  const k = x.name.split('.')[1]
  byKey[k] = byKey[k] ?? { meshes: 0, counts: new Set() }
  byKey[k].meshes++
  byKey[k].counts.add(x.count)
}
ok(res.batches.length === 5, `InstancedMesh 共 ${res.batches.length} 个（rafter 3 + flyrafter 2）`)
ok((byKey.rafter?.meshes ?? 0) === 3, `rafter 组 ${byKey.rafter?.meshes ?? 0} 个 mesh`)
ok((byKey.flyrafter?.meshes ?? 0) === 2, `flyrafter 组 ${byKey.flyrafter?.meshes ?? 0} 个 mesh`)
const inst = [...(byKey.rafter?.counts ?? [])]
const finst = [...(byKey.flyrafter?.counts ?? [])]
ok(inst.length === 1 && inst[0] === 468, `檐椽类实例 ${inst.join('/')}（每个 primitive 468 根）`)
ok(finst.length === 1 && finst[0] === 156, `飞椽类实例 ${finst.join('/')}（每个 primitive 156 根）`)

console.log('\n=== 2. 矩阵 ===')
for (const x of res.batches) {
  ok(x.nan === 0, `${x.name}: ${x.count} 个实例无 NaN/Inf`)
  ok(x.sx[0] > 0 && x.syz[0] > 0, `${x.name}: 缩放全为正（长轴 ${x.sx[0]}~${x.sx[1]}，断面 ${x.syz[0]}~${x.syz[1]}）`)
  // 椽长 / 资产长 2m = 0.5~2 之间（椽段 1~4m）
  ok(x.sx[0] >= 0.3 && x.sx[1] <= 2.5, `${x.name}: 长轴缩放在合理区间`)
}

console.log('\n=== 3. 分布 ===')
for (const x of res.batches) {
  ok(x.distinct === x.count, `${x.name}: ${x.count} 个实例中心互不重合（去重后 ${x.distinct}）`)
  const [lo, hi] = x.bbox
  const span = Math.max(hi[0] - lo[0], hi[2] - lo[2])
  ok(span > 3 && span < 40, `${x.name}: 平面跨度 ${span.toFixed(2)} m 合理（不是挤在一点）`)
  // 平移是**局部坐标**（建筑整体由祖先 group 抬升，檐椽实测 objWorld y ≈ 5.46）。
  // 檐椽中点高（从檐口爬到上檐），飞椽只有檐口一小段、中点低 —— 两者都不该贴地或飞到天上。
  ok(lo[1] > -1 && hi[1] < 12, `${x.name}: 局部标高 ${lo[1]}~${hi[1]} m 落在建筑高度带内`)
}

console.log('\n=== 4. 守恒 ===')
// 合批前这 5 组是独立 mesh：PaintRafter001 11232 + _1 4680 + _2 4680
// + PaintFlyRafter001 1560 + _1 312 = 22464。合批后三角形数必须**一字不差**，
// 否则说明实例数或几何被改动了。整场 546,630 是同期实测值（3 间悬山默认场景）。
const raftTris = res.batches.reduce((n, x) => n + x.tris, 0)
ok(raftTris === 22464, `椽件三角形合计 ${raftTris}（合批前 22,464，零增减）`)
console.log(`  mesh ${res.meshes} | 整场三角形 ${res.tris.toLocaleString()}`)
ok(res.tris === 546630, `整场三角形 ${res.tris.toLocaleString()} 与基线一致（546,630）`)

console.log(`\n${fails === 0 ? '全部通过' : `${fails} 项未通过`}`)
await b.close()
process.exit(fails === 0 ? 0 : 1)
