/** 查阴影相机是否覆盖建筑：shadow camera 视锥 vs 场景包围盒 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 950 },
})
const p = await b.newPage()
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })
let prev = -1
let st = 0
for (let i = 0; i < 50; i++) {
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

const r = await p.evaluate(() => {
  const scene = window.__aca.scene
  const gl = window.__aca.gl
  const lights = []
  scene.traverse((o) => {
    if (!o.isDirectionalLight) return
    const s = o.shadow
    const c = s?.camera
    lights.push({
      castShadow: o.castShadow,
      intensity: o.intensity,
      mapSize: s ? [s.mapSize.x, s.mapSize.y] : null,
      cam: c ? { l: c.left, r: c.right, t: c.top, bo: c.bottom, near: c.near, far: c.far } : null,
      bias: s?.bias,
      radius: s?.radius,
    })
  })
  // 场景包围盒（只看 mesh 顶点，粗略用 geometry.boundingBox × matrixWorld）
  let lo = [Infinity, Infinity, Infinity]
  let hi = [-Infinity, -Infinity, -Infinity]
  const v = new (Object.getPrototypeOf(window.__aca.camera.position).constructor)()
  scene.traverse((o) => {
    if (!o.isMesh) return
    const g = o.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    const bb = g.boundingBox
    if (!bb) return
    o.updateWorldMatrix(true, false)
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z)
      if (o.isInstancedMesh) {
        // 实例网格用整体近似：只取第一个实例矩阵缩放后的包围球
        v.applyMatrix4(o.matrixWorld)
      } else v.applyMatrix4(o.matrixWorld)
      lo = [Math.min(lo[0], v.x), Math.min(lo[1], v.y), Math.min(lo[2], v.z)]
      hi = [Math.max(hi[0], v.x), Math.max(hi[1], v.y), Math.max(hi[2], v.z)]
    }
  })
  return {
    lights,
    box: { lo: lo.map((x) => +x.toFixed(2)), hi: hi.map((x) => +x.toFixed(2)) },
    shadowAutoUpdate: gl.shadowMap.autoUpdate,
    shadowEnabled: gl.shadowMap.enabled,
    shadowType: gl.shadowMap.type,
  }
})

console.log('=== 平行光阴影配置 ===')
for (const l of r.lights)
  console.log(
    `  castShadow=${l.castShadow} intensity=${l.intensity} mapSize=${l.mapSize} cam=${JSON.stringify(l.cam)}`,
  )
console.log('\n=== 场景包围盒（world） ===')
console.log('  min', r.box.lo, '\n  max', r.box.hi)
console.log(`  尺寸 ${(r.box.hi[0] - r.box.lo[0]).toFixed(1)} × ${(r.box.hi[1] - r.box.lo[1]).toFixed(1)} × ${(r.box.hi[2] - r.box.lo[2]).toFixed(1)} m`)
console.log('\n=== 阴影状态 ===')
console.log(`  enabled=${r.shadowEnabled} autoUpdate=${r.shadowAutoUpdate} type=${r.shadowType}`)

const light = r.lights.find((l) => l.castShadow)
if (light?.cam) {
  const c = light.cam
  const w = c.r - c.l
  const h = c.t - c.bo
  console.log(`\n=== 覆盖率 ===`)
  console.log(`  阴影相机视锥 ${w} × ${h} m（mapSize ${light.mapSize.join('×')} → ${(w / light.mapSize[0]).toFixed(3)} m/texel）`)
  const bx = r.box.hi[0] - r.box.lo[0]
  const bz = r.box.hi[2] - r.box.lo[2]
  console.log(`  建筑平面 ${bx.toFixed(1)} × ${bz.toFixed(1)} m → 视锥需 ≥ ${Math.max(bx, bz).toFixed(1)}`)
  console.log(w < Math.max(bx, bz) ? '  ⚠️ 阴影相机小于建筑 → 超出部分没有影子（被裁）' : '  覆盖足够')
}
await b.close()
