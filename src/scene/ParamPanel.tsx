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
import {
  getFloorGrid,
  matchStepSide,
  outerBayKeyX,
  outerBayKeyY,
  shoushanLimit,
  type BData,
} from '../core/spec'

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
  options: { v: string | number; label: string; disabled?: boolean }[]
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
      { key: 'x_3', label: '梢间', min: 1, max: 6, step: 0.05, unit: 'm' },
      { key: 'x_4', label: '尽间', min: 1, max: 5, step: 0.05, unit: 'm' },
      { key: 'y_rooms', label: '进深间数', min: 1, max: 9, step: 1, unit: '间' },
      { key: 'y_1', label: '进深明间', min: 1, max: 5, step: 0.05, unit: 'm' },
      { key: 'y_2', label: '进深次间', min: 0.8, max: 4, step: 0.05, unit: 'm' },
      { key: 'y_3', label: '进深梢间', min: 0.8, max: 4, step: 0.05, unit: 'm' },
    ],
    /**
     * 廊（源码 `data.py:680` 的 `use_hallway`「做廊步架」）。
     * 原版只有「有/没有」，柱高上不区分哪一面——金柱圈托同一层金桁，必须同高
     * （docs/34 的 golden 矩阵 + docs/45）。本层按用户要求做成逐面枚举，
     * 「面」决定廊间构件（穿插枋/抱头梁）出在哪一边，柱高分档仍是檐柱圈/金柱圈。
     */
    selects: [
      {
        key: 'hallway_side',
        label: '廊',
        options: [
          { v: 'none', label: '无' },
          { v: 'front', label: '前廊（南）' },
          { v: 'back', label: '后廊（北）' },
          { v: 'front_back', label: '前后廊' },
          { v: 'east_west', label: '两山廊（左右）' },
          { v: 'all', label: '周围廊' },
        ],
      },
    ],
  },
  {
    title: '屋顶与举架',
    selects: [
      {
        key: 'roof_style',
        label: '屋顶形式',
        note: '「平坐」是楼阁的平台层：需开斗栱且出跳 > 0，无檩椽瓦面',
        options: [
          { v: 1, label: '庑殿' },
          { v: 2, label: '歇山' },
          { v: 3, label: '悬山' },
          { v: 4, label: '硬山' },
          { v: 5, label: '盝顶' },
          { v: 6, label: '悬山卷棚' },
          { v: 7, label: '硬山卷棚' },
          { v: 8, label: '歇山卷棚顶' },
          // 9 = 平坐（ROOF_BALCONY）：不是屋顶，而是楼阁腰部的平台层
          // （buildBalcony.py：楼板 + 挂檐板 + 地栿 + 栏杆），见 docs/51。
          { v: 9, label: '平坐' },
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
      { key: 'luding_rafterspan', label: '檐步架总长', min: 1, max: 12, step: 0.1, unit: 'm', note: '仅盝顶/下檐' },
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
      { key: 'dg_gap', label: '攒当', min: 0.2, max: 1.5, step: 0.02, unit: 'm' },
    ],
    selects: [
      {
        // 六档按 DOUGONG_TABLE 顺序（dougong.ts），与 public/models/dg/*-{0..5}.glb 下标一一对应
        key: 'dg_style',
        label: '斗栱做法',
        options: [
          { v: 0, label: '一斗三升' },
          { v: 1, label: '斗口单昂' },
          { v: 2, label: '单翘单昂' },
          { v: 3, label: '斗口重昂' },
          { v: 4, label: '单翘重昂' },
          { v: 5, label: '宋·四铺作' },
        ],
      },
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
   * 廊宽（= 廊占的那一间的间宽）。
   *
   * 源码没有「廊宽」这个参数：廊永远占柱网最外一圈，宽度就是最外一间的间宽
   * （`data.py:356-419` 的累加顺序；`data.py:485` 尽间说明「做四面廊一般取 2 攒斗栱」）。
   * 所以这里不新增字段，只把「现在廊占的是哪一间」翻出来，让用户能直接改它，
   * 保证柱网 / 檩位 / 台明 / 柱高的口径始终只有一个数。
   */
  const corridor = useMemo(() => {
    const hasDepth =
      b.hallway_side === 'front' ||
      b.hallway_side === 'back' ||
      b.hallway_side === 'front_back' ||
      b.hallway_side === 'all'
    const hasSide = b.hallway_side === 'east_west' || b.hallway_side === 'all'
    const depthKey = outerBayKeyY(b)
    const sideKey = outerBayKeyX(b)
    const LABEL: Record<string, string> = {
      x_1: '明间', x_2: '次间', x_3: '梢间', x_4: '尽间',
      y_1: '进深明间', y_2: '进深次间', y_3: '进深梢间',
    }
    /** 与上面 nums 里同一字段的滑块范围保持一致，避免两处控件量程不一样 */
    const RANGE: Record<string, [number, number]> = {
      x_1: [1.2, 6], x_2: [1, 5], x_3: [1, 6], x_4: [1, 5],
      y_1: [1, 5], y_2: [0.8, 4], y_3: [0.8, 4],
    }
    return { hasDepth, hasSide, depthKey, sideKey, label: LABEL, range: RANGE }
  }, [b])
  /**
   * 源头门控（panel.py:1357）：进深 <3 间时柱网没有内圈金柱，
   * 原版面板连「廊间举架做法」这一行都不显示。这里改成选项不可选 + 说明。
   */
  const blocked = (key: string) => locked(key)
  /** 廊的档位在当前柱网下是否可用（金柱圈必须存在：前后档要进深，两山档还要面阔） */
  const hallOptionOff = (v: string) => {
    if (v === 'none') return false
    if (v === 'east_west') return b.x_rooms < 3 || b.y_rooms < 3
    return b.y_rooms < 3
  }
  /**
   * 廊的形态说明。柱高只有两档：外圈檐柱 / 内圈金柱（金柱托同一层金桁，必须同高）。
   * `hallway_side` 的面只决定廊间构件（穿插枋/抱头梁）出在哪一边（docs/45）。
   */
  const hallNote = (() => {
    const hs = b.hallway_side
    if (hs === 'none') {
      return b.y_rooms < 3
        ? '进深 < 3 间：柱网没有金柱圈，做不了廊'
        : '不做廊步架：金柱与檐柱通高'
    }
    if (hs === 'east_west') {
      if (b.x_rooms < 3 || b.y_rooms < 3) {
        return '当前柱网不足（面阔、进深都要 ≥3 间才有金柱列），这一档不生效'
      }
    } else if (b.y_rooms < 3) {
      return '当前进深 < 3 间，这一档不生效（没有金柱圈）'
    }
    /** 2 坡（悬山/硬山/卷棚族）：山面是山墙，柱高上没有山面廊 */
    const twoSlope = [3, 4, 6, 7, 8].includes(b.roof_style)
    if (twoSlope && (hs === 'east_west' || hs === 'all')) {
      return hs === 'east_west'
        ? '两山廊：悬山/硬山山面是山墙，柱高按前后廊（山墙柱同金柱高），山面只加廊间枋'
        : '周围廊：悬山/硬山只在前后出廊，山墙柱同金柱高'
    }
    switch (hs) {
      case 'front':
        return '前廊（南）：南面出廊，檐柱圈只有前檐一排；内圈金柱升到金桁'
      case 'back':
        return '后廊（北）：北面出廊，檐柱圈只有后檐一排；内圈金柱升到金桁'
      case 'front_back':
        return '前后廊：南、北各一间，内圈金柱升到金桁'
      case 'east_west':
        return '两山廊（左右）：最外一圈檐柱环通，内圈金柱（x、y 都内圈）升到金桁'
      default:
        return b.x_rooms >= 3
          ? '周围廊：四面各一间，内圈金柱全部升到金桁'
          : '周围廊（面阔 < 3 间，实际只有前后廊）'
    }
  })()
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
            {grp.nums?.map((p) => {
              const raw = b[p.key] as number
              // 收山：上限由源码 shoushanLimit 决定（山花板不得收过最外一榀梁架），
              // 随屋顶形式 / 架数 / 斗口动态变化，滑块直接卡在该值上。
              const isShou = p.key === 'shoushan'
              const lim = isShou ? shoushanLimit(b) : Infinity
              const maxUp = isShou && Number.isFinite(lim)
                ? Math.max(p.min, Math.min(p.max, Math.floor(lim / p.step + 1e-9) * p.step))
                : p.max
              const rawUp = isShou ? Math.min(raw, maxUp) : raw
              const shown = p.scale ? rawUp * p.scale : rawUp
              return (
                <div className="row" key={p.key}>
                  <span className="k">{p.label}</span>
                  <input
                    type="range"
                    min={p.min}
                    max={maxUp}
                    step={p.step}
                    value={rawUp}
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
                      <option
                        key={String(o.v)}
                        value={String(o.v)}
                        disabled={o.disabled ?? (e.key === 'hallway_side' && hallOptionOff(String(o.v)))}
                      >
                        {o.label}
                      </option>
                    ))}
                  </select>
                  {e.note && <span className="note">{e.note}</span>}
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
            {grp.title === '柱网（面阔 / 进深）' && (corridor.hasDepth || corridor.hasSide) && (
              <div className="corridor-box">
                <div className="corridor-head">
                  廊宽
                  <span>廊占柱网最外一间，改动等于改该间间宽</span>
                </div>
                {corridor.hasDepth && (
                  <div className="row">
                    <span className="k">廊深（前后）</span>
                    <input
                      type="range"
                      min={corridor.range[corridor.depthKey][0]}
                      max={corridor.range[corridor.depthKey][1]}
                      step={0.05}
                      value={b[corridor.depthKey] as number}
                      disabled={locked(corridor.depthKey)}
                      onChange={(ev) =>
                        onChange({ [corridor.depthKey]: Number(ev.target.value) } as Partial<BData>)
                      }
                    />
                    <b className="v">
                      {(b[corridor.depthKey] as number).toFixed(2)}
                      <span className="unit"> m</span>
                    </b>
                    <span className="note">= {corridor.label[corridor.depthKey]}</span>
                  </div>
                )}
                {corridor.hasSide && (
                  <div className="row">
                    <span className="k">廊宽（两山）</span>
                    <input
                      type="range"
                      min={corridor.range[corridor.sideKey][0]}
                      max={corridor.range[corridor.sideKey][1]}
                      step={0.05}
                      value={b[corridor.sideKey] as number}
                      disabled={locked(corridor.sideKey)}
                      onChange={(ev) =>
                        onChange({ [corridor.sideKey]: Number(ev.target.value) } as Partial<BData>)
                      }
                    />
                    <b className="v">
                      {(b[corridor.sideKey] as number).toFixed(2)}
                      <span className="unit"> m</span>
                    </b>
                    <span className="note">= {corridor.label[corridor.sideKey]}</span>
                  </div>
                )}
              </div>
            )}
            {grp.title === '柱网（面阔 / 进深）' && <div className="row-note">{hallNote}</div>}
          </div>
        ))}
      </div>
    </section>
  )
}
