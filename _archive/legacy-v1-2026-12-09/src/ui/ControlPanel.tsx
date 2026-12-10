import { useState } from 'react'
import type { BuildingParams, LayerName, PaintScheme, RoofType, RidgeForm, DougongType, WallType } from '../types'
import type { AssemblyInfo } from '../build/assembler'
import { LAYER_LABEL, LAYER_ORDER } from '../build/assembler'
import { DOUGONG_LABEL, DOUGONG_TABLE, K } from '../config/consts'

interface Props {
  params: BuildingParams
  patch: (p: Partial<BuildingParams>) => void
  info: AssemblyInfo | null
  layerVis: Record<LayerName, boolean>
  toggleLayer: (l: LayerName) => void
  warnings: string[]
}

function Section({ title, children, hint }: { title: string; children: React.ReactNode; hint?: string }) {
  const [open, setOpen] = useState(true)
  return (
    <section className="sec">
      <button className="sec-head" onClick={() => setOpen((o) => !o)}>
        <span className={`caret ${open ? 'open' : ''}`}>▸</span>
        <span>{title}</span>
        {hint && <em>{hint}</em>}
      </button>
      {open && <div className="sec-body">{children}</div>}
    </section>
  )
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
  note,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  onChange: (v: number) => void
  note?: string
}) {
  return (
    <label className="row">
      <span className="k">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
      <span className="v">
        {Number.isInteger(step) ? value : value.toFixed(step < 0.1 ? 3 : 2)}
        {unit}
      </span>
      {note && <span className="note">{note}</span>}
    </label>
  )
}

function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <label className="row">
      <span className="k">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="row toggle">
      <span className="k">{label}</span>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span className="sw" />
    </label>
  )
}

export function ControlPanel({ params, patch, info, layerVis, toggleLayer, warnings }: Props) {
  const hip = params.roofType === 'wudian' || params.roofType === 'luding'
  const isXieshan = params.roofType === 'xieshan'
  const spec = DOUGONG_TABLE[params.dougong]

  return (
    <div className="panel">
      <Scrollable>
        <Section title="基本模数" hint="斗口 = 一切尺寸的基准">
          <Slider label="斗口 DK" value={params.doukou} min={0.05} max={0.12} step={0.005} unit=" m" onChange={(v) => patch({ doukou: v })} note={`${(params.doukou / 0.08).toFixed(2)} 倍标准`} />
          <Slider label="开间数" value={params.bayCount} min={3} max={9} step={2} unit=" 间" onChange={(v) => patch({ bayCount: v })} />
          <Slider label="进深步架" value={params.depthSteps} min={2} max={6} step={2} unit=" 步" onChange={(v) => patch({ depthSteps: v })} note={`${params.depthSteps + 1} 檩`} />
          <Slider label="单步架" value={params.stepDk} min={14} max={33} step={1} unit=" 斗口" onChange={(v) => patch({ stepDk: v })} />
        </Section>

        <Section title="屋顶" hint={`${params.roofType}`}>
          <Select<RoofType>
            label="屋顶类型"
            value={params.roofType}
            onChange={(v) => patch({ roofType: v })}
            options={[
              { value: 'yingshan', label: '硬山' },
              { value: 'xuanshan', label: '悬山' },
              { value: 'xieshan', label: '歇山' },
              { value: 'wudian', label: '庑殿' },
              { value: 'luding', label: '盝顶' },
            ]}
          />
          <Select<RidgeForm>
            label="坡顶形态"
            value={params.ridgeForm}
            onChange={(v) => patch({ ridgeForm: v })}
            options={[
              { value: 'jianshan', label: '尖山（有正脊）' },
              { value: 'juanpeng', label: '卷棚（无正脊）' },
            ]}
          />
          <Slider label="推山" value={params.push} min={0} max={0.25} step={0.01} onChange={(v) => patch({ push: v })} note="庑殿/盝顶" />
          <Slider label="收山" value={params.retract} min={0} max={12} step={1} unit=" 斗口" onChange={(v) => patch({ retract: v })} note="歇山" />
        </Section>

        <Section title="举折（各步架举高系数）">
          {params.liftRatios.map((r, i) => (
            <Slider
              key={i}
              label={`第 ${i + 1} 步`}
              value={r}
              min={0.3}
              max={1.6}
              step={0.05}
              onChange={(v) => {
                const arr = [...params.liftRatios]
                arr[i] = v
                patch({ liftRatios: arr })
              }}
            />
          ))}
          <div className="btn-row">
            <button onClick={() => patch({ liftRatios: [...K.LIFT_SMALL] })}>则例 五·六五·七五·九</button>
            <button onClick={() => patch({ liftRatios: [...K.LIFT_DEFAULT] })}>梁思成</button>
            <button onClick={() => patch({ liftRatios: [...K.LIFT_FLAT] })}>45°</button>
          </div>
        </Section>

        <Section title="翼角" hint="冲三翘四">
          <Slider label="出冲" value={params.flare} min={0} max={10} step={0.5} unit=" 斗口" onChange={(v) => patch({ flare: v })} note="3 椽径=4.5" />
          <Slider label="起翘" value={params.lift} min={0} max={10} step={0.5} unit=" 斗口" onChange={(v) => patch({ lift: v })} note="4 椽径=6" />
        </Section>

        <Section title="斗科">
          <Toggle label="做斗科" value={params.useDougong} onChange={(v) => patch({ useDougong: v })} />
          <Select<DougongType>
            label="斗科类型"
            value={params.dougong}
            onChange={(v) => patch({ dougong: v })}
            options={(Object.keys(DOUGONG_LABEL) as DougongType[]).map((k) => ({
              value: k,
              label: `${DOUGONG_LABEL[k]}（${DOUGONG_TABLE[k].caiName}）`,
            }))}
          />
          <div className="hint">
            层高 {spec.heightDk} 斗口 · 出跳 {spec.outDk} 斗口
            {info && ` · 实例 ${info.dougong.glb} GLB / ${info.dougong.proc} 程序化`}
          </div>
        </Section>

        <Section title="装修与台基">
          <Select<WallType>
            label="前檐装修"
            value={params.wallType}
            onChange={(v) => patch({ wallType: v })}
            options={[
              { value: 'geshan', label: '隔扇' },
              { value: 'kanchuang', label: '槛窗' },
              { value: 'wall', label: '墙体' },
            ]}
          />
          <Slider label="台明高" value={params.platformHeight} min={1} max={4} step={0.5} unit=" 柱径" onChange={(v) => patch({ platformHeight: v })} />
          <Toggle label="踏跺" value={params.steps} onChange={(v) => patch({ steps: v })} />
          <Toggle label="筒瓦实例" value={params.tileInstances} onChange={(v) => patch({ tileInstances: v })} />
          <Select<PaintScheme>
            label="彩画"
            value={params.paintScheme}
            onChange={(v) => patch({ paintScheme: v })}
            options={[
              { value: 'hexicaihua', label: '和玺彩画' },
              { value: 'xuanzi', label: '旋子彩画' },
              { value: 'sujiang', label: '苏式彩画' },
            ]}
          />
        </Section>

        <Section title="构件层">
          {LAYER_ORDER.map((l) => (
            <Toggle key={l} label={LAYER_LABEL[l]} value={layerVis[l]} onChange={() => toggleLayer(l)} />
          ))}
        </Section>

        <Section title="统计" hint={info ? `${info.rebuildMs.toFixed(1)} ms` : ''}>
          {info && (
            <div className="stats">
              <div className="stat-row">
                <span>通面阔</span>
                <b>{info.modulus.totalX.toFixed(2)} m</b>
                <span>通进深</span>
                <b>{info.modulus.totalZ.toFixed(2)} m</b>
              </div>
              <div className="stat-row">
                <span>脊高</span>
                <b>{info.modulus.ridgeY.toFixed(2)} m</b>
                <span>三角面</span>
                <b>{(info.triangles / 1000).toFixed(1)}k</b>
              </div>
              <div className="stat-row">
                <span>檐柱高</span>
                <b>{info.modulus.pillarH.toFixed(2)} m</b>
                <span>斗科层</span>
                <b>{info.modulus.dgH.toFixed(2)} m</b>
              </div>
              <ul className="layer-list">
                {info.layers.map((l) => (
                  <li key={l.name} className={l.rebuilt ? 'rebuilt' : ''}>
                    <span>{l.label}</span>
                    <em>{l.stats.triangles.toLocaleString()} 面</em>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {warnings.length > 0 && (
            <ul className="warns">
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </Section>
      </Scrollable>
    </div>
  )
}

function Scrollable({ children }: { children: React.ReactNode }) {
  return <div className="scroll">{children}</div>
}
