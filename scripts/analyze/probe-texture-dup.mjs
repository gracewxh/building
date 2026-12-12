/** 按内容哈希统计 GLB 内嵌贴图的重复情况（判断「提取共享图集」能省多少） */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, relative } from 'node:path'

function parseGlb(buf) {
  let off = 12
  let json = null
  let bin = null
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32LE(off)
    const type = buf.readUInt32LE(off + 4)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'))
    else if (type === 0x004e4942) bin = data
    off += 8 + len
  }
  return { json, bin }
}

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (f.endsWith('.glb')) out.push(p)
  }
  return out
}

/** PNG 头里读宽高 */
function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)]
}

const byHash = new Map()
let totalTexBytes = 0
let files = 0
for (const file of walk('public/models')) {
  const { json, bin } = parseGlb(readFileSync(file))
  if (!json || !bin) continue
  files++
  for (const im of json.images ?? []) {
    if (im.bufferView === undefined) continue
    const bv = json.bufferViews[im.bufferView]
    const bytes = bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength)
    totalTexBytes += bytes.length
    const h = createHash('sha1').update(bytes).digest('hex').slice(0, 12)
    const px = pngSize(bytes)
    const e = byHash.get(h) ?? { kb: bytes.length / 1024, px, files: [] }
    e.files.push(relative('public/models', file))
    byHash.set(h, e)
  }
}

const uniq = [...byHash.entries()].sort((a, b) => b[1].kb * b[1].files.length - a[1].kb * a[1].files.length)
const uniqBytes = uniq.reduce((a, [, v]) => a + v.kb * 1024, 0)
console.log(`${files} 个 GLB | 内嵌贴图实例 ${uniq.reduce((a, [, v]) => a + v.files.length, 0)} 份 | 合计 ${(totalTexBytes / 1048576).toFixed(1)} MB`)
console.log(`唯一贴图 ${uniq.length} 张 | 去重后 ${(uniqBytes / 1048576).toFixed(1)} MB | 冗余 ${((1 - uniqBytes / totalTexBytes) * 100).toFixed(0)}%\n`)
console.log('唯一贴图（按浪费总量排序：单张 KB × 被嵌次数）')
for (const [h, v] of uniq.slice(0, 14))
  console.log(
    `  ${v.px ? v.px.join('×') : '?'}  ${v.kb.toFixed(0).padStart(6)} KB × ${String(v.files.length).padStart(2)} 份 = ${((v.kb * v.files.length) / 1024).toFixed(1).padStart(6)} MB   ${h}  ${v.files.slice(0, 3).join(' ')}${v.files.length > 3 ? ' …' : ''}`,
  )
