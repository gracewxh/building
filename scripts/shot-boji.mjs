/**
 * 歇山山面博脊定位截图。
 *
 * node scripts/shot-boji.mjs <预设名> <输出.png>
 *
 * 从 golden 读出该预设博脊的数据坐标，再用场景里 ridge_top 的世界高度
 * 反推该组合建筑的 y 偏移（重檐/楼阁整体抬高不同），据此对准山面。
 */
import { readFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const [,, preset = '七间重檐歇山', out = 'docs/render/boji.png'] = process.argv
const gold = JSON.parse(readFileSync(`docs/data/golden2/samples/${preset}.json`, 'utf8'))
const refs = new Map()
for (const c of Object.values(gold.calls ?? {})) for (const r of c.records ?? []) if (r.ret_ref) refs.set(r.ret_ref, r.ret)
const deref = (v, d = 0) => v && typeof v === 'object' && '__ref__' in v && refs.has(v.__ref__) && d < 3 ? deref(refs.get(v.__ref__), d + 1) : v
let dataZ = -Infinity, side = null
for (const r of gold.calls['dataRidge.getRidgeData'].records) {
  const items = deref(r.ret)
  const top = items.find((x) => x.type === 'ridge_top')
  const s = items.find((x) => x.type === 'ridge_side')
  if (top && top.location[2] > dataZ) { dataZ = top.location[2]; side = s }
}
if (!side) { console.error('golden 无 ridge_side'); process.exit(1) }
const bx = side.curve_points[0][0], bz = side.curve_points[0][2]
const byMid = side.curve_points[1][1] / 2

const b = await puppeteer.launch({ executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless:true, args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'], defaultViewport:{width:1200,height:850} })
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await p.goto('http://127.0.0.1:5178/', { waitUntil:'domcontentloaded' })
await new Promise(r=>setTimeout(r,7000))
const ids = await p.evaluate(() => [...document.querySelector('select').options].map(o=>o.value))
if (!ids.includes(preset)) { console.error('UI 无此预设:', preset); await b.close(); process.exit(1) }
await p.select('select', preset)
await new Promise(r=>setTimeout(r,3000))
const off = await p.evaluate(() => {
  let y = -Infinity
  window.__aca.scene.traverse((o) => {
    if (!/ridge_top\.batch/.test(o.name || '') || !o.isInstancedMesh) return
    const M = o.matrixWorld.constructor, m = new M()
    for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); const e = m.clone().premultiply(o.matrixWorld).elements; y = Math.max(y, e[13]) }
  })
  return y
})
const wy = bz + off - dataZ
console.log(preset, 'gold z', bz.toFixed(3), 'top z', dataZ.toFixed(3), 'offset', (off-dataZ).toFixed(3), 'world boji', [bx.toFixed(2), wy.toFixed(2), byMid.toFixed(2)])
await p.evaluate(([x,y,z]) => {
  const { camera, controls } = window.__aca
  camera.fov = 34; camera.updateProjectionMatrix()
  camera.position.set(x + 8, y + 4, z + 9)
  controls.target.set(x, y, z); camera.lookAt(x, y, z); controls.update?.()
}, [bx, wy, byMid])
await new Promise(r=>setTimeout(r,1000))
await p.screenshot({ path: out, clip: { x:0, y:58, width:830, height:780 } })
console.log('->', out)
await b.close()
