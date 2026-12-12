/** 探斗栱 GLB 的节点/primitive/材质结构，判断能不能实例化 */
import { readFileSync } from 'node:fs'

function parseGlb(buf) {
  let off = 12
  let json = null
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32LE(off)
    const type = buf.readUInt32LE(off + 4)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'))
    off += 8 + len
  }
  return json
}

for (const f of ['fillgap-2', 'pillar-2', 'corner-2', 'balcony-fillgap-2', 'balcony-pillar-2']) {
  const j = parseGlb(readFileSync(`public/models/dg/${f}.glb`))
  const meshes = j.meshes ?? []
  const nodes = j.nodes ?? []
  const mats = (j.materials ?? []).map((m) => m.name ?? '(无名)')
  const texs = (j.textures ?? []).length
  const imgs = (j.images ?? []).map((i) => i.name ?? i.uri ?? `mime:${i.mimeType}`)
  let prims = 0
  let verts = 0
  let idx = 0
  for (const m of meshes)
    for (const p of m.primitives ?? []) {
      prims++
      const a = j.accessors[p.attributes.POSITION]
      verts += a.count
      if (p.indices !== undefined) idx += j.accessors[p.indices].count
    }
  // 每个 mesh 有几个 node 引用它（共用几何？）
  const meshRefs = new Map()
  for (const n of nodes) if (n.mesh !== undefined) meshRefs.set(n.mesh, (meshRefs.get(n.mesh) ?? 0) + 1)
  console.log(`\n=== ${f}.glb ===`)
  console.log(`  nodes ${nodes.length} | meshes ${meshes.length} | primitives ${prims} | 顶点 ${verts} | 三角形 ${idx / 3}`)
  console.log(`  materials ${mats.length} | textures ${texs} | images ${imgs.length}`)
  console.log(`  mesh 被 node 引用次数: ${[...meshRefs.values()].join(',')}`)
  console.log(`  材质: ${mats.slice(0, 8).join(' / ')}`)
  console.log(`  根节点: ${nodes.filter((n) => n.mesh !== undefined || (n.children ?? []).length).length} 个带 mesh/子节点`)
  const root = j.scenes?.[0]?.nodes ?? []
  for (const r of root) {
    const n = nodes[r]
    console.log(`    root[${r}] ${n.name ?? ''} t=${JSON.stringify(n.translation ?? [])} children=${(n.children ?? []).length}`)
  }
}
console.log('\nPROBE_DONE')
