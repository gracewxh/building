/** 首屏冷/热加载对比：同一浏览器实例第二次 reload 会命中缓存 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 950 },
})
const p = await b.newPage()

const load = async (label) => {
  const t0 = Date.now()
  const bytes = { n: 0, total: 0, cached: 0 }
  const onRes = (r) => {
    if (!/\.(glb|png|jpg)$/i.test(r.url())) return
    bytes.n++
    const h = r.headers()['content-length']
    if (h) bytes.total += Number(h)
    if (r.fromCache?.()) bytes.cached++
  }
  p.on('response', onRes)
  await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })
  let prev = -1
  let st = 0
  for (let i = 0; i < 80; i++) {
    await new Promise((r) => setTimeout(r, 400))
    const n = await p.evaluate(() => {
      let c = 0
      window.__aca?.scene?.traverse((o) => o.isMesh && c++)
      return c
    })
    if (n > 0 && n === prev) {
      if (++st >= 2) break
    } else st = 0
    prev = n
  }
  p.off('response', onRes)
  const ms = Date.now() - t0
  console.log(
    `${label}: 就绪 ${ms} ms | 资产请求 ${bytes.n} 个 | 声明字节 ${(bytes.total / 1048576).toFixed(1)} MB | 缓存命中 ${bytes.cached}`,
  )
  return ms
}

await load('冷启动')
await load('热启动（同一实例 reload）')
await load('热启动 第2次')

// 再测一次「禁用缓存」下的耗时，隔离缓存因素
const p2 = await b.newPage()
await p2.setCacheEnabled(false)
await p2.goto('about:blank')
await p2.close()

await b.close()
