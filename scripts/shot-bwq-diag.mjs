/** 霸王拳角部斜视：沿「外法向 + 另一面外法向」45° 方向近景，看构件是否向外挑出柱面 */
import puppeteer from 'puppeteer-core'
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 1000 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })
await new Promise((r) => setTimeout(r, 9000))
const setRange = (label, val) => p.evaluate(([label, val]) => {
  const row = [...document.querySelectorAll('.row')].find((r) => r.querySelector('.k')?.textContent?.trim() === label)
  const el = row?.querySelector('input[type=range]'); if (!el) return 'no'
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(val))
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }))
  return el.value
}, [label, val])
const setSelect = (label, optText) => p.evaluate(([label, optText]) => {
  const row = [...document.querySelectorAll('.row')].find((r) => r.querySelector('.k')?.textContent?.trim() === label)
  const el = row?.querySelector('select'); if (!el) return 'no'
  const opt = [...el.options].find((o) => o.textContent.trim() === optText); if (!opt) return 'no-opt'
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, opt.value)
  el.dispatchEvent(new Event('change', { bubbles: true })); return opt.value
}, [label, optText])
const K = Number(process.env.K || 3); const J = Number(process.env.J || 3)
await setRange('面阔间数', K); await setRange('进深间数', J)
await new Promise((r) => setTimeout(r, 2500))
await setSelect('屋顶形式', process.env.ROOF || '悬山'); await new Promise((r) => setTimeout(r, 1500))
await setSelect('廊', process.env.LANG || '无'); await new Promise((r) => setTimeout(r, 2500))

const pick = await p.evaluate(() => {
  const { scene } = window.__aca
  const list = []
  scene.traverse((o) => {
    if (!o.name?.startsWith('bwq.')) return
    const v = new o.position.constructor(); o.getWorldPosition(v)
    const q = new o.quaternion.constructor(); o.getWorldQuaternion(q)
    const d = new o.position.constructor(1, 0, 0).applyQuaternion(q)
    list.push({ name: o.name, pos: [v.x, v.y, v.z], dir: [d.x, d.y, d.z] })
  })
  // 角部：|x|、|z| 同时最大的那件
  list.sort((a, c) => (Math.abs(c.pos[0]) + Math.abs(c.pos[2])) - (Math.abs(a.pos[0]) + Math.abs(a.pos[2])))
  const it = list[0]
  // 另一面外法向：与 dir 垂直的水平轴，指向远离原点
  const perp = [Math.abs(it.dir[2]) > 0.5 ? 1 : 0, 0, Math.abs(it.dir[2]) > 0.5 ? 0 : 1]
  const sgn = Math.sign(it.pos[0] * perp[0] + it.pos[2] * perp[2]) || 1
  return { ...it, perp: [perp[0] * sgn, 0, perp[2] * sgn] }
})
console.log('pick', JSON.stringify(pick))
const D = Number(process.env.D || 3)
const camPos = [
  pick.pos[0] + (pick.dir[0] * 0.75 + pick.perp[0] * 0.75) * D,
  pick.pos[1] + 1.0,
  pick.pos[2] + (pick.dir[2] * 0.75 + pick.perp[2] * 0.75) * D,
]
const tgt = [pick.pos[0] + pick.dir[0] * 0.12, pick.pos[1] - 0.12, pick.pos[2] + pick.dir[2] * 0.12]
await p.evaluate(([pos, t]) => {
  const { camera, controls } = window.__aca
  camera.fov = 20; camera.updateProjectionMatrix(); camera.position.set(...pos)
  controls.target.set(...t); camera.lookAt(...t); controls.update?.()
}, [camPos, tgt])
await new Promise((r) => setTimeout(r, 1200))
await p.screenshot({ path: process.env.OUT || 'docs/render-bwq-diag.png', clip: { x: 0, y: 58, width: 1000, height: 900 } })
console.log('-> docs/render-bwq-diag.png')
await b.close()
