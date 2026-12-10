/**
 * 增量更新正确性测试：改参数后检查 three.js 场景对象是否真的变化。
 * 验证 memo 比较器没有漏依赖字段（漏了会出现"滑块动了但建筑不变"）。
 *
 * 用法：node scripts/test-incremental.mjs [url]
 */
import puppeteer from 'puppeteer-core'

const url = process.argv[2] || 'http://127.0.0.1:5178/'
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1600, height: 1000 },
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(url, { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 3000))

const setParam = (label, value) =>
  page.evaluate(
    ({ label, value }) => {
      const row = [...document.querySelectorAll('.param-group .row')].find(
        (r) => r.querySelector('.k')?.textContent?.trim() === label,
      )
      const input = row?.querySelector('input[type=range]')
      if (!input) return false
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, String(value))
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    },
    { label, value },
  )

/** 场景指纹：真柱数 + 柱身世界高度最大值 + 屋顶层组 Y + 所有 Line 顶点数之和 */
const fingerprint = () =>
  page.evaluate(() => {
    // @ts-ignore
    const scene = window.__aca?.scene
    if (!scene) return null
    scene.updateMatrixWorld(true)
    let maxBodyH = 0
    let lineVerts = 0
    let roofY = 0
    let pillarCount = 0
    scene.traverse((o) => {
      // 柱身现在是 GLB 资产（不是 CylinderGeometry），按世界包围盒识别：
      // 细高构件（高 > 1.5 且 平面尺寸 < 高的一半）才算柱身，排除柱头彩画带/柱础/台明
      if (o.isMesh && o.geometry) {
        const g = o.geometry
        if (!g.boundingBox) g.computeBoundingBox()
        const bb = g.boundingBox.clone().applyMatrix4(o.matrixWorld)
        const h = bb.max.y - bb.min.y
        const foot = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z)
        if (h > 1.5 && foot < h * 0.5) {
          pillarCount++
          if (h > maxBodyH) maxBodyH = h
        }
      }
      if (o.isLine || o.isLine2) {
        const g = o.geometry
        if (g?.attributes?.position) lineVerts += g.attributes.position.count
      }
      if (o.isGroup && o.position.y > 1 && o.children.length >= 2) roofY = o.position.y
    })
    return { maxBodyH: +maxBodyH.toFixed(3), roofY: +roofY.toFixed(3), lineVerts, pillarCount }
  })

const cases = [
  // [标签, 原值, 新值, 指纹字段, 说明]
  ['柱高', 3.944, 5.2, 'maxBodyH', '改柱高 → 柱身高度变化'],
  ['柱高', 3.944, 5.2, 'roofY', '改柱高 → 屋顶层整体抬升'],
  ['面阔间数', 3, 5, 'lineVerts', '改面阔间数 → 柱网轴线/椽线顶点数变化'],
  // 回归：曾因 pillar_net 写死 3 间柱位表，增加间数时新柱位变预留柱（台明变宽但柱不增）
  ['面阔间数', 3, 5, 'pillarCount', '增加间数 → 真柱数量 16→24'],
  ['面阔间数', 5, 1, 'pillarCount', '减少间数 → 真柱数量 24→8'],
  ['架数基数', 6, 10, 'lineVerts', '改架数 → 椽线顶点数变化'],
]

const results = []
for (const [label, from, to, field, note] of cases) {
  await setParam(label, from)
  await new Promise((r) => setTimeout(r, 350))
  const before = await fingerprint()
  await setParam(label, to)
  await new Promise((r) => setTimeout(r, 450))
  const after = await fingerprint()
  const changed = before && after && before[field] !== after[field]
  results.push({ label, field, before: before?.[field], after: after?.[field], changed, note })
  console.log(
    `${changed ? 'OK  ' : 'FAIL'} ${note}: ${field} ${before?.[field]} -> ${after?.[field]}`,
  )
}

const allOk = results.every((r) => r.changed) && errors.length === 0
console.log(allOk ? 'PASS 增量更新正确性' : `FAIL errors=${JSON.stringify(errors)}`)
await browser.close()
process.exit(allOk ? 0 : 1)
