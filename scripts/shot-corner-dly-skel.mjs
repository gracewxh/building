import puppeteer from 'puppeteer-core'
const b=await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'],defaultViewport:{width:1400,height:950}})
const p=await b.newPage()
p.on('pageerror',e=>console.log('[pageerror]',String(e).slice(0,300)))
await p.goto('http://127.0.0.1:5178/',{waitUntil:'domcontentloaded'})
await new Promise(r=>setTimeout(r,9000))
const pick=(name)=>p.evaluate((name)=>{
  const s=document.querySelectorAll('select')[0]
  const opt=[...s.options].find(o=>o.textContent.trim()===name);if(!opt)return 'no-option'
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,opt.value)
  s.dispatchEvent(new Event('change',{bubbles:true}));return opt.value},name)
const hideGreen=()=>p.evaluate(()=>{const {scene}=window.__aca;scene.traverse(o=>{if(!o.isMesh||!o.material)return;const m=Array.isArray(o.material)?o.material[0]:o.material;const c=m.color;if(!c)return;if(c.g>0.28&&c.g>c.r*1.6&&c.g>c.b*1.15)o.visible=false})})
const autoCam=(dist,dy,fov)=>p.evaluate(([dist,dy,fov])=>{
  const {scene,camera,controls}=window.__aca;scene.updateMatrixWorld(true)
  let best=null
  scene.traverse(o=>{if(!o.isMesh||!o.geometry?.parameters)return;const pa=o.geometry.parameters
    if(!('width' in pa))return;const m=Array.isArray(o.material)?o.material[0]:o.material
    if(!m?.color||m.color.getHexString()!=='3f2c12')return;if(pa.height>1.2)return
    const v=new o.position.constructor();o.getWorldPosition(v)
    const score=v.x+v.z+v.y*0.7;if(!best||score>best.s)best={s:score,v:{x:v.x,y:v.y,z:v.z}}})
  if(!best)return null
  const c=best.v;camera.fov=fov;camera.updateProjectionMatrix()
  camera.position.set(c.x+dist,c.y+dy,c.z+dist)
  controls.target.set(c.x-0.8,c.y-0.35,c.z-0.8);camera.lookAt(controls.target);controls.update?.()
  return c},[dist,dy,fov])
const shot=async(path)=>{await new Promise(r=>setTimeout(r,1100));await p.screenshot({path,clip:{x:0,y:58,width:1012,height:830}});console.log('->',path)}
for (const [name,tag] of [['七间重檐歇山','xieshan7'],['三间庑殿带月台','wudian3']]) {
  await pick(name);await new Promise(r=>setTimeout(r,3200));await hideGreen()
  await autoCam(5.0,0.6,40);await shot(`docs/render-corner-dly-sk-${tag}.png`)
}
await b.close()
