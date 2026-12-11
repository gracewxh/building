import puppeteer from 'puppeteer-core'
const b=await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'],defaultViewport:{width:1400,height:950}})
const p=await b.newPage()
p.on('pageerror',e=>console.log('[pageerror]',String(e).slice(0,200)))
await p.goto('http://127.0.0.1:5178/',{waitUntil:'domcontentloaded'})
await new Promise(r=>setTimeout(r,6000))
const setSel=(i,v)=>p.evaluate(([i,v])=>{const s=document.querySelectorAll('select')[i];Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,String(v));s.dispatchEvent(new Event('change',{bubbles:true}))},[i,v])
const cam=(pos,tgt,fov)=>p.evaluate(([pos,tgt,fov])=>{const{camera,controls}=window.__aca;camera.fov=fov;camera.updateProjectionMatrix();camera.position.set(...pos);controls.target.set(...tgt);camera.lookAt(...tgt);controls.update?.()},[pos,tgt,fov])
const shot=async(path)=>{await new Promise(r=>setTimeout(r,1200));await p.screenshot({path,clip:{x:0,y:58,width:1012,height:830}});console.log('->',path)}
await setSel(0,'三间庑殿带月台');await new Promise(r=>setTimeout(r,2200))
// 前檐正面：three 坐标 z≈6.5 是前檐(−Y方向在ACA，up映射后 z=ACA y)；相机从 +Z 远处低角度平视
await cam([5,8,-19],[0,4.6,-5.5],34);await shot('docs/render-fly-closeup.png')
await b.close()
