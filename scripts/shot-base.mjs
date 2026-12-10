/** 柱础近景：把相机贴近一根前檐柱，检查柱顶石、柱础与柱身贴图 */
import puppeteer from 'puppeteer-core'
const out = process.argv[2] || 'docs/render-base-closeup.png'
/** 取景高度模式：base=柱脚特写（默认），body=柱身中段（看贴图） */
const mode = process.argv[3] || 'base'
const b = await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'],defaultViewport:{width:1200,height:900}})
const p = await b.newPage(); await p.goto('http://127.0.0.1:5178/',{waitUntil:'networkidle2'}); await new Promise(r=>setTimeout(r,3600))
const ok = await p.evaluate((mode)=>{
  const { camera, controls, scene } = window.__aca || {}
  if (!camera || !controls) return false
  scene.updateMatrixWorld(true)
  let best = null
  scene.traverse((o) => {
    if (!o.isMesh || !o.geometry) return
    // 柱身已是资产网格：按世界包围盒高度找细高构件，排除柱础/鼓镜等矮件
    const g = o.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    const bb = g.boundingBox.clone().applyMatrix4(o.matrixWorld)
    const h = bb.max.y - bb.min.y
    const dx = bb.max.x - bb.min.x
    const dz = bb.max.z - bb.min.z
    if (h < 1) return
    if (Math.max(dx, dz) > h * 0.5) return      // 排除细长以外的线状/面状件
    const x = (bb.max.x + bb.min.x) / 2
    const z = (bb.max.z + bb.min.z) / 2
    if (!best || (x + z < best.x + best.z)) best = { x, z, bottom: bb.min.y, top: bb.max.y }
  })
  if (!best) return false
  if (mode === 'body') {
    const cy = best.bottom + (best.top - best.bottom) * 0.78   // 柱身中上段，含柱头彩画
    controls.target.set(best.x, cy, best.z)
    camera.position.set(best.x + 0.85, cy + 0.25, best.z + 0.85)
  } else {
    controls.target.set(best.x, best.bottom + 0.3, best.z)
    camera.position.set(best.x + 1.7, best.bottom + 1.1, best.z + 1.7)
  }
  camera.lookAt(controls.target)
  controls.update?.()
  return true
}, mode)
await new Promise(r=>setTimeout(r,800))
await p.screenshot({ path: out })
console.log(ok ? `近景截图 ${out}` : '未找到柱体')
await b.close()
