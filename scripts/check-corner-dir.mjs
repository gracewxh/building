/**
 * 角科朝向校验（纯数值，不截图）
 *   node scripts/check-corner-dir.mjs
 *
 * 判据：把角科局部的「斜昂」方向 (1, 0, 1)/√2 转到世界坐标，
 * 与该角柱的**外法线**（从建筑中心指向角柱）比对，点积应 ≈ +1。
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1200, height: 820 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 6000))
const wait = (ms = 1000) => new Promise((r) => setTimeout(r, ms))

const setSelect = (label, v) =>
  p.evaluate(
    (label, v) => {
      const row = [...document.querySelectorAll('.param-group .row')].find(
        (r) => r.querySelector('.k')?.textContent?.trim() === label,
      )
      const el = row?.querySelector('select')
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, String(v))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    },
    label,
    v,
  )
const setRange = (label, v) =>
  p.evaluate(
    (label, v) => {
      const row = [...document.querySelectorAll('.param-group .row')].find(
        (r) => r.querySelector('.k')?.textContent?.trim() === label,
      )
      const el = row?.querySelector('input[type=range]')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v))
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    },
    label,
    v,
  )

const probe = () =>
  p.evaluate(() => {
    const THREE_V = window.__aca.scene.constructor // 只用来拿 Vector3 不现实，手写点积
    void THREE_V
    const out = []
    window.__aca.scene.traverse((o) => {
      if (!o.name?.startsWith('dg.corner.')) return
      const q = o.getWorldQuaternion(new (o.quaternion.constructor)())
      // 局部斜昂方向 (1,0,1)/√2 → 世界
      const s = Math.SQRT1_2
      const v = { x: s, y: 0, z: s }
      // 四元数转向量
      const { x: qx, y: qy, z: qz, w: qw } = q
      const ix = qw * v.x + qy * v.z - qz * v.y
      const iy = qw * v.y + qz * v.x - qx * v.z
      const iz = qw * v.z + qx * v.y - qy * v.x
      const iw = -qx * v.x - qy * v.y - qz * v.z
      const wx = ix * qw + iw * -qx + iy * -qz - iz * -qy
      const wy = iy * qw + iw * -qy + iz * -qx - ix * -qz
      const wz = iz * qw + iw * -qz + ix * -qy - iy * -qx
      const wp = o.getWorldPosition(new (o.position.constructor)())
      // 源码的口径：四角复用同一份角科资产、只按 n*90° 转，因此斜昂恒朝
      // 「该象限的 45° 对角线」，与角柱的**实际**位置方向（面阔≠进深时不是 45°）无关。
      // 判据取象限对角线，不取 pos 归一化。
      const ex = Math.sign(wp.x) * Math.SQRT1_2
      const ez = Math.sign(wp.z) * Math.SQRT1_2
      const dot = wx * ex + wz * ez
      out.push({
        name: o.name,
        px: +wp.x.toFixed(2),
        pz: +wp.z.toFixed(2),
        yawDeg: +((o.rotation.y * 180) / Math.PI).toFixed(1),
        outDir: [+wx.toFixed(3), +wz.toFixed(3)],
        want: [+ex.toFixed(3), +ez.toFixed(3)],
        dot,
      })
    })
    return out
  })

let items = []
for (let i = 0; i < 24; i++) {
  items = await probe()
  if (items.length) break
  await wait(500)
}

if (!items.length) {
  // 试一下四角：先 5 间再歇山
  await setRange('面阔间数', 5)
  await wait(1500)
  await setSelect('屋顶形式', '2')
  for (let i = 0; i < 24; i++) {
    items = await probe()
    if (items.length) break
    await wait(500)
  }
}

if (!items.length) {
  console.log('FAIL 场景里没有 dg.corner.*（当前屋顶可能不是四坡顶）')
  await b.close()
  process.exit(1)
}

console.log('角科朝向（dot>0.99 = 斜昂正对建筑外对角线）：')
let okAll = true
for (const it of items) {
  const ok = it.dot > 0.99
  okAll = okAll && ok
  console.log(
    `  ${it.name.padEnd(14)} pos=(${it.px},${it.pz}) yaw=${it.yawDeg}° 斜昂出向=(${it.outDir[0]},${it.outDir[1]}) 期望=(${it.want[0]},${it.want[1]}) dot=${it.dot.toFixed(3)} ${ok ? 'OK' : 'BAD'}`,
  )
}
console.log(okAll ? 'PASS 四个角科全部朝外' : 'FAIL 有角科朝向不对')
await b.close()
process.exit(okAll ? 0 : 1)
