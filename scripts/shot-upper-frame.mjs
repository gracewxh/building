import puppeteer from 'puppeteer-core'
const b=await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'],defaultViewport:{width:1400,height:950}})
const p=await b.newPage()
p.on('pageerror',e=>console.log('[pageerror]',String(e).slice(0,200)))
await p.goto('http://127.0.0.1:5178/',{waitUntil:'networkidle2'})
await new Promise(r=>setTimeout(r,7000))
const setSel=(i,v)=>p.evaluate(([i,v])=>{const s=document.querySelectorAll('select')[i];Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,String(v));s.dispatchEvent(new Event('change',{bubbles:true}))},[i,v])
const cam=(pos,tgt,fov)=>p.evaluate(([pos,tgt,fov])=>{const{camera,controls}=window.__aca;camera.fov=fov;camera.updateProjectionMatrix();camera.position.set(...pos);controls.target.set(...tgt);camera.lookAt(...tgt)},[pos,tgt,fov])
const shot=async(path)=>{await new Promise(r=>setTimeout(r,900));await p.screenshot({path,clip:{x:0,y:58,width:1012,height:830}});console.log('->',path)}
const counts=()=>p.evaluate(()=>{const o={beam:0,frame:0,tie:0};window.__aca.scene.traverse(x=>{if(x.name?.startsWith('beam.'))o.beam++;else if(x.name?.startsWith('frame.'))o.frame++;else if(x.name?.startsWith('tie.'))o.tie++});return o})
for(const [preset,name] of [['single','xuanshan'],['三间庑殿带月台','wudian'],['五间歇山','xieshan']]){
  await setSel(0,preset);await new Promise(r=>setTimeout(r,2500))
  console.log(name,JSON.stringify(await counts()))
  await cam([16,12,-18],[0,4,0],45);await shot(`docs/render-upper-${name}.png`)
}
await b.close()
