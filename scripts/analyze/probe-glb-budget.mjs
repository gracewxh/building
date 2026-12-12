/** 统计所有 GLB 的顶点/三角形/内嵌贴图字节，判断首屏解析成本的分布 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

function parseGlb(buf) {
  let off = 12
  let json = null
  let binLen = 0
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32LE(off)
    const type = buf.readUInt32LE(off + 4)
    if (type === 0x4e4f534a) json = JSON.parse(buf.subarray(off + 8, off + 8 + len).toString('utf8'))
    else if (type === 0x004e4942) binLen = len
    off += 8 + len
  }
  return { json, binLen }
}

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (f.endsWith('.glb')) out.push(p)
  }
  return out
}

const rows = []
let totalTris = 0
let totalBytes = 0
let totalTexBytes = 0
for (const file of walk('public/models')) {
  const buf = readFileSync(file)
  const { json, binLen } = parseGlb(buf)
  let verts = 0
  let tris = 0
  for (const m of json.meshes ?? [])
    for (const p of m.primitives ?? []) {
      verts += json.accessors[p.attributes.POSITION].count
      tris += p.indices !== undefined ? json.accessors[p.indices].count / 3 : json.accessors[p.attributes.POSITION].count / 3
    }
  const texBytes = (json.images ?? []).reduce((a, im) => {
    if (im.bufferView === undefined) return a
    return a + (json.bufferViews[im.bufferView].byteLength ?? 0)
  }, 0)
  totalTris += tris
  totalBytes += buf.length
  totalTexBytes += texBytes
  rows.push({ name: relative('public/models', file), kb: buf.length / 1024, verts, tris, texKb: texBytes / 1024, binKb: binLen / 1024 })
}

rows.sort((a, b) => b.kb - a.kb)
console.log(`${rows.length} 个 GLB | 合计 ${(totalBytes / 1048576).toFixed(1)} MB | 三角形 ${totalTris.toLocaleString()} | 内嵌贴图 ${(totalTexBytes / 1048576).toFixed(1)} MB\n`)
console.log('文件                          大小     顶点      三角形   内嵌贴图   二进制')
for (const r of rows.slice(0, 18))
  console.log(
    `${r.name.padEnd(28)} ${r.kb.toFixed(0).padStart(6)}KB ${r.verts.toLocaleString().padStart(8)} ${Math.round(r.tris).toLocaleString().padStart(9)} ${r.texKb.toFixed(0).padStart(8)}KB ${r.binKb.toFixed(0).padStart(7)}KB`,
  )
console.log(`\n几何占总字节 ${((totalBytes - totalTexBytes) / 1048576).toFixed(1)} MB / 贴图 ${(totalTexBytes / 1048576).toFixed(1)} MB`)
