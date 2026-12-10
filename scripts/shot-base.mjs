/** 柱础近景：把相机贴近一根前檐柱，检查柱顶石与鼓镜是否露出台明 */
import puppeteer from 'puppeteer-core'
const out = process.argv[2] || 'docs/render-base-closeup.png'
const b = await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'],defaultViewport:{width:1100,height:820}})
const p = await b.newPage(); await p.goto('http://127.0.0.1:5178/',{waitUntil:'networkidle2'}); await new Promise(r=>setTimeout(r,3200))
const ok = await p.evaluate(()=>{
  const { camera, controls, scene } = window.__aca || {}
  if (!camera || !controls) return false
  scene.updateMatrixWorld(true)
  // 取前檐靠左的一根柱（世界坐标，过滤掉鼓镜等小圆柱）
  let best = null
  scene.traverse((o) => {
    if (!o.isMesh || o.geometry?.type !== 'CylinderGeometry') return
    if ((o.geometry.parameters?.height ?? 0) < 1) return
    const m = o.matrixWorld.elements
    const x = m[12], y = m[13], z = m[14]
    if (!best || (x + z < best.x + best.z)) best = { x, y, z }
  })
  if (!best) return false
  controls.target.set(best.x, best.y - 2.1, best.z)
  camera.position.set(best.x + 1.15, best.y - 1.35, best.z + 1.15)
  camera.lookAt(controls.target)
  controls.update?.()
  return true
})
await new Promise(r=>setTimeout(r,700))
await p.screenshot({ path: out })
console.log(ok ? `近景截图 ${out}` : '未找到柱体')
await b.close()
