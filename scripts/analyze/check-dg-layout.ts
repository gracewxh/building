/**
 * 斗栱布局自检：朵数 / 对称性 / 平身科不压柱头 / 平板枋长度
 *   npx tsx scripts/analyze/check-dg-layout.ts
 */
import { DEFAULT_BDATA, getDougongLayout, netXList, netYList, type BData } from '../../src/core/spec/index'

const cases: { name: string; patch: Partial<BData> }[] = [
  { name: '3间悬山(默认)', patch: {} },
  { name: '5间歇山', patch: { roof_style: 2, x_rooms: 5, x_1: 4.4, x_2: 3.52, x_3: 3.52, y_rooms: 3, y_1: 7.92, y_2: 1.76 } },
  { name: '3间悬山 前廊', patch: { use_hallway: true, hallway_side: 'front', y_rooms: 3, y_1: 7.92, y_2: 1.76 } },
  { name: '3间悬山 无斗栱', patch: { use_dg: false } },
  { name: '3间悬山 无平板枋', patch: { use_pingbanfang: false } },
]

for (const { name, patch } of cases) {
  const b = { ...DEFAULT_BDATA, ...patch }
  const L = getDougongLayout(b)
  const nx = netXList(b)
  const ny = netYList(b)
  const cnt = (k: string) => L.items.filter((i) => i.kind === k).length
  console.log(`\n=== ${name}  roof_style=${b.roof_style} use_dg=${b.use_dg}`)
  console.log(`  netX=${nx.map((v) => v.toFixed(2)).join(',')}  netY=${ny.map((v) => v.toFixed(2)).join(',')}`)
  console.log(`  baseZ=${L.baseZ.toFixed(3)}  角科${cnt('corner')} 柱头科${cnt('pillar')} 平身科${cnt('fillgap')}`)

  // 1. 对称性：每条 placement 必须在镜像轴上找到配对
  const keys = new Set(L.items.map((i) => `${i.kind}|${i.x.toFixed(4)}|${i.y.toFixed(4)}`))
  const asym = L.items.filter((i) => {
    const k = i.kind === 'fillgap' || i.kind === 'pillar'
      ? (i.mirrorY
        ? `${i.kind}|${i.x.toFixed(4)}|${(-i.y).toFixed(4)}`
        : `${i.kind}|${(-i.x).toFixed(4)}|${i.y.toFixed(4)}`)
      : ''
    return k ? !keys.has(k) : false
  })
  console.log(`  对称性: ${asym.length === 0 ? 'OK' : 'FAIL ' + asym.map((a) => a.id).join(',')}`)

  // 2. 平身科不得压在柱头科上（同侧同列最近距离）
  const pillars = L.items.filter((i) => i.kind === 'pillar' || i.kind === 'corner')
  let worst = Infinity
  let worstId = ''
  for (const f of L.items.filter((i) => i.kind === 'fillgap')) {
    for (const p of pillars) {
      const d = Math.hypot(f.x - p.x, f.y - p.y)
      if (d < worst) { worst = d; worstId = `${f.id}↔${p.id}` }
    }
  }
  console.log(`  最近补间↔柱头距离: ${worst.toFixed(3)} m  (${worstId})`)

  // 3. 平板枋尺寸
  for (const p of L.pingbanfang) {
    console.log(`  平板枋 rz=${((p.rz * 180) / Math.PI).toFixed(0)}° 中心(${p.cx.toFixed(2)},${p.cy.toFixed(2)},${p.cz.toFixed(3)}) 长${p.lx.toFixed(2)} 宽${p.lw.toFixed(3)} 高${p.lh.toFixed(3)}${p.cutHalf !== undefined ? ` 裁${p.cutHalf.toFixed(2)}` : ''}`)
  }

  // 4. 平身科逐间分布
  const byBay = new Map<string, number>()
  for (const f of L.items.filter((i) => i.kind === 'fillgap')) {
    const k = f.id.split('.').slice(0, 3).join('.')
    byBay.set(k, (byBay.get(k) ?? 0) + 1)
  }
  console.log('  平身科分布:', [...byBay].map(([k, v]) => `${k}×${v}`).join(' '))
}
