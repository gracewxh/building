import puppeteer from 'puppeteer-core'
const b=await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'],defaultViewport:{width:1400,height:950}})
const p=await b.newPage()
await p.goto('http://127.0.0.1:5178/',{waitUntil:'domcontentloaded'});await new Promise(r=>setTimeout(r,8000))
const setSel=(i,v)=>p.evaluate(([i,v])=>{const s=document.querySelectorAll('select')[i];Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,String(v));s.dispatchEvent(new Event('change',{bubbles:true}))},[i,v])
const cam=(pos,tgt,fov)=>p.evaluate(([pos,tgt,fov])=>{const{camera,controls}=window.__aca;camera.fov=fov;camera.updateProjectionMatrix();camera.position.set(...pos);controls.target.set(...tgt);camera.lookAt(...tgt);controls.update?.()},[pos,tgt,fov])
await setSel(0,'三间庑殿带月台');await new Promise(r=>setTimeout(r,3000))
// 正对前檐飞椽头（three z 负方向），从正前方稍高处平视椽头端面
await cam([0,4.5,-20],[0,4.2,-6.8],22);await new Promise(r=>setTimeout(r,1500))
await p.screenshot({path:'docs/render-fly-section.png',clip:{x:250,y:200,width:520,height:400}})
console.log('-> docs/render-fly-section.png')
await b.close()
