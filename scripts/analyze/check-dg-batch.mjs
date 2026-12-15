/**
 * 斗栱合批校验（纯数值，不出图；docs/58）
 *
 * 判据：
 *   1. 结构 —— dgbatch 个数 = Σ(kind 的 part 数)，每 part 实例数 = 该 kind 朵数
 *   2. 三角形守恒 —— Σ(part 三角形 × 实例数) 必须等于「资产三角形 × 朵数」
 *      （只查斗栱那部分，不含整场其它构件，避免被别的改动带偏）
 *   3. 实例矩阵 —— 无 NaN/Inf、缩放 = dg_scale、平移等于 layout 的朵位
 *   4. 锚点 —— 每朵仍有 `dg.<id>` 节点且变换与实例矩阵一致
 *   5. 光照标志 —— castShadow/receiveShadow 全开（与合批前一致）
 *
 * 需先启动 dev server（npm run dev，端口 5178）。
 */
import { readFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

let bad = 0
const ok = (cond, msg) => {
  console.log(`  ${cond ? 'OK  ' : 'FAIL'} ${msg}`)
  if (!cond) bad++
}
const close = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol

// ── GLB 三角形数（期望值的来源：直接读资产，不依赖实现） ──
function parseGlb(buf) {
  let off = 12
  let json = null
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32LE(off)
    const type = buf.readUInt32LE(off + 4)
    if (type === 0x4e4f534a) json = JSON.parse(buf.subarray(off + 8, off + 8 + len).toString('utf8'))
    off += 8 + len
  }
  return json
}
function glbTris(file) {
  const j = parseGlb(readFileSync(file))
  let tris = 0
  let parts = 0
  for (const m of j.meshes ?? [])
    for (const p of m.primitives ?? []) {
      parts++
      tris += p.indices !== undefined ? j.accessors[p.indices].count / 3 : j.accessors[p.attributes.POSITION].count / 3
    }
  return { tris, parts }
}

const ASSET = {}
for (const kind of ['pillar', 'fillgap', 'corner']) {
  const g = glbTris(`public/models/dg/${kind}-2.glb`)
  ASSET[kind] = g
}
console.log('=== 0. 资产基准（style 2） ===')
for (const [k, v] of Object.entries(ASSET)) console.log(`  ${k}: ${v.parts} part / ${v.tris} 三角形`)

// ── 浏览器 ──
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 950 },
})
const p = await b.newPage()
const errs = []
p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })

// 等场景稳定（mesh 数连续 3 次不变）
let prev = -1
let stable = 0
for (let i = 0; i < 50; i++) {
  await new Promise((r) => setTimeout(r, 900))
  const n = await p.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n > 0 && n === prev) {
    if (++stable >= 2) break
  } else stable = 0
  prev = n
}

const probe = () =>
  p.evaluate(() => {
    const scene = window.__aca.scene
    const batches = []
    const anchors = []
    scene.traverse((o) => {
      if (o.isInstancedMesh && (o.name || '').startsWith('dgbatch.')) {
        const g = o.geometry
        const tris = g.index ? g.index.count / 3 : g.attributes.position.count / 3
        const mats = Array.isArray(g.groups) ? g.groups.length : 1
        const mp = []
        const mat4 = []
        for (let i = 0; i < o.count; i++) {
          const a = []
          o.instanceMatrix.array.slice(i * 16, i * 16 + 16).forEach((v) => a.push(v))
          mat4.push(a)
        }
        batches.push({
          name: o.name,
          kind: o.userData.kind,
          variant: o.userData.variant,
          count: o.count,
          tris,
          groups: mats,
          cast: o.castShadow,
          receive: o.receiveShadow,
          mats: mat4,
        })
      }
      if ((o.name || '').startsWith('dg.') && o.userData?.anchor) {
        o.updateWorldMatrix(true, false)
        anchors.push({
          name: o.name,
          id: o.userData.id,
          kind: o.userData.kind,
          variant: o.userData.variant,
          pos: [...o.position.toArray()],
          scale: [...o.scale.toArray()],
          // 世界坐标
          world: [o.matrixWorld.elements[12], o.matrixWorld.elements[13], o.matrixWorld.elements[14]],
        })
      }
    })
    // 20 次采样取最大（info.render 每帧开头清零）
    let calls = 0
    let trisAll = 0
    for (let i = 0; i < 20; i++) {
      calls = Math.max(calls, window.__aca.gl.info.render.calls)
      trisAll = Math.max(trisAll, window.__aca.gl.info.render.triangles)
    }
    let meshes = 0
    scene.traverse((o) => o.isMesh && meshes++)
    return { batches, anchors, calls, trisAll, meshes }
  })

let r = await probe()

// ── 1. 结构 ──
console.log('\n=== 1. 结构 ===')
const byKind = {}
for (const x of r.batches) {
  byKind[x.kind] = byKind[x.kind] ?? { parts: 0, counts: new Set(), variants: new Set() }
  byKind[x.kind].parts++
  byKind[x.kind].counts.add(x.count)
  byKind[x.kind].variants.add(x.variant)
}
for (const [k, v] of Object.entries(byKind))
  console.log(
    `  ${k}: ${v.parts} 个 InstancedMesh | 实例 ${[...v.counts].join(',')} | 变体 ${[...v.variants].join(',')}`,
  )
for (const k of Object.keys(byKind)) {
  ok(byKind[k].parts === ASSET[k].parts, `${k}: batch 数 ${byKind[k].parts} = 资产 part 数 ${ASSET[k].parts}`)
  ok(byKind[k].counts.size === 1, `${k}: 所有 part 的实例数一致（${[...byKind[k].counts].join(',')}）`)
}
const pillarAnchor = r.anchors.filter((a) => a.kind === 'pillar').length
const fillgapAnchor = r.anchors.filter((a) => a.kind === 'fillgap').length
ok(pillarAnchor === 8, `柱头科锚点 8 朵（实为 ${pillarAnchor}）`)
ok(fillgapAnchor === 32, `平身科锚点 32 朵（实为 ${fillgapAnchor}）`)
ok(r.batches.length === ASSET.pillar.parts + ASSET.fillgap.parts, `InstancedMesh 共 ${r.batches.length} 个`)

// ── 2. 三角形守恒 ──
console.log('\n=== 2. 三角形守恒（只看斗栱） ===')
const dgTris = r.batches.reduce((s, x) => s + x.tris * x.count, 0)
const wantTris = ASSET.pillar.tris * pillarAnchor + ASSET.fillgap.tris * fillgapAnchor
console.log(`  合批后斗栱三角形 ${dgTris.toLocaleString()} | 期望 ${wantTris.toLocaleString()}`)
ok(dgTris === wantTris, `斗栱三角形零增减（${dgTris - wantTris}）`)
// 多材质 group 会不会被 InstancedMesh 只画第一组？
const multiGroup = r.batches.filter((x) => x.groups > 1)
ok(multiGroup.length === 0, `没有「单 mesh 多材质 group」的 part（${multiGroup.length} 个）`)

// ── 3. 实例矩阵 ──
console.log('\n=== 3. 实例矩阵 ===')
{
  let nan = 0
  let scaleBad = 0
  let count = 0
  for (const x of r.batches) {
    for (const m of x.mats) {
      count++
      if (m.some((v) => !Number.isFinite(v))) nan++
      // 缩放 = 列长度（矩阵前三列）
      const sx = Math.hypot(m[0], m[1], m[2])
      const sy = Math.hypot(m[4], m[5], m[6])
      const sz = Math.hypot(m[8], m[9], m[10])
      if (!close(sx, 0.8, 1e-5) || !close(sy, 0.8, 1e-5) || !close(sz, 0.8, 1e-5)) scaleBad++
    }
  }
  ok(nan === 0, `矩阵全部有限（${count} 个实例，NaN/Inf ${nan}）`)
  ok(scaleBad === 0, `缩放全为 dg_scale 0.8（异常 ${scaleBad}）`)
}

// ── 4. 锚点 vs 实例变换 ──
console.log('\n=== 4. 锚点与布局一致 ===')
{
  // 锚点世界坐标（去重后按 kind 分组）
  const grid = (list) => {
    const set = new Set()
    for (const a of list) set.add([...a.world.map((v) => v.toFixed(4))].join(','))
    return set
  }
  const aP = grid(r.anchors.filter((a) => a.kind === 'pillar'))
  const aF = grid(r.anchors.filter((a) => a.kind === 'fillgap'))
  ok(aP.size === 8, `柱头科 8 朵位置互不重合（${aP.size}）`)
  ok(aF.size === 32, `平身科 32 朵位置互不重合（${aF.size}）`)
  // 实例平移 vs 锚点局部平移（两者应逐位一致，都在 baseZ 层内）
  let mism = 0
  for (const x of r.batches) {
    const same = r.anchors.filter((a) => a.kind === x.kind && a.variant === x.variant)
    for (const m of x.mats) {
      const hit = same.some(
        (a) => close(m[12], a.pos[0], 1e-6) && close(m[13], a.pos[1], 1e-6) && close(m[14], a.pos[2], 1e-6),
      )
      if (!hit) mism++
    }
  }
  ok(mism === 0, `每个实例矩阵的平移都能对上同名锚点（错配 ${mism}）`)
}

// ── 5. 其它 ──
console.log('\n=== 5. 整体 ===')
ok(r.batches.every((x) => x.cast && x.receive), 'InstancedMesh 全部投影 + 受影')
console.log(`  mesh ${r.meshes} | drawcall ${r.calls} | 三角形 ${r.trisAll.toLocaleString()}`)
console.log(`  pageerror ${errs.length}`)
errs.slice(0, 3).forEach((e) => console.log(`    ! ${e}`))

// ── 6. 多场景 ──
const setSelect = async (label, v) => {
  await p.evaluate(
    (label, v) => {
      const row = [...document.querySelectorAll('.param-group .row')].find(
        (r) => r.querySelector('.k')?.textContent?.trim() === label,
      )
      const el = row?.querySelector('select')
      if (!el) throw new Error('找不到下拉: ' + label)
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, String(v))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    },
    label,
    v,
  )
}
/** 资产三角形表：按 (balcony, style, kind) 缓存，作为守恒判据的期望值来源 */
const ASSET_CACHE = new Map()
function assetOf(kind, style, balcony) {
  const key = `${balcony ? 'balcony-' : ''}${kind}-${style}`
  if (!ASSET_CACHE.has(key)) {
    try {
      ASSET_CACHE.set(key, glbTris(`public/models/dg/${key}.glb`))
    } catch {
      ASSET_CACHE.set(key, null)
    }
  }
  return ASSET_CACHE.get(key)
}

console.log('\n=== 6. 多场景（歇山/庑殿/平坐都有角科、三跳） ===')
const scenes = [
  { label: '3 间歇山 · 单翘单昂', roof: '2', style: '2', balcony: false, expect: ['corner', 'pillar', 'fillgap'] },
  { label: '3 间歇山 · 单翘重昂（三跳）', roof: '2', style: '4', balcony: false, expect: ['corner', 'pillar', 'fillgap'] },
  { label: '3 间庑殿 · 单翘单昂', roof: '1', style: '2', balcony: false, expect: ['corner', 'pillar', 'fillgap'] },
  { label: '3 间歇山 · 平坐（balcony 资产）', roof: '9', style: '2', balcony: true, expect: ['corner', 'pillar', 'fillgap'] },
]
for (const sc of scenes) {
  await setSelect('屋顶形式', sc.roof)
  await setSelect('斗栱做法', sc.style)
  // 等到三角形合计等于目标档资产的期望值（Suspense 加载有延迟；
  // 不同档位的 part 数可能相同，只有三角形数能区分，固定 sleep 会量到上一档）
  let s = null
  let tris = 0
  let want = 0
  for (let i = 0; i < 60; i++) {
    await new Promise((r2) => setTimeout(r2, 700))
    s = await probe()
    if (!s.batches.length) continue
    tris = s.batches.reduce((a, x) => a + x.tris * x.count, 0)
    want = 0
    for (const k of new Set(s.batches.map((x) => x.kind))) {
      // 每个 kind 的朵数 = Σ 各变体的实例数（同一 part 重复持有全部实例，不能相加）
      const perVariant = new Map()
      for (const x of s.batches) if (x.kind === k) perVariant.set(x.variant, x.count)
      const n = [...perVariant.values()].reduce((a, b) => a + b, 0)
      want += (assetOf(k, sc.style, sc.balcony)?.tris ?? 0) * n
    }
    // 必须同时满足：三角形对上目标档、且预期出现的科已经全部在场
    // （角科 GLB 2.6 MB，切屋顶形式后要 ~3 s 才落地；只比三角形会在它到之前就提前 break）
    const kindsNow = [...new Set(s.batches.map((x) => x.kind))].sort().join(',')
    if (tris === want && want > 0 && kindsNow === [...sc.expect].sort().join(',')) break
  }
  const counts = {}
  const parts = {}
  const variants = {}
  for (const x of s.batches) {
    ;(variants[x.kind] = variants[x.kind] ?? new Set()).add(x.variant)
    parts[x.kind] = (parts[x.kind] ?? 0) + 1
  }
  for (const k of Object.keys(variants)) {
    const perVariant = new Map()
    for (const x of s.batches) if (x.kind === k) perVariant.set(x.variant, x.count)
    counts[k] = [...perVariant.values()].reduce((a, b) => a + b, 0)
  }
  console.log(`\n  --- ${sc.label} ---`)
  console.log(
    `  朵数 ${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(' / ')}` +
      ` | 变体 ${Object.entries(variants)
        .map(([k, v]) => `${k}:${v.size}`)
        .join(' ')} | drawcall ${s.calls}`,
  )
  ok(tris === want, `  三角形守恒 ${tris.toLocaleString()} = ${want.toLocaleString()}`)
  // 出现的 kind 必须与预期一致（庑殿 / 歇山 / 平坐都是四坡族，四角都有角科）
  const kinds = [...new Set(s.batches.map((x) => x.kind))].sort()
  ok(
    kinds.join(',') === [...sc.expect].sort().join(','),
    `  出现的科 = ${kinds.join(',')}（预期 ${[...sc.expect].sort().join(',')}）`,
  )
  for (const k of kinds) {
    const a = assetOf(k, sc.style, sc.balcony)
    ok(parts[k] === a.parts * variants[k].size, `  ${k} batch 数 ${parts[k]} = part ${a.parts} × 变体 ${variants[k].size}`)
  }
}

await b.close()
console.log(`\n${bad === 0 ? '全部通过' : `${bad} 项未通过`}`)
process.exit(bad === 0 ? 0 : 1)
