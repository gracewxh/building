/** 踏跺验证截图：全景 + 南面近景（看垂带/象眼石/踏步级数） */
import puppeteer from 'puppeteer-core'

const out = process.argv[2] || 'docs/render-step.png'
const mode = process.argv[3] || 'full'   // full | close | side
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1200, height: 900 },
})
const p = await b.newPage()
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 3600))

const ok = await p.evaluate((mode) => {
  const { camera, controls, scene } = window.__aca || {}
  if (!camera || !controls) return false
  scene.updateMatrixWorld(true)

  // 建筑体量：只统计有高度的网格（排除地面网格/线）
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9, maxY = -1e9
  scene.traverse((o) => {
    if (!o.isMesh || !o.geometry) return
    if (o.geometry.type === 'PlaneGeometry') return
    const g = o.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    const bb = g.boundingBox.clone().applyMatrix4(o.matrixWorld)
    const h = bb.max.y - bb.min.y
    if (h < 0.02) return
    minX = Math.min(minX, bb.min.x); maxX = Math.max(maxX, bb.max.x)
    minZ = Math.min(minZ, bb.min.z); maxZ = Math.max(maxZ, bb.max.z)
    maxY = Math.max(maxY, bb.max.y)
  })
  if (maxY < 0) return false
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2
  const size = Math.max(maxX - minX, maxZ - minZ)
  const h = maxY

  if (mode === 'close') {
    // 南面明间踏跺：Blender −y = three −z，所以从 −z 侧看
    controls.target.set(cx, h * 0.1, cz - size * 0.42)
    camera.position.set(cx + size * 0.3, h * 0.2, cz - size * 0.95)
  } else if (mode === 'side') {
    controls.target.set(cx, h * 0.1, cz)
    camera.position.set(maxX + size * 0.55, h * 0.3, cz + size * 0.55)
  } else {
    controls.target.set(cx, h * 0.3, cz)
    camera.position.set(cx + size * 0.85, h * 0.7, cz - size * 1.15)
  }
  camera.lookAt(controls.target)
  controls.update?.()
  return { cx, cz, size, h }
}, mode)

await new Promise((r) => setTimeout(r, 900))
await p.screenshot({ path: out })
console.log(ok ? `截图 ${out} ${JSON.stringify(ok)}` : '未找到建筑体量')
await b.close()
