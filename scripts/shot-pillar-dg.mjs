/**
 * 柱头科专用资产落地效果：柱头科 + 挑尖梁 的立面 / 剖面 / 俯视（小 fov 近似正交）
 *   node scripts/shot-pillar-dg.mjs
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 950 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 200)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 6000))
const wait = (ms = 700) => new Promise((r) => setTimeout(r, ms))

const cam = (pos, tgt, fov) =>
  p.evaluate(
    ([pos, tgt, fov]) => {
      const { camera, controls } = window.__aca
      camera.fov = fov
      camera.updateProjectionMatrix()
      camera.position.set(pos[0], pos[1], pos[2])
      controls.target.set(tgt[0], tgt[1], tgt[2])
      camera.lookAt(tgt[0], tgt[1], tgt[2])
    },
    [pos, tgt, fov],
  )

const shot = async (path) => {
  await wait(700)
  await p.screenshot({ path, clip: { x: 0, y: 58, width: 1012, height: 830 } })
  console.log('->', path)
}

// 前檐柱头科在 (2.46, -4.58)，斗栱底面 = 台明 0.8 + 柱高 3.94 + 平板枋 0.128 = 4.868
const PX = 2.46
const PY = -4.58
const T = [PX, 5.25, PY]

// 1) 正立面（从檐外看，小 fov 拉平透视）
await cam([PX + 0.4, 5.3, PY - 26], T, 9)
await shot('docs/render-pillar-elev.png')

// 2) 剖面（沿 +x 看过去：柱头科的 y-z 断面，梁头在左、梁尾在右）
await cam([PX + 26, 5.3, PY], [PX, 5.3, PY], 4.5)
await shot('docs/render-pillar-section.png')

// 3) 斜俯视 45°：柱头科 + 挑尖梁 + 承接的桁
await cam([PX + 7, 8.4, PY - 7], T, 14)
await shot('docs/render-pillar-iso.png')

// 4) 俯视：柱头科与左右平身科
await cam([PX, 13, PY + 0.6], [PX, 5.2, PY], 13)
await shot('docs/render-pillar-plan.png')

// 5) 贴着挑尖梁梁头看（≈ 参考图视角：从檐外斜上方看梁头压在斗栱上）
await cam([PX + 3.4, 7.4, PY - 3.4], [PX, 5.5, PY - 0.2], 20)
await shot('docs/render-tiaojian-head.png')

await b.close()
