/** 组合样例截图：node scripts/shot-combo.mjs "<样例名片段>" <输出.png> [拉远倍数] */
import puppeteer from 'puppeteer-core'
const [,, sel = '抱厦', out = 'docs/render-combo.png', f = '1'] = process.argv
const b = await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'],defaultViewport:{width:1200,height:850}})
const p = await b.newPage(); await p.goto('http://127.0.0.1:5178/',{waitUntil:'domcontentloaded',timeout:60000}); await new Promise(r=>setTimeout(r,9000))
const ids = await p.evaluate(()=>[...document.querySelector('select').options].map(o=>o.value))
const id = ids.find(v=>v.includes(sel)) || ids[1]
await p.select('select', id); await new Promise(r=>setTimeout(r,2600))
if (Number(f) !== 1) await p.evaluate((k)=>{const {camera,controls}=window.__aca; const t=controls.target
  camera.position.set(t.x+(camera.position.x-t.x)*k, t.y+(camera.position.y-t.y)*k, t.z+(camera.position.z-t.z)*k); controls.update?.()}, Number(f))
if (process.env.CAM) {
  const cam = JSON.parse(process.env.CAM)
  const tgt = process.env.TGT ? JSON.parse(process.env.TGT) : [0, 3, 0]
  const fov = Number(process.env.FOV || 40)
  await p.evaluate(([pos, t, f]) => {
    const { camera, controls } = window.__aca
    camera.fov = f; camera.updateProjectionMatrix(); camera.position.set(...pos)
    controls.target.set(...t); camera.lookAt(...t); controls.update?.()
  }, [cam, tgt, fov])
  await new Promise(r=>setTimeout(r,900))
}
await new Promise(r=>setTimeout(r,700))
await p.screenshot({path:out}); console.log(id,'->',out)
await b.close()
