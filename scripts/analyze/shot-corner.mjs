/**
 * 屋脊交汇近景截图（调试用）
 *
 * 用法：
 *   node scripts/analyze/shot-corner.mjs [预设名片段] [out.png] [camX,camY,camZ] [tgtX,tgtY,tgtZ]
 */
import puppeteer from 'puppeteer-core'

const URL = process.env.SCENE_URL ?? 'http://127.0.0.1:5178/'
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const preset = process.argv[2] ?? '七间重檐'
const out = process.argv[3] ?? 'D:/tmp/corner.png'
const cam = (process.argv[4] ?? '9,7,10').split(',').map(Number)
const tgt = (process.argv[5] ?? '2,3.2,2').split(',').map(Number)
/** 可选：视场角（度）与像素密度（>1 截取细节时可放大） */
const fov = process.argv[6] ? Number(process.argv[6]) : 0
const dpr = process.argv[7] ? Number(process.argv[7]) : 1

const b = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--no-sandbox',
    `--user-data-dir=${process.env.TEMP ?? '.'}/wb-shot-corner`,
    '--window-size=1200,900',
  ],
  defaultViewport: { width: 1200, height: 900, deviceScaleFactor: dpr },
})
const page = await b.newPage()
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)))
page.on('console', (m) => {
  const t = m.text()
  if (/error|失败|NaN/i.test(t)) console.log('console', t.slice(0, 200))
})
await page.goto(URL, { waitUntil: 'domcontentloaded' })
const wait = (ms = 1200) => new Promise((r) => setTimeout(r, ms))
await wait()

for (let i = 0; i < 60; i++) {
  await wait(500)
  const n = await page.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n > 150) break
}

const target = await page.evaluate((p) => {
  const sel = document.querySelector('select')
  const opt = [...sel.options].find((o) => (o.textContent ?? '').includes(p))
  return opt ? { v: opt.value, t: opt.textContent.trim() } : null
}, preset)
if (target) {
  await page.evaluate((v) => {
    const sel = document.querySelector('select')
    sel.value = v
    sel.dispatchEvent(new Event('change', { bubbles: true }))
  }, target.v)
  console.log('预设:', target.t)
  await wait(1500)
  await wait(1500)
} else console.log('没找到预设', preset)

// 等资产落地
for (let i = 0; i < 40; i++) {
  const n = await page.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n > 400) break
  await wait(500)
}

const stats = await page.evaluate(() => {
  const out = []
  const M4 = window.__aca.scene.matrixWorld.constructor
  let lo = [1e9, 1e9, 1e9]
  let hi = [-1e9, -1e9, -1e9]
  window.__aca.scene.updateMatrixWorld(true)
  window.__aca.scene.traverse((o) => {
    if (!o.isMesh) return
    const g = o.geometry
    const p = g.getAttribute('position')
    if (!p) return
    const n = p.count
    const step = Math.max(1, Math.floor(n / 200))
    const mats = []
    if (o.isInstancedMesh) {
      const m = new M4()
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m)
        mats.push(new M4().multiplyMatrices(o.matrixWorld, m))
      }
    } else mats.push(o.matrixWorld)
    const box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]
    for (const m of mats) {
      const e = m.elements
      for (let i = 0; i < n; i += step) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
        const wx = e[0] * x + e[4] * y + e[8] * z + e[12]
        const wy = e[1] * x + e[5] * y + e[9] * z + e[13]
        const wz = e[2] * x + e[6] * y + e[10] * z + e[14]
        box[0] = Math.min(box[0], wx); box[3] = Math.max(box[3], wx)
        box[1] = Math.min(box[1], wy); box[4] = Math.max(box[4], wy)
        box[2] = Math.min(box[2], wz); box[5] = Math.max(box[5], wz)
      }
    }
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], box[k])
      hi[k] = Math.max(hi[k], box[k + 3])
    }
    if (!/^(ridge_|paoshou_)/.test(o.name) && o.name !== 'tile.cut') return
    out.push({
      name: o.name,
      inst: o.isInstancedMesh ? o.count : 0,
      verts: p.count,
      bb: box.map((v) => +v.toFixed(3)),
    })
  })
  return { rows: out, bbox: [...lo, ...hi].map((v) => +v.toFixed(2)) }
})
console.log('世界包围盒', stats.bbox.join(', '))
const stats2 = stats.rows
console.log('脊件网格:', stats2.length)
for (const s of stats2) console.log('  ', s.name, 'inst', s.inst, 'verts', s.verts, 'bb', s.bb.join(','))

// 取景：关掉控制器，直接摆相机
await page.evaluate(
  (c, t, f) => {
    const a = window.__aca
    if (!a) return
    if (a.controls) {
      a.controls.enabled = false
      if (a.controls.target) a.controls.target.set(...t)
    }
    if (f > 0) {
      a.camera.fov = f
      a.camera.updateProjectionMatrix()
    }
    a.camera.position.set(...c)
    a.camera.lookAt(...t)
    a.camera.updateMatrixWorld()
  },
  cam,
  tgt,
  fov,
)
await wait(800)
await page.screenshot({ path: out })
console.log('写出', out)
await b.close()
