import { COMBO_PRESETS } from '../../src/core/spec/index'
for (const p of COMBO_PRESETS) {
  const first = p.instances[0].b
  console.log(
    p.id.padEnd(28),
    p.label.padEnd(14),
    'hallway=' + first.hallway_side,
    'xR=' + first.x_rooms,
    'yR=' + first.y_rooms,
    'inst=' + p.instances.length,
  )
}
