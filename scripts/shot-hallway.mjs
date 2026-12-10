/** 廊步架前后对比（不隐藏面板，等模型完全加载） */
import puppeteer from 'puppeteer-core'
const b = await puppeteer.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'],defaultViewport:{width:1400,height:900}})
const p = await b.newPage(); await p.goto('http://127.0.0.1:5178/',{waitUntil:'networkidle2'}); await new Promise(r=>setTimeout(r,5000))
const cam = () => p.evaluate(()=>{ const c=window.__aca.camera; c.position.set(3,5.4,-30); c.lookAt(0,3.2,0) })
await cam(); await new Promise(r=>setTimeout(r,900)); await p.screenshot({path:'docs/render-hallway-a.png'})
await p.evaluate(()=>{ const r=[...document.querySelectorAll('.row.toggle')].find(r=>r.querySelector('.k')?.textContent?.trim()==='廊步架'); r.click() })
await new Promise(r=>setTimeout(r,1600))
await cam(); await new Promise(r=>setTimeout(r,700)); await p.screenshot({path:'docs/render-hallway-b.png'})
console.log(await p.evaluate(()=>window.__aca.camera.position.toArray().map(n=>+n.toFixed(2))))
await b.close()
