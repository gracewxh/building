import puppeteer from 'puppeteer-core'
const b=await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'],defaultViewport:{width:1400,height:950}})
const p=await b.newPage()
p.on('pageerror',e=>console.log('[pageerror]',String(e).slice(0,200)))
p.on('console',m=>{const t=m.text();if(t.includes('error')||t.includes('Error'))console.log('[console]',t.slice(0,200))})
await p.goto('http://127.0.0.1:5178/',{waitUntil:'networkidle2'})
await new Promise(r=>setTimeout(r,7000))
const setSel=(i,v)=>p.evaluate(([i,v])=>{const s=document.querySelectorAll('select')[i];Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,String(v));s.dispatchEvent(new Event('change',{bubbles:true}))},[i,v])
const cam=(pos,tgt,fov)=>p.evaluate(([pos,tgt,fov])=>{const{camera,controls}=window.__aca;camera.fov=fov;camera.updateProjectionMatrix();camera.position.set(...pos);controls.target.set(...tgt);camera.lookAt(...tgt);controls.update?.()},[pos,tgt,fov])
const shot=async(path)=>{await new Promise(r=>setTimeout(r,1200));await p.screenshot({path,clip:{x:0,y:58,width:1012,height:830}});console.log('->',path)}
// 统计实体网格：cylinder/box 由 PurlinSolid/RafterSolidMesh 生成（无 name），按几何类型粗计
const stat=()=>p.evaluate(()=>{let cyl=0,box=0,line=0;window.__aca.scene.traverse(x=>{if(x.isMesh){const t=x.geometry?.type;if(t==='CylinderGeometry')cyl++;else if(t==='BoxGeometry')box++}else if(x.isLine)line++});return{cyl,box,line}})
for(const [preset,name] of [['single','xuanshan'],['三间庑殿带月台','wudian'],['五间歇山','xieshan']]){
  await setSel(0,preset);await new Promise(r=>setTimeout(r,2500))
  console.log(name,JSON.stringify(await stat()))
  await cam([16,13,-19],[0,4,0],46);await shot(`docs/render-solid-${name}.png`)
}
await b.close()
