/**
 * 回归：切屋顶形式后柱头科挑尖梁是否立刻按新的 tail 重建。
 * 背景：`DgKindLayer` 的 clone 池曾只依赖 `items.length`，支数不变但尾长变时
 * 留着旧几何；动一下「用斗栱」开关（支数 8→0→8）才重建，看起来像「梁丢了」。
 * 本脚本逐档切 `roof_style`，把「直接切换」的梁包围盒与「切一次斗栱开关」后对比。
 * 需先启动 dev server（`npm run dev`，端口 5178）。
 */
import puppeteer from 'puppeteer-core'
let bad = 0
const b = await puppeteer.launch({ executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless:true, args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'], defaultViewport:{width:1400,height:950} })
const p = await b.newPage()
p.on('pageerror', e=>console.log('[pageerror]', String(e).slice(0,200)))
await p.goto('http://127.0.0.1:5178/',{waitUntil:'domcontentloaded'})
await new Promise(r=>setTimeout(r,10000))
const setSel = (i,v) => p.evaluate(([i,v])=>{const s=document.querySelectorAll('select')[i];Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,String(v));s.dispatchEvent(new Event('change',{bubbles:true}))}, [i,v])
const setChk = (i,v) => p.evaluate(([i,v])=>{const s=document.querySelectorAll('input[type=checkbox]')[i];if(s.checked!==v)s.click()},[i,v])
await setSel(3,'all'); await new Promise(r=>setTimeout(r,1000))
const depths = () => p.evaluate(() => {
  const res={}
  window.__aca.scene.traverse(o=>{
    if(!o.name?.startsWith('dg.pillar'))return
    o.updateWorldMatrix(true,true)
    let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9]
    o.traverse(m=>{if(!m.isMesh)return;const pos=m.geometry.attributes.position,e=m.matrixWorld.elements;for(let i=0;i<pos.count;i++){const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);const wx=e[0]*x+e[4]*y+e[8]*z+e[12],wy=e[1]*x+e[5]*y+e[9]*z+e[13],wz=e[2]*x+e[6]*y+e[10]*z+e[14];mn=[Math.min(mn[0],wx),Math.min(mn[1],wy),Math.min(mn[2],wz)];mx=[Math.max(mx[0],wx),Math.max(mx[1],wy),Math.max(mx[2],wz)]}})
    res[o.name]=[+(mx[0]-mn[0]).toFixed(3),+(mx[1]-mn[1]).toFixed(3),+(mx[2]-mn[2]).toFixed(3)]
  })
  return res
})
for (const rs of ['1','2','3','4','6']) {
  await setSel(4,rs); await new Promise(r=>setTimeout(r,1800))
  const a=await depths()
  const d=await p.evaluate(()=>document.querySelectorAll('input[type=checkbox]')[3].checked)
  await setChk(3,!d); await new Promise(r=>setTimeout(r,1200)); await setChk(3,d); await new Promise(r=>setTimeout(r,2200))
  const c=await depths()
  const ok = JSON.stringify(a) === JSON.stringify(c)
  if (!ok) bad++
  const first = Object.keys(a)[0]
  console.log(`rs=${rs} 直接=${a[first]} 切dg后=${c[first]} ${ok ? 'OK' : '**DIFF**'}`)
}
await b.close()
if (bad) {
  console.error(`${bad} 档屋顶切换后梁几何未刷新`)
  process.exitCode = 1
}
