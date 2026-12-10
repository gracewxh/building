/**
 * 参数面板（参数化阶段）
 * ---------------------------------------------------------------------------
 * 把 BData 里最能改变建筑形态的字段做成声明式控件。
 * 改动通过 `onChange(patch)` 写回 BData，上层用 useMemo 自动重算
 * 柱网 / 檩位 / 椽件 / 台明 / 柱，重建整栋建筑。
 *
 * 分「重建级」和「局部级」两组：
 *   · 重建级（间数、斗口、柱高…）：改了整栋重算；
 *   · 局部级（颜色、瓦作…）：只影响外观，暂不暴露。
 */
import { useMemo } from 'react'
import { getFloorGrid, matchStepSide, type BData } from '../core/spec'

type NumKey = {
  [K in keyof BData]: BData[K] extends number ? K : never
}[keyof BData]

interface NumParam {
  key: NumKey
  label: string
  min: number
  max: number
  step: number
  /** 显示单位 / 换算（如 mm、间） */
  unit?: string
  scale?: number
  note?: string
}

interface BoolParam {
  key: { [K in keyof BData]: BData[K] extends boolean ? K : never }[keyof BData]
  label: string
  note?: string
}

interface SelectParam {
  key: keyof BData
  label: string
  options: { v: string | number; label: string }[]
  note?: string
}

interface Group {
  title: string
  nums?: NumParam[]
  bools?: BoolParam[]
  /** 枚举/字符串档位统一走 select */
  selects?: SelectParam[]
}

const GROUPS: Group[] = [
  {
    title: '模数与尺度',
    nums: [
      { key: 'DK', label: '斗口', min: 0.04, max: 0.12, step: 0.001, unit: 'mm', scale: 1000 },
      { key: 'pillar_height', label: '柱高', min: 2, max: 7, step: 0.05, unit: 'm' },
      { key: 'pillar_diameter', label: '柱径', min: 0.2, max: 0.7, step: 0.01, unit: 'm' },
      { key: 'pillar_insert', label: '柱插入', min: -2, max: 0, step: 0.05, unit: 'm', note: '楼阁插柱（负值）' },
    ],
  },
  {
    title: '台基与踏跺',
    nums: [
      { key: 'platform_height', label: '台明高', min: 0, max: 1.5, step: 0.05, unit: 'm' },
      { key: 'platform_extend', label: '台明出', min: 0.2, max: 2, step: 0.05, unit: 'm' },
      { key: 'step_width', label: '踏跺宽', min: 0.3, max: 1, step: 0.05, note: '占开间比例' },
    ],
    selects: [
      {
        key: 'step_side',
        label: '踏跺位置',
        options: [
          { v: 'none', label: '无' },
          { v: 'front', label: '南（前檐）' },
          { v: 'front_back', label: '南北' },
          { v: 'east_west', label: '东西' },
          { v: 'all', label: '四周' },
          { v: 'custom', label: '自定义（点选）' },
        ],
      },
      {
        key: 'step_span',
        label: '踏跺分布',
        options: [
          { v: 'center', label: '明间一座' },
          { v: 'each', label: '每间一座' },
        ],
      },
    ],
  },
  {
    title: '柱网（面阔 / 进深）',
    nums: [
      { key: 'x_rooms', label: '面阔间数', min: 1, max: 9, step: 2, unit: '间', note: '奇数档 1/3/5/7/9' },
      { key: 'x_1', label: '明间', min: 1.2, max: 6, step: 0.05, unit: 'm' },
      { key: 'x_2', label: '次间', min: 1, max: 5, step: 0.05, unit: 'm' },
      { key: 'x_3', label: '梢间', min: 1, max: 5, step: 0.05, unit: 'm' },
      { key: 'x_4', label: '尽间', min: 1, max: 5, step: 0.05, unit: 'm' },
      { key: 'y_rooms', label: '进深间数', min: 1, max: 9, step: 1, unit: '间' },
      { key: 'y_1', label: '进深明间', min: 1, max: 5, step: 0.05, unit: 'm' },
      { key: 'y_2', label: '进深次间', min: 0.8, max: 4, step: 0.05, unit: 'm' },
      { key: 'y_3', label: '进深梢间', min: 0.8, max: 4, step: 0.05, unit: 'm' },
    ],
    /**
     * `use_hallway`（源码 data.py:680「做廊步架」/ panel.py:1357「廊间举架做法」）
     * 归到柱网组：它不改屋顶几何，只把**金柱**升到金桁、让外圈成廊，
     * 而「前后廊 / 周围廊」不是开关，是柱网自己决定的（见下方说明）。
     */
    bools: [{ key: 'use_hallway', label: '廊步架', note: '金柱升到金桁' }],
  },
  {
    title: '屋顶与举架',
    selects: [
      {
        key: 'roof_style',
        label: '屋顶形式',
        options: [
          { v: 1, label: '庑殿' },
          { v: 2, label: '歇山' },
          { v: 3, label: '悬山' },
          { v: 4, label: '硬山' },
          { v: 5, label: '重檐腰檐' },
          { v: 6, label: '卷棚' },
          { v: 7, label: '硬山卷棚' },
          { v: 8, label: '卷棚勾连搭' },
        ],
      },
    ],
    nums: [
      { key: 'roof_height', label: '举高', min: 0.5, max: 8, step: 0.1, unit: 'm' },
      { key: 'juzhe', label: '举架法', min: 0, max: 3, step: 1, note: '0=清式 1/2/3=宋式等' },
      { key: 'juzhe_var', label: '举架递变', min: 0, max: 0.3, step: 0.01 },
      { key: 'chong', label: '出冲', min: 0, max: 8, step: 0.1, unit: 'DK' },
      { key: 'qiqiao', label: '起翘椽数', min: 0, max: 8, step: 1, unit: '根' },
      { key: 'tuishan', label: '推山', min: 0.5, max: 1.5, step: 0.05 },
      { key: 'shoushan', label: '收山', min: 0, max: 3, step: 0.05, unit: 'm' },
      { key: 'rafter_count', label: '架数基数', min: 2, max: 14, step: 2, note: '实际架数 = 值÷2' },
      { key: 'luding_rafterspan', label: '腰檐步架总长', min: 1, max: 12, step: 0.1, unit: 'm', note: '仅重檐腰檐' },
      { key: 'liangtou', label: '梁头', min: 0, max: 1, step: 0.05, note: '仔角梁伸出' },
    ],
    bools: [
      { key: 'use_flyrafter', label: '飞椽', note: '关掉只剩檐椽' },
      { key: 'use_double_eave', label: '重檐' },
      { key: 'use_pie', label: '撇椽', note: '翼角椽排布' },
    ],
  },
  {
    title: '斗栱',
    bools: [
      { key: 'use_dg', label: '用斗栱' },
      { key: 'use_pingbanfang', label: '平板枋', note: '柱高 +2DK' },
      { key: 'dg_withbeam', label: '斗栱带梁', note: '金桁垫板' },
    ],
    nums: [
      { key: 'dg_style', label: '斗栱做法', min: 0, max: 6, step: 1 },
      { key: 'dg_gap', label: '攒当', min: 0.2, max: 1.5, step: 0.02, unit: 'm' },
    ],
  },
]

/** 组合模式下不可编辑的字段：柱网是拼接实测结果，改了会破坏子建筑拼接 */
const COMBO_LOCKED = new Set<string>([
  'x_rooms', 'x_1', 'x_2', 'x_3', 'x_4',
  'y_rooms', 'y_1', 'y_2', 'y_3',
  // 组合楼阁的楼层插入是拼装层级的一部分，改了会破坏上下层关系
  'pillar_insert',
])

export function ParamPanel({
  b,
  onChange,
  onReset,
  comboMode,
}: {
  b: BData
  onChange: (patch: Partial<BData>) => void
  onReset: () => void
  /** 组合模式：柱网类字段锁定，其余标量参数仍可联动到所有子实例 */
  comboMode?: boolean
}) {
  /** 某字段当前是否禁用 */
  const locked = (key: string) => !!(comboMode && COMBO_LOCKED.has(key))
  /**
   * 「踏跺位置」的真实状态从 `step_list` 反推：逐间点选出来的表如果恰好等于
   * 某一档批量结果，就显示那一档（而不是永远停在"自定义"）。
   */
  const grid = useMemo(() => getFloorGrid(b), [b])
  const stepSideShown = useMemo(() => matchStepSide(b, grid.netX, grid.netY), [b, grid])
  const valueOf = (key: keyof BData) => (key === 'step_side' ? stepSideShown : b[key])
  /**
   * 源头门控（panel.py:1357）：进深 <3 间时柱网没有内圈金柱，「廊间举架做法」在
   * 原版面板里直接不显示。这里改成禁用 + 说明，免得勾了没反应还以为坏了。
   */
  const blocked = (key: string) => locked(key) || (key === 'use_hallway' && b.y_rooms < 3)
  /**
   * 廊的形态**不是独立参数**：进深 ≥3 间 = 有金柱圈 = 前后廊；面阔也 ≥3 间 →
   * 两山同样有廊 = 周围廊。源码就是靠柱网判的（buildFloor.__buildCCFang 要求
   * x_rooms≥3 且 y_rooms≥3），所以这里只做反推说明，不另开开关。
   */
  const hallNote =
    b.y_rooms < 3
      ? '进深 < 3 间：柱网没有金柱圈，廊步架无处可做'
      : !b.use_hallway
        ? '未做廊步架。勾选后金柱升到金桁，前后各成一间廊'
        : b.x_rooms >= 3
          ? '周围廊：前后廊 + 两山廊，四面各一间（金柱通高到金桁）'
          : '前后廊：面阔 < 3 间，两山没有廊间'
  return (
    <section className="sec">
      <div className="sec-head">
        参数编辑
        <button className="param-reset" onClick={onReset} title="恢复默认参数">
          重置
        </button>
      </div>
      <div className="sec-body">
        {comboMode && (
          <div className="hint">
            组合模式：斗口/柱高/举架/屋顶形式等会同步到所有子建筑；
            柱网（面阔/进深）与楼阁插柱为拼接实测值，已锁定。
          </div>
        )}
        {GROUPS.map((grp) => (
          <div className="param-group" key={grp.title}>
            <div className="param-group-title">{grp.title}</div>
            {grp.selects?.map((e) => {
              const cur = valueOf(e.key)
              const isNum = typeof cur === 'number'
              return (
                <div className="row" key={String(e.key)}>
                  <span className="k">{e.label}</span>
                  <select
                    value={String(cur)}
                    disabled={locked(String(e.key))}
                    onChange={(ev) =>
                      onChange({
                        [e.key]: isNum ? Number(ev.target.value) : ev.target.value,
                      } as Partial<BData>)
                    }
                  >
                    {e.options.map((o) => (
                      <option key={String(o.v)} value={String(o.v)}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  {e.note && <span className="note">{e.note}</span>}
                </div>
              )
            })}
            {grp.nums?.map((p) => {
              const raw = b[p.key] as number
              const shown = p.scale ? raw * p.scale : raw
              return (
                <div className="row" key={p.key}>
                  <span className="k">{p.label}</span>
                  <input
                    type="range"
                    min={p.min}
                    max={p.max}
                    step={p.step}
                    value={raw}
                    disabled={locked(p.key)}
                    onChange={(ev) => onChange({ [p.key]: Number(ev.target.value) } as Partial<BData>)}
                  />
                  <b className="v">
                    {shown.toFixed(p.step < 0.01 ? 3 : p.scale ? 0 : 2)}
                    {p.unit ? <span className="unit"> {p.unit}</span> : null}
                  </b>
                  {p.note && <span className="note">{p.note}</span>}
                </div>
              )
            })}
            {grp.bools?.map((p) => {
              const dis = blocked(p.key)
              return (
                <label className={`row toggle${dis ? ' is-off' : ''}`} key={p.key}>
                  <span className="k">{p.label}</span>
                  <input
                    type="checkbox"
                    checked={b[p.key] as boolean}
                    disabled={dis}
                    onChange={(ev) => {
                      if (dis) return
                      onChange({ [p.key]: ev.target.checked } as Partial<BData>)
                    }}
                  />
                  <span className="sw" />
                  {p.note && <span className="note">{p.note}</span>}
                </label>
              )
            })}
            {grp.title === '柱网（面阔 / 进深）' && <div className="row-note">{hallNote}</div>}
          </div>
        ))}
      </div>
    </section>
  )
}
