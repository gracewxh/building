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
/**
 * 梁系进深跨度（米）：按**变体**取所有 part 里最长的那个（挑尖梁跨整个进深）。
 *
 * 合批后每朵只有空锚点（`dg.<id>`，无 mesh），几何在 `dgbatch.pillar.<tail>.<part>`
 * 的 InstancedMesh 上 —— 所以这里读批几何的 z 包围盒 × 实例缩放。
 * 变体键就是 tail（`toFixed(4)`），直接体现「梁按哪根 tail 拉伸」。
 */
const depths = () => p.evaluate(() => {
  const res = {}
  window.__aca.scene.traverse((o) => {
    if (!o.isInstancedMesh || !(o.name || '').startsWith('dgbatch.')) return
    if (o.userData.kind !== 'pillar') return
    const g = o.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    const bb = g.boundingBox
    const e = o.instanceMatrix.array
    // 局部 z 轴的世界长度 = 矩阵第三列长度（等比缩放，三列同值）
    const sz = Math.hypot(e[8], e[9], e[10])
    const span = +((bb.max.z - bb.min.z) * sz).toFixed(3)
    const key = `pillar.tail=${o.userData.variant}`
    res[key] = Math.max(res[key] ?? -1, span)
  })
  return res
})
for (const rs of ['1','2','3','4','6']) {
  await setSel(4,rs); await new Promise(r=>setTimeout(r,1800))
  const a=await depths()
  const d=await p.evaluate(()=>document.querySelectorAll('input[type=checkbox]')[3].checked)
  await setChk(3,!d); await new Promise(r=>setTimeout(r,1200)); await setChk(3,d); await new Promise(r=>setTimeout(r,2200))
  const c=await depths()
  const keys = Object.keys(a)
  // 读不到任何批 ⇒ 判据失效，必须报错而不是「两边都是空所以 OK」
  const ok = keys.length > 0 && JSON.stringify(a) === JSON.stringify(c)
  if (!ok) bad++
  console.log(`rs=${rs} ${JSON.stringify(a)} | 切dg后 ${JSON.stringify(c)} ${ok ? 'OK' : '**DIFF**'}`)
}
await b.close()
if (bad) {
  console.error(`${bad} 档屋顶切换后梁几何未刷新`)
  process.exitCode = 1
}
