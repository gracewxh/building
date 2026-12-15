/**
 * 应用外壳
 * ---------------------------------------------------------------------------
 * 旧的自研几何实现（`build/*`、`core/roof.ts` 等）已于 2026-12-09 整体移除，
 * 归档在 `_archive/legacy-v1-2026-12-09/`。
 *
 * 当前已接入 `core/spec` 严格复刻层的台明实体、柱网柱实体，
 * 檩位 / 椽件仍以中心线显示，用来肉眼确认「反推公式」的剖面形状。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Stage } from './scene/Stage'
import { ParamPanel } from './scene/ParamPanel'
import { PresetPanel } from './scene/PresetPanel'
import {
  COMBO_PRESETS,
  DEFAULT_BDATA,
  normalizeBData,
  getBawangquanData,
  getCornerRafterData,
  getEfangData,
  getFloorGrid,
  getQuetiData,
  getPurlinPos,
  getPillarData,
  getRafterData,
  getTaimingData,
  resolveDougong,
  derivedDougongSize,
  clampShoushan,
  purlinStepCount,
  buildStepList,
  normalizeStepId,
  parseStepList,
  pruneStepList,
  stepDirOf,
  toggleStepId,
  type BData,
} from './core/spec'

const ROOF_NAME: Record<number, string> = {
  1: '庑殿',
  2: '歇山',
  3: '悬山',
  4: '硬山',
  5: '盝顶',
  6: '悬山卷棚',
  7: '硬山卷棚',
  8: '歇山卷棚顶',
  9: '平坐',
}

/**
 * 组合模式允许联动的标量字段。注意这只是**白名单**：
 * 不是「动一次就把这些字段全下发一遍」——组合预设里各子实例本来就可能不同
 * （七间重檐歇山：下檐 rs=5 盝顶、上檐 rs=2 歇山），全量下发会把上檐的
 * 屋顶形式、架数、斗栱等一起改成下檐的值，屋面整层消失（用户：调收山就坏）。
 */
const COMBO_SAFE_KEYS = [
  'DK', 'pillar_height', 'pillar_diameter', 'platform_height', 'platform_extend',
  'roof_height', 'juzhe', 'juzhe_var', 'chong', 'qiqiao', 'tuishan', 'shoushan',
  'roof_style', 'use_flyrafter', 'use_double_eave', 'use_dg', 'dg_style', 'dg_gap',
  // 第二批活参数（插柱 pillar_insert 属拼装层级，故不在此列）
  'rafter_count', 'luding_rafterspan', 'liangtou',
  'hallway_side', 'use_pie', 'use_pingbanfang', 'dg_withbeam',
  // 踏跺：跟着各子建筑自己的台明走（docs/33）
  'step_side', 'step_span', 'step_width',
] as const

export default function App() {
  /** 可编辑参数：单体模式下这就是唯一的 BData 来源 */
  const [params, setParams] = useState<BData>({ ...DEFAULT_BDATA, roof_style: 3 })
  const [presetId, setPresetId] = useState('single')
  /** 记录用户是否动过参数（组合模式据此决定是否覆盖实测实例） */
  const [dirty, setDirty] = useState(false)
  /** 真正被用户改过的字段：组合模式只联动这些，未改的保留各子实例实测值 */
  const [changedKeys, setChangedKeys] = useState<readonly (keyof BData)[]>([])
  const preset = useMemo(() => COMBO_PRESETS.find((p) => p.id === presetId), [presetId])
  /**
   * 切换样例 = 换一份编辑基线。用显式函数而非 useEffect：
   * 这样「载入预设」时 setPresetId 与 setParams 一起提交，不会被 effect 二次覆盖。
   */
  const selectPreset = (id: string) => {
    const target = COMBO_PRESETS.find((p) => p.id === id)
    setPresetId(id)
    setParams(target ? { ...target.instances[0].b } : { ...DEFAULT_BDATA, roof_style: 3 })
    setDirty(false)
    setChangedKeys([])
  }
  /** 载入预设：恢复样例与完整参数（导入文件可能缺字段，先归一） */
  const loadPreset = (raw: BData, id: string) => {
    const target = COMBO_PRESETS.find((p) => p.id === id)
    setPresetId(COMBO_PRESETS.some((p) => p.id === id) ? id : 'single')
    setParams(normalizeBData({ ...(target?.instances[0].b ?? DEFAULT_BDATA), ...raw }))
    // 导入的是完整快照：按用户确认的整份参数下发，而不是只下发改动项
    setDirty(true)
    setChangedKeys(COMBO_SAFE_KEYS)
  }
  const b = params
  /** 踏跺点选：已选柱位（最多 2 根）与操作提示 */
  const [picked, setPicked] = useState<string[]>([])
  /** 白模（素色 + 关阴影）：纯显示开关，不进 BData，不影响任何 spec 计算 */
  const [clay, setClay] = useState(false)
  const [tip, setTip] = useState('')
  const tipTimer = useRef<number | undefined>(undefined)
  const flashTip = useCallback((msg: string) => {
    setTip(msg)
    window.clearTimeout(tipTimer.current)
    tipTimer.current = window.setTimeout(() => setTip(''), 2800)
  }, [])
  useEffect(() => () => window.clearTimeout(tipTimer.current), [])
  // 切换样例 / 载入预设时清空未完成的选择
  useEffect(() => {
    setPicked([])
  }, [presetId])

  /** 更新单个参数并让整栋建筑重算（柱网/檩位/椽件都由 useMemo 派生） */
  const patchParams = useCallback((patch: Partial<BData>) => {
    setDirty(true)
    // 只记这次真正改的键；组合模式据此保留各子实例原本不同的字段
    const keys = Object.keys(patch) as (keyof BData)[]
    if (patch.dg_style !== undefined || patch.DK !== undefined) {
      keys.push('dg_height', 'dg_extend')
    }
    setChangedKeys((prev) => [...new Set([...prev, ...keys])])
    setParams((prev) => {
      const next = { ...prev, ...patch }
      // 换斗栱档 → 回写 dg_height / dg_extend（否则桁按旧档、枋按新档，桁浮在枋上）
      if (patch.dg_style !== undefined) Object.assign(next, derivedDougongSize(next))
      // 改 DK / 缩放时同理（三者都由表 × dg_scale 派生）
      if (patch.DK !== undefined && patch.dg_style === undefined) {
        Object.assign(next, derivedDougongSize(next))
      }
      /**
       * 改开间数时柱网会变，柱位表必须跟着回写（pyd 同语义），
       * 否则新出现的柱位不在旧表里 → 生成预留柱而不是真柱。
       * `pillar_hide`（月台/无柱）保持原样。
       */
      if (
        (patch.x_rooms !== undefined || patch.y_rooms !== undefined) &&
        next.pillar_net !== 'pillar_hide'
      ) {
        next.pillar_net = 'auto'
      }
      /**
       * 踏跺表同步（docs/33）：
       * · 下拉改了位置/分布 → 按整排重写 step_list
       * · 改开间数 → 已有的 id 可能越界，裁掉非法项
       * · `custom`（逐间点选）不被下拉覆盖
       */
      // 廊：hallway_side 是真相，use_hallway 供檩位/步架读取，必须同步回写
      if (patch.hallway_side !== undefined) {
        next.use_hallway = patch.hallway_side !== 'none'
      }
      const netChanged = patch.x_rooms !== undefined || patch.y_rooms !== undefined
      if (patch.step_side !== undefined || patch.step_span !== undefined || netChanged) {
        const g = getFloorGrid(next)
        next.step_list =
          next.step_side === 'custom'
            ? pruneStepList(next, g.netX, g.netY)
            : buildStepList(next, g.netX, g.netY)
      }
      return next
    })
  }, [])

  /**
   * 点柱子 = 选柱位；选到第 2 根相邻檐柱时，在柱间**加/删踏跺**
   * （对应 Blender `aca.add_step`：先选 2 根柱子再执行，见 docs/33）。
   *
   * 依赖表故意留空：回调里要用的 `picked / params / preset` 全部走 ref，
   * 否则每次改参数都会生成新函数 → PillarGrid 的 memo 失效 → 柱网整棵重渲染。
   */
  const pickedRef = useRef(picked)
  pickedRef.current = picked
  const paramsRef = useRef(params)
  paramsRef.current = params
  const presetRef = useRef(preset)
  presetRef.current = preset
  const pickPillar = useCallback(
    (id: string) => {
      if (presetRef.current) {
        flashTip('组合建筑有多套柱网，请用「踏跺位置」下拉批量设置')
        return
      }
      const picked = pickedRef.current
      const params = paramsRef.current
      if (picked.length === 0) {
        setPicked([id])
        flashTip(`已选 ${id}（1/2），再点相邻的一根檐柱 → 加/删踏跺`)
        return
      }
      if (picked[0] === id) {
        setPicked([])
        return
      }
      const a = picked[0]
      const grid = getFloorGrid(params)
      const dir = stepDirOf(a, id, grid.netX.length - 1, grid.netY.length - 1)
      if (!dir) {
        flashTip(`${a} 与 ${id} 不相邻或不在外檐线上，加不了踏跺`)
        setPicked([])
        return
      }
      const key = normalizeStepId(a, id)
      const exists = parseStepList(params.step_list).some(
        ([p, q]) => normalizeStepId(p, q) === key,
      )
      patchParams({
        step_list: toggleStepId(params.step_list, a, id),
        step_side: 'custom',
      })
      flashTip(exists ? `已删除踏跺 ${key}` : `已添加踏跺 ${key}`)
      setPicked([])
    },
    [flashTip, patchParams],
  )

  /**
   * 组合模式参数联动：**只下发用户真正改过的字段**。
   *
   * 以前这里把整张白名单从「第一个子建筑」拷给所有子实例；组合预设里各层
   * 本来就可能不同（七间重檐歇山下檐 rs=5 盝顶、上檐 rs=2 歇山），于是动
   * 任何参数（包括收山）都会把上檐屋顶形式改成下檐的，整层屋面消失。
   * netX/netY 仍是 golden 实测的拼接结果，不重算。
   */
  const comboInstances = useMemo(() => {
    if (!preset || !dirty) return preset?.instances
    const patch = Object.fromEntries(
      COMBO_SAFE_KEYS.filter((k) => changedKeys.includes(k)).map((k) => [k, params[k]]),
    ) as Partial<BData>
    return preset.instances.map((inst) => {
      const nb = { ...inst.b, ...patch }
      // 换档后各子建筑按**自己的** dg_scale 重算派生量（组合预设里各层缩放可能不同）
      if (patch.dg_style !== undefined || patch.DK !== undefined) {
        Object.assign(nb, derivedDougongSize(nb))
      }
      // 廊的派生布尔要跟着 hallway_side 走，否则檩位（读 use_hallway）不同步
      if (patch.hallway_side !== undefined) {
        nb.use_hallway = patch.hallway_side !== 'none'
      }
      // 源码 getPurlinPos 超限时就地回写收山；逐子建筑按自己的限值夹取，
      // 不能把第一个子建筑（常是腰檐，限值 ∞）的值原样塞给歇山上檐。
      nb.shoushan = clampShoushan(nb)
      // 踏跺表要按**各子建筑自己的柱网**重算，不能共用一个字符串
      if (patch.step_side !== undefined || patch.step_span !== undefined) {
        if (nb.step_side !== 'custom') {
          nb.step_list = buildStepList(nb, inst.netX, inst.netY)
        }
      }
      return { ...inst, b: nb }
    })
  }, [preset, params, dirty, changedKeys])

  const resetParams = () => {
    setParams(preset ? { ...preset.instances[0].b } : { ...DEFAULT_BDATA, roof_style: 3 })
    setDirty(false)
    setChangedKeys([])
  }
  const pts = useMemo(() => getPurlinPos(b), [b])
  const g = useMemo(() => getFloorGrid(b), [b])
  const dg = useMemo(() => resolveDougong(b), [b])
  const n = useMemo(() => purlinStepCount(b), [b])
  const raf = useMemo(() => getRafterData(b, pts), [b, pts])
  // 翼角椽在 pyd 里属于 `getCornerRafterData`，与 `getRafterData` 分开返回
  const cnr = useMemo(() => getCornerRafterData(b, pts, raf), [b, pts, raf])
  /** `getCornerRafterData` 的返回里还有 1 件 `corner_rafter_curve`（翼角定位线，非实体），计数要剔掉 */
  const cnrCnt = useMemo(() => cnr.filter((x) => x.type === 'corner_rafter').length, [cnr])
  const cfrCnt = useMemo(() => cnr.filter((x) => x.type === 'corner_flyrafter').length, [cnr])
  const pick = (t: string, side: 'FB' | 'LR') =>
    raf.filter((r) => r.type === t && (r.side ?? 'FB') === side)
  const count = (t: string, side: 'FB' | 'LR' = 'FB') => pick(t, side)[0]?.array?.count ?? 0
  /** 某类件的**件数**（不是阵列份数） */
  const cntOf = (t: string) => raf.filter((r) => r.type === t).length
  /** 柱网柱件（diff:pillar 59/59） */
  const pillars = useMemo(() => getPillarData(b, g.netX, g.netY), [b, g])
  const cntPillar = (t: string) => pillars.filter((x) => x.type === t).length
  /** 台明件（diff:platform 40/40；含 mirror 前的原始数据） */
  const taiming = useMemo(() => getTaimingData(b, g.netX, g.netY), [b, g])
  /** 柱间枋（diff:fang 48/57 · 字段 100%）与雀替（diff:queti 57/57） */
  const fangs = useMemo(() => getEfangData(b, g.netX, g.netY), [b, g])
  const quetis = useMemo(() => getQuetiData(b, g.netX, g.netY), [b, g])
  const bwqs = useMemo(() => getBawangquanData(b, g.netX, g.netY), [b, g])
  const cntFang = (t: string) => fangs.filter((x) => x.type === t).length
  /** 前后檐椽当（全屋统一，取檐椽行的阵列步长） */
  const gap = Math.abs(pick('rafter_yan', 'FB')[0]?.array?.offset[1] ?? 0)
  /** 两山椽当（另一套，由山面宽度单独分配） */
  const gapLr = Math.abs(pick('rafter_yan', 'LR')[0]?.array?.offset[1] ?? 0)
  const hasLr = pick('rafter_yan', 'LR').length > 0

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <div className="mark">ACA</div>
          <div>
            <strong>筑韵古建 · Web 程序化生成器</strong>
            <div className="hint">
              {preset
                ? `${preset.label} · ${preset.instances.length} 个子建筑（首实例：${ROOF_NAME[b.roof_style] ?? '未知'}）`
                : `${ROOF_NAME[b.roof_style] ?? '未知'} · 斗口 ${Math.round(b.DK * 1000)} mm · ${b.x_rooms} 开间 · ${n} 架`}
            </div>
          </div>
        </div>
        <div className="toolbar">
          <select
            aria-label="建筑样例"
            value={presetId}
            onChange={(e) => selectPreset(e.target.value)}
            style={{ width: 'auto', gridColumn: 'auto' }}
          >
            <option value="single">单体建筑</option>
            {COMBO_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <span className="loading">
            {preset ? '组合 · 参数同步到所有子建筑（柱网锁定）' : '参数化 · 改参数即重建整栋建筑'}
          </span>
        </div>
      </header>

      <div className="stage">
        <Stage
          b={b}
          instances={comboInstances}
          onPickPillar={pickPillar}
          picked={picked}
          onMissPick={() => setPicked([])}
          clay={clay}
        />
        {/* 踏跺点选提示（对应 Blender：选 2 根柱子 → 添加踏跺） */}
        <div className={`pick-tip${tip ? ' warn' : ''}`}>
          {tip
            ? tip
            : preset
              ? '组合建筑有多套柱网：踏跺请用右侧「踏跺位置」下拉批量设置'
              : picked.length
                ? `已选 ${picked[0]}（1/2），再点相邻的一根檐柱 → 加/删踏跺`
                : '点两根相邻檐柱 → 加/删踏跺；点空白处取消'}
        </div>
        <div className="legend">
          <span>
            <b>—</b> 檐椽
          </span>
          <span>
            <b>—</b> 花架 / 脑椽
          </span>
          <span>
            <b>—</b> 飞椽
          </span>
          <span>
            <b>—</b> 里口木 / 大连檐
          </span>
          <span>
            <b>—</b> 山花 / 罗锅椽
          </span>
          <span>
            <b>—</b> 角梁 / 由戗
          </span>
          <span>
            <b>—</b> 檩条
          </span>
          <span>
            <b>●</b> 柱位
          </span>
        </div>
      </div>

      <aside className="side">
        <div className="scroll">
          <ParamPanel
            b={b}
            onChange={patchParams}
            onReset={resetParams}
            comboMode={!!preset}
          />
          <PresetPanel params={params} presetId={presetId} onLoad={loadPreset} />
          <section className="sec">
            <div className="sec-head">显示</div>
            <div className="sec-body">
              <label className="row toggle">
                <span className="k">白模（性能模式）</span>
                <input
                  type="checkbox"
                  checked={clay}
                  onChange={(ev) => setClay(ev.target.checked)}
                />
                <span className="sw" />
                <span className="note">统一素色材质 + 关阴影，快速看形体</span>
              </label>
              <label className="row toggle">
                <span className="k">显示望板</span>
                <input
                  type="checkbox"
                  checked={b.use_wangban}
                  onChange={(ev) => patchParams({ use_wangban: ev.target.checked })}
                />
                <span className="sw" />
                <span className="note">椽望层的板（瓦面基层），关掉只剩椽架骨线</span>
              </label>
            </div>
          </section>
          <section className="sec">
            <div className="sec-head">数据层自检</div>
            <div className="sec-body">
              <div className="row">
                <span className="k">斗栱做法</span>
                <span />
                <b className="v">{dg.height.toFixed(3)} m</b>
                <span className="note">
                  dg_style={b.dg_style}，出挑 {dg.extend.toFixed(3)} m
                </span>
              </div>
              <div className="row">
                <span className="k">正心桁标高</span>
                <span />
                <b className="v">{pts[pts.length - 1].z.toFixed(4)}</b>
              </div>
              <div className="row">
                <span className="k">通面阔</span>
                <span />
                <b className="v">{g.xTotal.toFixed(3)}</b>
              </div>
              <div className="row">
                <span className="k">通进深</span>
                <span />
                <b className="v">{g.yTotal.toFixed(3)}</b>
              </div>
              <div className="row">
                <span className="k">檩位点数</span>
                <span />
                <b className="v">{pts.length}</b>
                <span className="note">
                  挑檐桁 {dg.hasTiaoyanheng ? '有' : '无'}，{n} 架
                </span>
              </div>
              <div className="row">
                <span className="k">台明实体件</span>
                <span />
                <b className="v">{taiming.length}</b>
                <span className="note">5 类盒体 · diff:platform 40/40</span>
              </div>
              <div className="row">
                <span className="k">柱网柱 / 柱顶石</span>
                <span />
                <b className="v">
                  {cntPillar('pillar') || '—'} / {cntPillar('zhuding') || '—'}
                </b>
                <span className="note">
                  柱高两档 · diff:pillar 59/59
                </span>
              </div>
              <div className="row">
                <span className="k">额枋 / 垫板 / 小额枋</span>
                <span />
                <b className="v">
                  {cntFang('efang') || '—'} / {cntFang('youedianban') || '—'} /{' '}
                  {cntFang('efang_small') || '—'}
                </b>
                <span className="note">柱间枋 · diff:fang 字段 100%</span>
              </div>
              <div className="row">
                <span className="k">雀替 / 霸王拳</span>
                <span />
                <b className="v">
                  {quetis.length || '—'} / {bwqs.length || '—'}
                </b>
                <span className="note">含雀替插斗 · diff:queti 57/57</span>
              </div>
              <div className="row">
                <span className="k">前檐 檐椽 / 飞椽</span>
                <span />
                <b className="v">
                  {count('rafter_yan')} + {count('rafter_fly')}
                </b>
                <span className="note">半边份数，椽当 {gap.toFixed(4)} m</span>
              </div>
              <div className="row">
                <span className="k">前檐 花架 / 脑椽</span>
                <span />
                <b className="v">
                  {pick('rafter_hua', 'FB').map((r) => r.array?.count).join(' / ') || '—'} /{' '}
                  {count('rafter_ji') || '—'}
                </b>
              </div>
              <div className="row">
                <span className="k">两山 檐椽 / 飞椽</span>
                <span />
                <b className="v">{hasLr ? `${count('rafter_yan', 'LR')} + ${count('rafter_fly', 'LR')}` : '—'}</b>
                <span className="note">
                  {hasLr ? `山面宽 ${(count('rafter_yan', 'LR') * gapLr).toFixed(3)} m，椽当 ${gapLr.toFixed(4)}` : '本例无撒头'}
                </span>
              </div>
              <div className="row">
                <span className="k">两山 花架 / 脑椽</span>
                <span />
                <b className="v">
                  {hasLr
                    ? `${pick('rafter_hua', 'LR').map((r) => r.array?.count).join(' / ') || '0'} / ${
                        count('rafter_ji', 'LR') || '0'
                      }`
                    : '—'}
                </b>
                <span className="note">{hasLr ? '按架续椽至山花板' : ''}</span>
              </div>
              <div className="row">
                <span className="k">山花 / 由戗</span>
                <span />
                <b className="v">
                  {cntOf('rafter_tympanum') ? `${cntOf('rafter_tympanum')} 根·排` : '—'} /{' '}
                  {cntOf('youqiang') || '—'}
                </b>
                <span className="note">
                  {cntOf('rafter_tympanum') ? '歇山族才有山花板' : '非歇山，无山花'}
                </span>
              </div>
              <div className="row">
                <span className="k">老角梁 / 仔角梁</span>
                <span />
                <b className="v">
                  {cntOf('jiaoliang') || '—'} / {cntOf('jiaoliang_child') || '—'}
                </b>
                <span className="note">
                  {cntOf('jiaoliang') ? '翼角四角，全字段精确' : '无翼角'}
                </span>
              </div>
              <div className="row">
                <span className="k">翼角椽</span>
                <span />
                <b className="v">{cnrCnt ? `${cnrCnt} 根` : '—'}</b>
                <span className="note">
                  {cnrCnt ? '单角 39/41，全字段' : '无翼角'}
                </span>
              </div>
              <div className="row">
                <span className="k">翼角飞椽</span>
                <span />
                <b className="v">{cfrCnt || '—'}</b>
                <span className="note">
                  {cfrCnt ? '21 字段，随翼角椽' : '无翼角'}
                </span>
              </div>
              <div className="row">
                <span className="k">罗锅椽</span>
                <span />
                <b className="v">{cntOf('rafter_curve') ? `${raf.find((r) => r.type === 'rafter_curve')?.array?.count} 根` : '—'}</b>
                <span className="note">{cntOf('rafter_curve') ? '卷棚脊部，3 点折线' : '非卷棚'}</span>
              </div>
              <div className="row">
                <span className="k">椽件总数</span>
                <span />
                <b className="v">{raf.length + cnrCnt + cfrCnt}</b>
                <span className="note">含全部 12 类构件</span>
              </div>
            </div>
          </section>

          <section className="sec">
            <div className="sec-head">檩位剖面（Blender 反推）</div>
            <div className="sec-body">
              <div style={{ display: 'grid', gap: 2, fontSize: 11.5 }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '56px 1fr 1fr 1fr',
                    color: '#948a78',
                    borderBottom: '1px solid #e0d6c2',
                    paddingBottom: 3,
                  }}
                >
                  <span>部位</span>
                  <span style={{ textAlign: 'right' }}>x</span>
                  <span style={{ textAlign: 'right' }}>y</span>
                  <span style={{ textAlign: 'right' }}>z</span>
                </div>
                {pts.map((p, i) => (
                  <div
                    key={i}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '56px 1fr 1fr 1fr',
                      fontVariantNumeric: 'tabular-nums',
                      color: i < 2 ? 'var(--red)' : 'var(--ink-2)',
                    }}
                  >
                    <span>{i === 0 ? '挑檐' : i === 1 ? '正心' : `第${i - 1}架`}</span>
                    <span style={{ textAlign: 'right' }}>{p.x.toFixed(4)}</span>
                    <span style={{ textAlign: 'right' }}>{p.y.toFixed(4)}</span>
                    <span style={{ textAlign: 'right' }}>{p.z.toFixed(4)}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <div className="warns">
            <p>
              验收口径：<code>npm run diff:rafter</code> <strong>50/50 · 100%</strong>，
              <strong>全字段</strong>逐位误差 ≤1e-5（不再有「只比 xy」的例外）。
              前后檐 6 类全绿（檐椽/飞椽/花架/脑椽/里口木/大连檐），
              山花 <strong>22/22</strong>、由戗 <strong>11/11</strong>、罗锅椽 <strong>7/7</strong>、
              老角梁 / 仔角梁 <strong>各 41/41（含 z / rot.y / 长度 / 翘点）</strong>。
              山面檐椽份数（Q48）已用 pyd 原始 double 表闭合，见 docs/24。
            </p>
            <p>
              本轮：<strong>两条翼角定位线已全部落地</strong> ——
              <code>npm run diff:corner</code> 中翼角线、翼角飞椽线各
              <strong>41/41</strong>，合计 82 件、26 个字段全中。
              翼角飞椽线的起点 = 正身大连檐下皮 − 翻转后的偏移，
              终点出冲用 <code>chong·1.5DK</code>（<strong>不钳制</strong>，
              与角梁那条口径不同，见 docs/16-T5飞椽定位线.md）。
              翼角椽 <strong>41/41</strong>、翼角飞椽本体（439 件 ×21 字段）均 <strong>41/41</strong>。
              本轮新增：<strong>仔角梁（jiaoliang_child）41/41</strong> —— 位置 =
              老角梁头 + R·(−L−DK/cos ry, 0, 4DK)，翘点 z = 檐椽头 + 1.5DK(1+起翘椽数)，
              pyd 角梁高 4DK（源码 const 的 4.5 被 golden 否定），详见 docs/20。
              校验：<code>npm run diff:corner</code>、<code>npm run diff:rafter</code>。
            </p>
          </div>
        </div>
      </aside>
    </div>
  )
}
