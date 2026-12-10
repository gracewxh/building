/** 柱础近景：把相机贴近一根前檐柱，检查柱顶石与柱础（鼓镜）是否露出台明 */
import puppeteer from 'puppeteer-core'
const out = process.argv[2] || 'docs/render-base-closeup.png'
const b = await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'],defaultViewport:{width:1200,height:900}})
const p = await b.newPage(); await p.goto('http://127.0.0.1:5178/',{waitUntil:'networkidle2'}); await new Promise(r=>setTimeout(r,3200))
const ok = await p.evaluate(()=>{
  const { camera, controls, scene } = window.__aca || {}
  if (!camera || !controls) return false
  scene.updateMatrixWorld(true)
  let best = null
  scene.traverse((o) => {
    if (!o.isMesh || o.geometry?.type !== 'CylinderGeometry') return
    const h = o.geometry.parameters?.height ?? 0
    if (h < 1) return                       // 排除柱础/鼓镜等小圆柱
    const m = o.matrixWorld.elements
    const x = m[12], z = m[14], bottom = m[13] - h / 2
    if (!best || (x + z < best.x + best.z)) best = { x, z, bottom }
  })
  if (!best) return false
  controls.target.set(best.x, best.bottom + 0.3, best.z)
  camera.position.set(best.x + 1.7, best.bottom + 1.1, best.z + 1.7)
  camera.lookAt(controls.target)
  controls.update?.()
  return true
})
await new Promise(r=>setTimeout(r,800))
await p.screenshot({ path: out })
console.log(ok ? `近景截图 ${out}` : '未找到柱体')
await b.close()
