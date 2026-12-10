/** 踏跺低机位特写：按踏跺网格包围盒自动取景 */
import puppeteer from 'puppeteer-core'
const out = process.argv[2] || 'docs/render-step-closeup.png'
const b = await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'],defaultViewport:{width:1200,height:900}})
const p = await b.newPage(); await p.goto('http://127.0.0.1:5178/',{waitUntil:'networkidle2'}); await new Promise(r=>setTimeout(r,3600))
await p.evaluate(()=>{ const el=document.querySelector('aside.side'); if(el) el.style.display='none' })
const info = await p.evaluate(()=>{
  const { camera, controls, scene } = window.__aca || {}
  if (!camera || !controls) return null
  scene.updateMatrixWorld(true)
  let box = null, n = 0
  scene.traverse((o)=>{
    if (!o.isMesh || !o.geometry) return
    const g = o.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    const bb = g.boundingBox.clone().applyMatrix4(o.matrixWorld)
    // 踏跺：位于台明南侧（z 最小），且高度不超过台明高
    if (bb.max.z > -5.4 || bb.max.y > 1.0) return
    n++
    box = box ? box.union(bb) : bb.clone()
  })
  if (!box) return { n: 0 }
  const cx = (box.min.x + box.max.x) / 2
  const cz = (box.min.z + box.max.z) / 2
  const w = box.max.x - box.min.x
  const d = box.max.z - box.min.z
  const hh = box.max.y - box.min.y
  controls.target.set(cx, hh * 0.5, cz)
  camera.position.set(cx + w * 0.55, 2.6, cz - w * 1.9)
  camera.lookAt(controls.target)
  controls.update?.()
  return { n, min:[box.min.x,box.min.y,box.min.z].map(v=>+v.toFixed(2)), max:[box.max.x,box.max.y,box.max.z].map(v=>+v.toFixed(2)) }
})
await new Promise(r=>setTimeout(r,700))
await p.screenshot({ path: out })
console.log(JSON.stringify(info))
await b.close()
