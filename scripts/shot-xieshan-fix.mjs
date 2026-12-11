import puppeteer from 'puppeteer-core'
const b=await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'],defaultViewport:{width:1400,height:950}})
const p=await b.newPage()
await p.goto('http://127.0.0.1:5178/',{waitUntil:'domcontentloaded'});await new Promise(r=>setTimeout(r,8000))
const setSel=(i,v)=>p.evaluate(([i,v])=>{const s=document.querySelectorAll('select')[i];Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,String(v));s.dispatchEvent(new Event('change',{bubbles:true}))},[i,v])
const cam=(pos,tgt,fov)=>p.evaluate(([pos,tgt,fov])=>{const{camera,controls}=window.__aca;camera.fov=fov;camera.updateProjectionMatrix();camera.position.set(...pos);controls.target.set(...tgt);camera.lookAt(...tgt);controls.update?.()},[pos,tgt,fov])
// 单体建筑 + 歇山（用户场景）
await setSel(0,'single');await new Promise(r=>setTimeout(r,1500))
await setSel(4,'歇山');await new Promise(r=>setTimeout(r,3000))
const clip={x:0,y:58,width:1012,height:830}
await cam([14,10,-16],[0,4,0],44);await new Promise(r=>setTimeout(r,1500))
await p.screenshot({path:'docs/render-xieshan-fix.png',clip})
console.log('-> docs/render-xieshan-fix.png')
await b.close()
