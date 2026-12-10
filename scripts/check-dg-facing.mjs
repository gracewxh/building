/**
 * 斗栱朝向校验（纯数值，不截图）
 *   node scripts/check-dg-facing.mjs
 *
 * 资产事实：`fillgap-*.glb` 的昂嘴在局部 **+z**（最低 0.25 m 内顶点 +z 524 / −z 431，
 * 最远 +z 0.724 / −z 0.709），`corner-*.glb` 的斜昂在局部 **(+x, +z)** 对角线。
 * 所以判据：把该方向转到世界坐标，与「该朵的外法线」点积应 ≈ +1。
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1000, height: 700 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 7000))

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

const probe = () =>
  p.evaluate(() => {
    const out = []
    window.__aca.scene.traverse((o) => {
      const n = o.name
      if (!n?.startsWith('dg.')) return
      const kind = n.split('.')[1]
      if (!['pillar', 'fillgap', 'corner'].includes(kind)) return
      const q = o.getWorldQuaternion(new (o.quaternion.constructor)())
      const isCorner = kind === 'corner'
      const s = Math.SQRT1_2
      const v = isCorner ? { x: s, y: 0, z: s } : { x: 0, y: 0, z: 1 }
      const { x: qx, y: qy, z: qz, w: qw } = q
      const ix = qw * v.x + qy * v.z - qz * v.y
      const iy = qw * v.y + qz * v.x - qx * v.z
      const iz = qw * v.z + qx * v.y - qy * v.x
      const iw = -qx * v.x - qy * v.y - qz * v.z
      const wx = ix * qw + iw * -qx + iy * -qz - iz * -qy
      const wz = iz * qw + iw * -qz + ix * -qy - iy * -qx
      const wp = o.getWorldPosition(new (o.position.constructor)())
      // 外法线：檐面看 z，山面看 x，角科取对角线
      let ex = 0
      let ez = 0
      if (isCorner) {
        ex = Math.sign(wp.x) * Math.SQRT1_2
        ez = Math.sign(wp.z) * Math.SQRT1_2
      } else if (n.includes('.side.')) {
        ex = Math.sign(wp.x)
      } else {
        ez = Math.sign(wp.z)
      }
      out.push({
        name: n,
        x: +wp.x.toFixed(2),
        z: +wp.z.toFixed(2),
        rotY: +((o.rotation.y * 180) / Math.PI).toFixed(0),
        dot: +(wx * ex + wz * ez).toFixed(3),
      })
    })
    return out
  })

const check = async (label) => {
  let items = []
  for (let i = 0; i < 30; i++) {
    items = await probe()
    if (items.filter((x) => x.name.startsWith('dg.corner.')).length || !label.includes('歇山')) break
    await new Promise((r) => setTimeout(r, 600))
  }
  const bad = items.filter((x) => x.dot < 0.99)
  const byKind = {}
  for (const x of items) byKind[x.name.split('.')[1]] = (byKind[x.name.split('.')[1]] || 0) + 1
  console.log(
    `\n${label}: ${JSON.stringify(byKind)}  朝向异常 ${bad.length}/${items.length}`,
  )
  if (bad.length) {
    for (const x of bad.slice(0, 6)) console.log(`   BAD ${x.name} pos=(${x.x},${x.z}) rotY=${x.rotY}° dot=${x.dot}`)
  }
  return bad.length
}

let fails = 0
fails += await check('3 间悬山')

await setSelect('屋顶形式', '2')
await new Promise((r) => setTimeout(r, 1500))
fails += await check('3 间歇山')

await setSelect('屋顶形式', '1')
await new Promise((r) => setTimeout(r, 1500))
fails += await check('3 间庑殿')

console.log(fails === 0 ? '\nPASS 所有斗栱昂嘴朝外' : `\nFAIL ${fails} 朵朝向不对`)
await b.close()
process.exit(fails === 0 ? 0 : 1)
