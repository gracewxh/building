/**
 * 探测：建筑在世界空间的包围盒，以及它在平行光视角下需要的正交阴影相机范围。
 * 只读，不改场景。不依赖 window.THREE —— 矩阵变换手写。
 *
 * 用法：node scripts/analyze/probe-shadow-bounds.mjs [url]
 */
import puppeteer from 'puppeteer-core'

const url = process.argv[2] || 'http://127.0.0.1:5178/'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 950 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('PAGE ERROR', String(e).slice(0, 200)))
await p.goto(url, { waitUntil: 'domcontentloaded' })

let prev = -1
let st = 0
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 700))
  const n = await p.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n > 0 && n === prev) {
    if (++st >= 2) break
  } else st = 0
  prev = n
}

const out = await p.evaluate(() => {
  const { scene } = window.__aca
  scene.updateMatrixWorld(true)

  const apply = (e, x, y, z) => [
    e[0] * x + e[4] * y + e[8] * z + e[12],
    e[1] * x + e[5] * y + e[9] * z + e[13],
    e[2] * x + e[6] * y + e[10] * z + e[14],
  ]

  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  let meshes = 0
  let skipped = 0

  scene.traverse((o) => {
    if (!o.isMesh || !o.geometry) return
    const mats = Array.isArray(o.material) ? o.material : [o.material]
    // 跳过网格地面（drei Grid 用 ShaderMaterial，80×80 会污染包围盒）
    if (mats.some((m) => m && (m.type === 'ShaderMaterial' || m.isLineMaterial))) {
      skipped++
      return
    }
    const g = o.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    const bb = g.boundingBox
    if (!bb) return
    meshes++
    const e = o.matrixWorld.elements
    for (let i = 0; i < 8; i++) {
      const q = apply(
        e,
        i & 1 ? bb.max.x : bb.min.x,
        i & 2 ? bb.max.y : bb.min.y,
        i & 4 ? bb.max.z : bb.min.z,
      )
      for (let k = 0; k < 3; k++) {
        if (q[k] < min[k]) min[k] = q[k]
        if (q[k] > max[k]) max[k] = q[k]
      }
    }
  })

  let light = null
  scene.traverse((o) => {
    if (o.isDirectionalLight && o.castShadow) light = o
  })
  if (!light) return { meshes, skipped, box: { min, max }, error: 'no shadow light' }

  light.updateMatrixWorld(true)
  const s = light.shadow
  s.camera.position.copy(light.position)
  s.camera.lookAt(light.target.position)
  s.camera.updateMatrixWorld(true)
  const inv = s.camera.matrixWorldInverse.elements

  const pmin = [Infinity, Infinity, Infinity]
  const pmax = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < 8; i++) {
    const q = apply(
      inv,
      i & 1 ? max[0] : min[0],
      i & 2 ? max[1] : min[1],
      i & 4 ? max[2] : min[2],
    )
    for (let k = 0; k < 3; k++) {
      if (q[k] < pmin[k]) pmin[k] = q[k]
      if (q[k] > pmax[k]) pmax[k] = q[k]
    }
  }

  return {
    meshes,
    skipped,
    box: { min, max },
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    cur: {
      l: s.camera.left,
      r: s.camera.right,
      t: s.camera.top,
      b: s.camera.bottom,
      n: s.camera.near,
      f: s.camera.far,
      map: [s.mapSize.x, s.mapSize.y],
      pos: light.position.toArray(),
    },
    // 光源空间：x 横、y 纵、depth = -z
    proj: {
      xMin: pmin[0],
      xMax: pmax[0],
      yMin: pmin[1],
      yMax: pmax[1],
      zMin: pmin[2],
      zMax: pmax[2],
      lightDist: Math.hypot(light.position.x, light.position.y, light.position.z),
    },
  }
})

const f = (n) => (typeof n === 'number' ? n.toFixed(3) : String(n))
if (out.error) {
  console.log('ERROR', out.error)
} else {
  console.log('meshes:', out.meshes, ' skipped(grid/lines):', out.skipped)
  console.log('world box min:', out.box.min.map(f), ' max:', out.box.max.map(f))
  console.log('world size (m):', out.size.map(f))
  console.log('light pos:', out.cur.pos.map(f))
  console.log(
    'current camera L/R/T/B:',
    out.cur.l,
    out.cur.r,
    out.cur.t,
    out.cur.b,
    ' near/far:',
    out.cur.n,
    out.cur.f,
    ' map:',
    out.cur.map,
  )
  const sx = out.proj.xMax - out.proj.xMin
  const sy = out.proj.yMax - out.proj.yMin
  console.log('needed in light space:')
  console.log('  x:', f(out.proj.xMin), '..', f(out.proj.xMax), ' span', f(sx))
  console.log('  y:', f(out.proj.yMin), '..', f(out.proj.yMax), ' span', f(sy))
  console.log(
    '  depth:',
    f(-out.proj.zMax),
    '..',
    f(-out.proj.zMin),
    ' lightDist',
    f(out.proj.lightDist),
  )
  const span = Math.max(sx, sy)
  console.log('current texel (m):', f((out.cur.r - out.cur.l) / out.cur.map[0]))
  for (const n of [1024, 2048]) console.log(`  span ${f(span)} @ ${n}:`, f(span / n), 'm/texel')
}

await b.close()
