import puppeteer from 'puppeteer-core'
const b=await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'],defaultViewport:{width:1400,height:950}})
const p=await b.newPage()
await p.goto('http://127.0.0.1:5178/',{waitUntil:'networkidle2'});await new Promise(r=>setTimeout(r,6000))
const setSel=(i,v)=>p.evaluate(([i,v])=>{const s=document.querySelectorAll('select')[i];Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,String(v));s.dispatchEvent(new Event('change',{bubbles:true}))},[i,v])
const cam=(pos,tgt,fov)=>p.evaluate(([pos,tgt,fov])=>{const{camera,controls}=window.__aca;camera.fov=fov;camera.updateProjectionMatrix();camera.position.set(...pos);controls.target.set(...tgt);camera.lookAt(...tgt);controls.update?.()},[pos,tgt,fov])
await setSel(0,'三间庑殿带月台');await new Promise(r=>setTimeout(r,2200))
// 低角度侧视翼角：从檐外斜下方看角梁起翘
await cam([14,4,14],[8,5,6],40)
await new Promise(r=>setTimeout(r,1200))
await p.screenshot({path:'docs/render-jiaoliang-side.png',clip:{x:0,y:58,width:1012,height:830}})
console.log('-> docs/render-jiaoliang-side.png')
await b.close()
