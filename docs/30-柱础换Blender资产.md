# 30 · 柱础换 Blender 资产（第一个资产接入）

目标：把柱础/鼓镜从"我按比例手搓的圆柱"换成 `acaAssets.blend` 里的真实资产，
顺便把"资产接入"这条管线跑通，为后面斗栱/瓦作/脊兽铺路。

## 一、先搞清楚 pyd 里柱础到底是什么

读源码 `ACA Builder/buildFloor.py`，两个对象是**分开的**：

| 对象 | 来源 | 尺寸/位置 |
|---|---|---|
| 柱顶石 | **程序化立方体**（:308-330） | `2PD×2PD×0.3`，中心 `z = −0.3/2 + 0.02` = −0.13，顶面比柱脚高 0.02 |
| 柱础（带鼓镜） | **资产** `pillarbase_source`（:429-436） | `location=(0,0,0)` 挂柱脚下；等比缩放 `scale = pd / pillar_source.dimensions.x` |

也就是说我之前把"柱顶石"和"鼓镜"当成了一个石构件，其实数据里的 `zhuding` 只是那块方石，
鼓镜是另一个资产，二者在同一位置叠着。

`pillar_source`（柱资产）的 `dimensions.x = 0.6179`，所以柱础的缩放系数是 `pd / 0.6179`。
柱径 0.384 时：资产 1.0372 见方、0.3 高 → 实际 **0.645 见方、0.186 高**（约 1.68 PD）。

## 二、导出资产

新增 `scripts/export-asset.py`（Blender 5.3 headless）：

```bash
"C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
  --python scripts/export-asset.py -- PlainColumnBase public/models/pillarbase.glb
```

输出 `public/models/pillarbase.glb`（8.9 KB，208 顶点 / 188 三角面，材质 `Stone`）。
剖面（GLB 实测）：

```
y=0.000  1.0372 见方   ← 底座
y=0.100  0.9802       ← 倒棱
y=0.150  0.8193       ← 收进（鼓镜根）
y=0.206  0.7138
y=0.300  0.7215       ← 鼓镜顶
```

## 三、前端接入

- `drei` 的 `useGLTF` + `Suspense`；加载前用原来的程序化方块+圆柱占位，避免闪空
- GLB 导出保留了源文件世界位置（x≈−13），加载后统一归一化：**包围盒底面中心 → 原点**
- 每个柱础按 `pd / 0.6179` 等比缩放，底面贴柱脚（`pillarZ`），柱顶石仍按数据画立方体
- 数据层零改动，尺寸依旧由 `getPillarData` 驱动

## 四、验证

- 近景 `docs/render-asset-base-closeup.png`：方石 + 鼓镜，与柱脚贴合
- 整体 `docs/render-asset-base-full.png`：16 根柱柱础一致、全部落在台明面
- 组合 `docs/render-asset-combo.png`：四出抱厦各子建筑按各自 `pd` 缩放，无缺失/悬空
- `npm run check` / `build` 通过（bundle 1.19 → 1.26 MB，GLTFLoader 增量）
- 五组差分全绿（rafter 50/50、purlin 50/50、pillar 59/59、platform 40/40、corner 41/41）
- `test-incremental.mjs` 6 项 PASS

## 五、给后续资产的经验

1. **先读源码确认资产替换规则**（缩放基准、原点、父子关系），不要照抄数据里的 placeholder 尺寸
2. 导出后先看剖面（每层 Y 的宽深），确认有没有鼓镜/细节，也顺便验证轴向
3. GLB 里保留源世界坐标是常态，前端必须做「底面中心 → 原点」归一化
4. 资产是固定几何：**尺寸永远从数据层来，资产只提供形状**；形制不匹配时宁可用程序化
5. 现在只有 3 个旧 GLB + 1 个新导出；`docs/data/assets/assets-index.json` 里有 72 类资产
   （6 种斗栱形制 × 平身/柱头/角科/平坐、筒瓦/滴水/板瓦、脊件、走兽、门钉、悬鱼…），
   需要哪些就用同一个脚本导出
