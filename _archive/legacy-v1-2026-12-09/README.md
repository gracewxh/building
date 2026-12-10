# 归档：legacy-v1（2026-12-09 移除）

这里是第一版「自由发挥」的几何实现，**已从 `src/` 移除**，仅作留档。
它跑得起来、能出一栋看起来像古建的东西，但**不是**对 Blender ACA Builder 的复刻：
举架系数、瓦垄、翼角、斗栱尺寸全部是照清式常规值编的，没有一条有样本依据。

## 为什么移除

| 项 | 旧实现 | Blender 实际（反推结论） |
|---|---|---|
| 举架系数 | `[0.5, 0.65, 0.75, 0.9]` 当默认值直接写死 | UI 默认是 `LIFT_RATIO_DEFAULT = [0.5, 0.7, 0.8, 0.9]`；0.5/0.65/0.75/0.9 是另一档 `LIFT_RATIO_SMALL` |
| 正心桁标高 | `dg_extend / 2` | `2·DK + dg_extend × coef[0]`（`docs/10` §2） |
| 瓦垄数 | `floor(椽面宽 / 瓦宽)` | `round(roof_qiao_point / tile_width)`，95.1%（`docs/09` §5） |
| 翼角 | 目测的手工曲线 | 出冲 `chong×椽径`、起翘 `(qiqiao−0.5)×椽径`（`docs/04`） |
| 斗栱 | 自定义尺寸表 | 资产自定义属性写死的米数（`docs/05`、`docs/03`） |

渲染缺陷（见 `render/view-*.png`）：正脊无脊饰、翼角瓦垄错乱成扇形并有黑洞、
山花与角梁穿模、屋面背面剔除露底。

## 内容

```
src/                 旧 src 下被移除的 25 个文件
  App.tsx  assets/  build/(10)  config/  core/{layout,modulus,roof}.ts
  geom/  scene/  textures/  types/  ui/
scripts/             引用旧 core 的两个脚本
  dump-layout.ts  dump-roof.ts
render/              移除前的截图（view-front/side/top/persp.png）
```

未归档、直接删除的：`dist/`（13 MB，旧 bundle，可由 `npm run build` 重新生成）、
`package.json` 里的 `layout:dump` / `assets:scan` 两条失效脚本。

## 怎么恢复

```bash
cd "D:/桌面/blender古建筑"
cp -r _archive/legacy-v1-2026-12-09/src/* src/          # 覆盖的同时会与 core/spec 并存
cp _archive/legacy-v1-2026-12-09/scripts/*.ts scripts/
```

注意：恢复后 `src/core/spec/` 会与新 `App.tsx` 冲突，需要一并还原 `App.tsx`。

## 替代它的东西

`src/core/spec/` —— 与 Blender `acaEngine` data 层一一对应的纯计算层：

| 文件 | 对应 | 验收 |
|---|---|---|
| `bdata.ts` | `ACA_data_obj` 75 字段 | — |
| `dougong.ts` | 6 档斗栱 + 屋顶层原点 + 桁标高 | 全对 |
| `floor.ts` | `data.py:352-419` 柱网 | 全库精确 |
| `purlin.ts` | `getPurlinPos` / `getLiftRatio` | 36/50（非腰檐 36/36） |
| `rafter.ts` | `getRafterPos` | 全库一致 |

验收命令：`npm run diff:purlin`（判据 1e-5），报告见 `docs/10`。
