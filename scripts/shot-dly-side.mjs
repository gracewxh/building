import puppeteer from 'puppeteer-core'
const b=await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'],defaultViewport:{width:1400,height:950}})
const p=await b.newPage()
p.on('pageerror',e=>console.log('[pageerror]',String(e).slice(0,300)))
await p.goto('http://127.0.0.1:5178/',{waitUntil:'domcontentloaded'});await new Promise(r=>setTimeout(r,8000))
const setSel=(i,v)=>p.evaluate(([i,v])=>{const s=document.querySelectorAll('select')[i];Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,String(v));s.dispatchEvent(new Event('change',{bubbles:true}))},[i,v])
const cam=(pos,tgt,fov)=>p.evaluate(([pos,tgt,fov])=>{const{camera,controls}=window.__aca;camera.fov=fov;camera.updateProjectionMatrix();camera.position.set(...pos);controls.target.set(...tgt);camera.lookAt(...tgt);controls.update?.()},[pos,tgt,fov])
await setSel(0,'三间庑殿带月台');await new Promise(r=>setTimeout(r,3000))
// 侧面（两山）方向：从 +X 外侧看山面檐口大连檐
await cam([20,7,4],[6,3.2,2.5],46);await new Promise(r=>setTimeout(r,1500))
await p.screenshot({path:'docs/render-dly-side.png',clip:{x:0,y:58,width:1012,height:830}})
console.log('-> docs/render-dly-side.png')
await b.close()
