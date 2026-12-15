# HANDOFF — 当前进度交接单

> 新会话开场：**读本文件 + `docs/63-瓦作-屋脊.md`，然后继续。** 不要重读整个对话历史。

## 0. 项目

`D:/桌面/building-main` — ACA 筑韵古建 Web 版。
React + Three.js 0.169 + TypeScript + Vite，`npm run dev` 起在 `localhost:5178`。
Blender 参考源码：`D:/桌面/ACA建筑古韵/ACA-Builder-main`（插件本体装在 Blender 5.3 用户目录）。
Blender：`D:/Program Files/Blender Foundation/Blender 5.3/blender.exe`（5.3 才认 `ACA Builder` 插件）。
唯一模型来源：`D:/Acablender/acaAssets.blend`（另有 141 MB 副本在 `ACA建筑古韵/`）
→ `public/models/tile/tile-assets.glb`（24 mesh，约 20 MB）。

**工作目录必须开在 `D:/桌面/building-main`**，否则项目内 `.workbuddy/memory/` 读不到。

## 1. 当前状态（2026-12-15）

**本轮已闭合（2026-12-15）：收山联动破坏结构 + 歇山博脊长度不足。**
`App.tsx` 组合模式原来动任意参数就把整张白名单从第一个子建筑（下檐盝顶）
拷给所有子建筑——改「收山」会把上檐歇山的 `roof_style` 改成盝顶、屋面整层消失。
改为只下发 `changedKeys` 里真正改过的键，并逐子建筑 `clampShoushan(nb)`；
`ridge.bojiLoc` / `wangban` 同步夹取（源码在檩位层就地回写收山）。
博脊长度：`junctionOf` 终点从 p1 改到 p2（`__buildSideRidge` 的挂尖件），
`buildSide` 在 p2 切平封口，每侧多一件、两端伸进垂脊/戗脊接头。
自检 `check:combo-param`、`check:boji` 22/22、`build` 全绿，详见 `docs/74`。

**上一轮已闭合（2026-12-15）：歇山两山面博脊（围脊）位置不对。**
数据层 `ridge_side` 的 Y/Z 原来是「檩位剖面 0.62 处 + 3.1DK」近似，golden
22 条博脊曲线 0% 命中（重檐低 0.72 m、勾连搭高 0.59 m）。照源码
`__buildSideRidge` 改为正心椽位 + 收山 + 举折：`ridge.bojiLoc()` 按
`round((zhengxin.y − shoushan − ridgeLen)/ridgeLen)·ridgeLen` 定 Y、
`zhengxin.z + shoushan·lift_ratio[cb] + 6.5DK` 定 Z，cb = 8架 ? 1 : 0，
举折项长度取 `round(rafter_count/2)`；`bojiTopZ` 同口径供山花彩画分界。
自检 `npm run check:boji` 22/22，`diff:ridge` 博脊四项字段全 100%。
详见 `docs/73-歇山山面博脊定位.md`。

**已闭合（2026-12-15）：庑殿垂脊与吻兽相交没有剪切。**
`ridge-geo.junctionOf()` 原来只有盝顶/歇山两支，庑殿返回 null：戗脊铺过中轴
y=0，镜像后两坡在吻兽座下叠成菱形方口，端头也没封口。新增庑殿分支：
中轴竖面 y=0 切两半（对应源码 `mirror_bisect`）+ 垂直于脊轴线的横切面
过 `bisectCutPoint.x = L−1.23DK`（收进吻身），`buildCorner` 对庑殿加
`stopAtCenter`。自检 `npm run check:wudian-chiwen` 5/5 条庑殿 golden 记录
带两刀切面、`check/build` 通过；详见 `docs/72-庑殿垂脊与吻兽剪切.md`。

**已闭合（2026-12-15）：歇山改步架基数 + 收山后屋面缺瓦 / 山面脊似断。**
根因：收山 < 檐步架时檩位 x 先减后增（`purlin.sideX`），两山瓦面按 golden 口径
截在第一架檩，戗脊求交末点比山花/博脊线靠内 0.5~2.3 m；`hipBoundary` 把近脊
那段钳成常量 x，前坡瓦整条被裁掉、露出望板。修复只动渲染层裁剪界线：
`surface.xieshanClipCurve` 把求交末点 |x| 吸附到博脊所在的山花线（够到则不回拉），
`Stage.TileLayer` 的 `hipInner/hipOuter` 与逐瓦 `hipCutPlane` 同吃这条折线；
戗脊几何与三脊交汇数据不变。自检 `npm run check:xieshan-clip` 54/54，
`npm run build` 通过。详见 `docs/71-歇山收山与步架基数.md`。

**本轮已闭合（2026-12-15）：素模卡顿 + 低端机性能优化（`Stage.tsx`）。**
用户「一殿一卷垂花门素模屋顶像布尔一直在算、非常卡」。根因两条：
① `ClayMode.apply` 把所有材质换成同一裸 clay，抹掉裁剪面 → `ClipGroup` 每 8 帧
   clone 回来，无限拉锯 → shader 反复重编译；且两坡互穿（视觉上像没算完）。
   改为按裁剪签名缓存带裁剪的素模材质 + `acaClay` 跳过标记，拉锯消除，
   素模材质 458→13 且静止不增长，裁剪面 0→138（与彩色一致）。
② R3F `<Canvas shadows>` 每次渲染重置 `gl.shadowMap.enabled`，素模关不掉阴影；
   改为 `shadows={!clay}`，实测素模 `shadowMap.enabled=false`。
另做 draw call 合批：雀替/霸王拳、台明盒子、圆椽、栱垫板改为实例批，
独立 mesh **649→163（−75%）**；设备分档 DPR（≤4 核 1）、阴影贴图（≤4 核 1024²）、
贴图各向异性（≤4 核 1）。详见 `docs/59 §11`。

**已闭合（2026-12-14）：翼角椽没有小连檐。**
小连檐不是资产，是 `1.5DK × 1.8DK` 矩形截面沿翼角参考线（`corner_rafter_curve`）扫掠；
新增 `src/scene/corner-eave.ts`（扫掠 17 环 + 对角裁 + 8 件四角铺装 + 逐面法线），
`Stage.tsx` 的 `corner_rafter_curve` 分支接线（网格名 `corner.eave`）。
口径用 `scripts/blender/probe-corner-eave.py` 从 Blender 拦下真网格反推（68 顶点拟合
残差 0.30 mm）。自检：`check-corner-eave.ts` 18 栋全过 + `check-corner-eave-scene.mjs`
运行时 3264 顶点/1088 三角/四象限对称。详见 `docs/64-翼角小连檐.md`。

**本轮已闭合（2026-12-15）：山花板镜像法线反向。**
`wbItemFinalTris` 的镜像（轴 / 对角，det=−1）只反射坐标没倒绕向，镜像份 `computeVertexNormals`
出来的法线朝里，山花彩画两半明暗分界明显。改为负行列式时交换 b/c 顶点；`docs/68 §4.5` 有记，
`check-wangban-geo.ts` 新增不变量 F（修前 25/25 异常 → 修后 0）。

**本轮已闭合（2026-12-15）：盝顶（rs=5）三脊交汇终版。**
用户「盝顶还是不对」→「簋顶现在没有前边和右边的围脊，左面和后面的围脊也不够长，
没有伸到吻兽里面」，照源码 `__buildSurroundRidge` / `__buildCornerRidge` 修正
（`ridge-geo.ts` 的 `junctionOf` isLuding 分支、`buildSurround`、`buildCorner`、`arrayLine`）：
- 围脊按 `it.mirrorAxis = [true,true,false]` **镜像 X、Y 两轴**，展开成四条边
  （X 向 y=±cy 两条 + Y 向 x=±cx 两条）；此前两个 `arrayLine` 各只镜像单轴，
  只铺出后面 + 左面，前边、右边整条缺失。
- 两臂长度 = `zhengjiLengthX/Y + h`（`h = RIDGE_HALF_W·s`，铺到外角 `(cx+h, cy+h)`），
  端头伸进合角吻吻身；角部 45° 斜接面改回**过角心、沿内角—外角对角线**
  `x − y = cx − cy`（`miterX` 留 `keepPositive: true`、`miterY` 为 `false`），
  两臂 45° 端面拼满外角方块、被合角吻跨坐盖住。
- 戗脊在源码 `pcut.x = ridgeCross.x − pillar_diameter/2 + 4·DK − tile_width_real/2`
  竖面截断（留 `x ≥ pcut.x`，封口全包在围脊角块体内）；曲线按末段坡度外推到角心
  再越过 `0.8·scale`。
- `arrayLine` 长轴按步距缩放 `sx = step/0.5`（源码 `dimensions.x = tile_width_real`），
  围脊件长与步距匹配，不再叠 20%。
- 围脊 45° 斜接面 `x − y = cx − cy` 的保留侧改正：X 向 `keepPositive: false`
  （留 `x−y ≤ cx−cy`）、Y 向 `true`；此前两边写反，两臂保留三角互换，外棱被切掉
  一大截（外角缺口、矩形不封闭，用户：还是不够长，应形成封闭矩形，顶点在吻兽下面）。
- 盖板（源码 `__addLudingBorad`，红色竖板）改回**四面齐全**（`y=±pCross.y` 两块 +
  `x=±pCross.x` 两块）且定在**桁正上方** `pCross = purlin_pos[-1]`（比 `ridgeCross`
  靠内半柱径，围脊内侧），长 = 2·`pCross.x/.y`；`ridge.ts` 的 `ludingBoard` 新增 `x/.y`，
  `buildSurround` 按 X/Y 各两块铺（`board.box:4`/栋）。此前只铺 +y/+x 两块、还铺在
  围脊中线上（用户：前面和右面没有那个红色的板子；应该在桁正上方、围脊里面）。
- `cornerCurveFrom` 平顶噪声归零（`DEPS=1e-7`、严格异号、`bestD > −DEPS` 停），
  消除 3 间盝顶戗脊曲线在平顶上的假点/立板。
验证：`diff:ridge` 50/50 类型序列、`ridge_*` 14/14；`check-ridge-geo` 五个 rs=5 样本
`board.box:4`；`audit-ridge-cut` 五个 rs=5 预设 flip=0；截图 `docs/render/ridge-junction/`
（楼阁示例-B / 亭子-重檐 / 三间盝顶 围脊角）。详见 `docs/70 §6`。

**本轮已闭合（2026-12-14）：三脊交汇处的剪切关系。**
垂脊 + 戗脊 + 博脊（歇山 rs=2/8）与两条围脊 + 戗脊（盝顶/腰檐 rs=5）在角上原来各铺各的：
围脊在角上叠成方块并露朝天方口、戗脊端头悬空、歇山垂脊/戗脊互相穿出。改为「交汇处一刀切」：
新增 `RidgeJunction`（`ridge-geo.ts` 的 `junctionOf`）+ 渲染侧 `CutRidge` 合批（带切割面的
8~12 件单独切齐，其余仍 `InstancedMesh`）。最终口径（经用户逐条验收）：
- 歇山交点是**山花下角**（博脊第 2 点、进深 4.266），不是戗脊曲线末点（进深 3.684）；
  **垂脊不截**（恢复原长，`trimXieshanFront`/`arcAtY` 等截断逻辑已删）；博脊铺到 `deep`
  截断并进深竖面封口。
- **戗脊端头一刀**：垂直于戗脊水平轴线的竖面，过轴线上 `x = 垂脊中线`（11.885）的点，
  `keepPositive:false`；不再补第二刀（会从封口片穿过切出碎三角）。端头完全埋在垂脊体内。
- 切割面挂给切面前 1.6 件（`clipFrom` / `clipTail`），博脊铺到 `cutArc + 0.85 件` 保证
  末件跨面补出封口；交汇段 `count = ceil(...)` 定步距（不再均分铺满拉宽缝）。
- 切口法线：`fillCut` 跳过空心管的共面内环，`bisect.ts` 新增 `fixWindingByNormals` 在
  `CutRidge` 合并后纠正绕向；`scripts/analyze/audit-ridge-cut.mjs` 审计 `flip=0`。
详见 `docs/63 §16`、`docs/70 §6`。

> 本机环境补记：golden 样本已重新生成到 `D:/tmp/golden-tile-full/samples`（25 栋），
> 瓦作那几个差分（check-tile-clip / check-cap-seam / check-ridge-geo / check-corner）
> 在本机可以跑了 —— 之前记录「跑不了」是因为样本目录不存在。

## 1b. 上一轮状态（2026-12-13）

- 分支 `main`，工作区干净。
- 最近提交：
  - `78cd386` 修瓦面镜像后的法线：负行列式实例改走「镜像几何」
  - `6b382b2` 瓦作接入渲染：瓦面 + 屋脊 + 跑兽，全部用 acaAssets.blend 资产
  - `742de01` 屋脊：正脊 z 精确解 + 瓦口段 + 跑兽公式归口到 bData（类型序列 50/50）

瓦作（瓦面 + 屋脊 + 跑兽 + 翼角互裁）**已接入渲染层并通过差分**。当前正在处理的是瓦作收尾，
不是一个新模块。

**本轮已闭合（2026-12-13）：悬山/硬山/歇山山尖「两条垂脊脊筒在吻兽座下交叉成菱形网格」。**
根因是垂脊曲线末点越过中轴 `−12.5·DK`，镜像后越轴件与原件在 y=0 各叠两件；源码用
`mirror_bisect` 沿 y=0 切齐，web 端整件实例化做不了布尔。`arrayAlong` 加 `stopAtCenter`：
原件中心越过 y=0 即停，两坡平口对接、留 ~4cm 缝由螭吻座盖住。`buildFront` 兽后段启用。
纯文本验证：`npm run build` 过；`check-ridge-geo.ts` 9 模板正常，悬山/硬山脊筒 y 下限从
−3.184 收敛到 −0.02（仅剩瓦当出水），卷棚/歇山/庑殿/亭子不变。详见 docs/63 §11。

**本轮已闭合（2026-12-13）：卷棚（罗锅脊）弧顶脊筒方口朝天、左右断开。**
根因是兽后段用直筒刚体实例，末件停在 y≈±0.4、端口朝天；源码 `ARRAY+CURVE` 是真弯。
`bent-ridge.ts` 把 `ridge_back` 真模型顶点沿曲线重映射（长轴→弧长、截面→切向标架），
`buildFront` 对卷棚（`isRoundRidge`：末点 y≈0 且切向水平）跳过刚体兽后段，改由
`BentRidge` 普通 mesh 渲染（变形后几何各异，不能实例化）。实测卷棚刚体件 20→0，
悬山/硬山/歇山刚体件数不变（40/28/64）。详见 docs/63 §11。

**本轮已闭合（2026-12-13）：卷棚脊「断在半路」——只有瓦、脊筒铺不到弧顶。**
上一版 `bent-ridge.ts` 只把**一件**脊筒的长轴 vx∈[0,0.5] 映射到 `start+vx·scale`，
硬山卷棚 `start=2.63`、`scale=1`，实际只覆盖弧长 2.63→3.13，而弧顶在 4.685，
中间约 1.55 弧长没铺到（用户图中吻兽之后断开）。旧 `check-bent-ridge.ts` 自己把
末件起点假设成 `len−0.5` 才算出「到 y=0」，是假通过。修法：按源码 `ARRAY+CURVE`
口径沿整段兽后段 `[start, path.len]` 阵列多件——件数 `ceil(totalArc/(ASSET_X·scale))`、
均分 `stepArc`，末件精确落在弧顶（不再 clamp 堆端面）。硬山卷棚现 5 件铺满。
自检改真实口径：首件贴 `start`、末件末端 y=0、弧顶 ty=−1。用户画面确认「现在对了」。
`npm run build` 通过。悬山/硬山/歇山刚体件数不变。

**本轮已闭合（2026-12-13）：山尖吻兽座下「最顶一块垂脊没伸进座子」——补真弯筒。**
根因：`stopAtCenter` 按脊件**起点**判越轴、整件砍，最后保留件起点 y≈0.18、末端已到 y≈−0.22，
两坡镜像后在中轴附近各叠一件成菱形交叉，看着像断在座外。曾试「截短末件末端落中轴」——
方向理解反了（用户要接长、不是截短），已撤回。正解按用户提议「像卷棚那样补一块弧形」：
`capArcRange` 求中轴弧长，取中轴前**一整件长** `[mid−0.5·scale, mid]` 作为补段；
`arrayAlong` 加 `stopArc` 让直筒铺到补段起点止（不再有越轴件），`bent-ridge.ts` 把
卷棚弯筒生成泛化为 `buildBentSegmentGeometry(it,asset,dim,start,end)`，`buildCapBentGeometry`
用真模型顶点沿补段弧长重映射，末端精确落 y=0、两半平口对接由吻兽座盖缝。`Stage.tsx`
复用 `BentRidge` 组件加 `build` 参数分别渲染卷棚整段 / 山尖补段。自检 `check-cap-ridge.ts`
走真实数据层 `getRidgeData`（非 golden snake_case——那是假通过坑）。

**修正（同日，用户画面反馈「端面露在吻兽座外、没接上」「就是这个位置没与吻兽相接」）**：
「中轴前一整件长」补段只有 0.3~0.5 m，整段被吻兽座（宽 0.66 m）盖住看不见；直筒停在补段
起点又露出朝天方口。正解按用户「布尔裁剪」思路（脊筒伸进座子、超出部分被盖住）：取消
直筒+短补筒的拆分，`capArcRange` 返回**整段兽后弧** `[ridgeAfterOffsetX, 中轴弧长]`，
整段一气真弯铺到 y=0 平面切齐——没有中间停点端面，末端正是吻兽座所在、被座子盖住。
关于布尔：通用 CSG 做不了（无库/实例/薄壳 UV），但**平面 bisect 在顶点层就能做**（长轴→
弧长重映射、末端截在平面），之前说「不能布尔」是把两者搞混了。自检口径同步改为整段弯脊：
13 个尖顶族起点误差 0、末端 y=0、不越轴，件数按屋顶尺度 1.7~20 自适应；4 个卷棚仍走
整段 BentRidge。`npm run build`、卷棚/戗脊自检回归通过。

**修正二（同日，用户「还是这个样子的」「应该是没出现弯筒」）**：弯筒本身**已渲染**
（运行时读到 `bent.cap.0`，26704 顶点、x 跨 ±7.55、y 到 9.88、进深 ±3.53），问题在**端面形态**：
弧长截断只让顶点「停」在 y=0 附近，端面仍垂直于曲线切向（斜切面），两半镜像后各斜一个方向、
只沿一条线相切，正视就是一个三角形透空洞，吻兽座盖不住。正解 = 真做平面 bisect：
`bent-ridge.ts` 改为 **① 先在未镜像的单份上按 `y·side = 0` 裁三角形**（Sutherland–Hodgman，
越轴部分连同三角形一起丢弃、跨界点沿边插值落到平面上）→ **② 再镜像展开**（顺序颠倒会把
镜像份切光，只剩单坡——这是中途踩的坑）→ **③ 统一 Blender Z-up → three Y-up**。
卷棚（`end=null`）不裁，弧顶整流段收口不变。自检三个全过：`check-cap-ridge`（13 个尖顶族）、
`check-bent-ridge`（卷棚 5 件、末点误差 0）、`check-corner`（戗脊）。近景确认：两半端面在
y=0 平面平口咬合（俯视锯齿互补、无透光），末端被吻兽座遮住、不再露斜切亮面。**待用户画面确认。**

**本轮已闭合（2026-12-13）：歇山戗脊未画 + 瓦面裁剪界线不对。**
求交本身早已修好（`cornerCurveFrom` 的「整行前坡高于两山即停」门槛，`check-corner.ts` 8/8），
卡在渲染层 `Stage.tsx` 的 `!cornerItem.isXieshan` 把歇山排除：戗脊拿不到求交线 → 不画；
裁剪退化到假界线「收山面竖直到博脊端、再斜到檐角」→ 瓦直接怼在一起。
诊断确认口径一致：现算檩位（`getPurlinPos`/`getRafterData`/`resolveDougong`）与 golden 檩位的
求交线**逐点相同**（9 个歇山样本 9~12 点、`|x|` 互异、末点贴博脊 ≤1.08），早先「歇山求交退化到
垂脊线（所有行同 x）」是旧实现实测、已过期。改法一处：去掉 `isXieshan` 跳过，戗脊摆件与
两片瓦面裁剪共用同一条真求交线（`else if (isXieshan)` 降为求交失败兜底）。
验证（纯文本）：歇山戗脊件 60~84 件（`ridge_end`/`ridge_front`/`paoshou_*`/`ridge_back`/
`ridge_chuishou` 齐全），**不传求交线时 0 件**；`hipBoundary(curve)` 取值单调有限；
`npm run build`、`check-corner`/`check-ridge-geo`/`check-cap-ridge` 回归通过。

**本轮已闭合（2026-12-13）：翼角瓦面接缝「切不干净、留阶梯锯齿」。**
用户给了戗脊两侧瓦片整块伸出的图，要求照 Blender 的做法。**源码口径**（已核对
`buildRooftile.py` / `utils.py`）：
· `buildRooftile.py:108-112` 注释明确「260823 瓦面接缝已改在 `__arrayTileGrid` 内逐瓦裁剪
  （不破坏单片瓦水密），此处 boolean 直接作用于水密网格」——`__mergeTileObj` 的
  DIFFERENCE/INTERSECT 只是对合并网格的补充，真正接缝来自逐瓦 bisect；
· `buildRooftile.py:978-994 / 1041`：铺瓦时对**跨界那一列**的每片瓦单独调 `addBisect`；
· `utils.py:1938 addBisect` = `bpy.ops.mesh.bisect`：平面**竖直**（法向 = 戗脊线水平投影
  旋转 90°）、`plane_co` 取该行山腰裁剪点、`clear_outer/inner` 选保留侧、`use_fill` 补端面。
我们的旧实现（`clipPiecesByHip`）按**瓦心**与界线比大小、整块留/丢，中心在内侧而瓦身越过
界线的瓦整块留着 → 瓦端露在戗脊外，就是用户看到的锯齿。
**改法**：新增 `src/scene/tile-clip.ts`（`hipCutPlane` 由求交线求竖直切割平面 +
`clipGeometryByPlane` 半空间裁三角形、属性插值）；`tile-array.ts` 新增
`splitPiecesByHip` 三分类（内 / 外 / 跨界）；`Stage.tsx` 把跨界瓦摘出实例批次、按镜像展开
求平面，交给新组件 `CutTiles`（逐片裁、按「材质 + 属性集」合并成少数 mesh，双面渲染）。
验证（纯文本）：`check-tile-clip.ts` 用 glb **真实顶点**核对——18 个有戗脊样本全部
「越界 0 片、误切空 0 片」，跨界瓦合计 1144 片（单栋 20~120 片）；被判空的都是整片本来
就在丢弃侧（`halfSpan` 保守多摘，裁完为空＝正确丢弃）；`check-cut-scene.mjs` 运行时读到
庑殿 2 个裁剪 mesh / 49500 顶点、十字歇山 4 个，默认预设是悬山（无翼角互裁，故为 0）。
`npm run build` 与 `check-corner`/`check-ridge-geo`/`check-cap-ridge` 回归通过。**待用户画面确认。**

**本轮已闭合（2026-12-13）：把「一刀切」统一到源码口径 `addBisect`，吻兽/垂脊接缝也跟着做。**
用户在逐瓦裁剪之后要求「就按 blender 里面的方法来做，包括吻兽和垂脊相接的位置都这样做」。
于是把裁切抽成一个通用件 `src/scene/bisect.ts`（= `utils.py:1938 addBisect`）：
半空间裁三角形 + **`use_fill` 封口**（切面边界环 → 耳切三角化补断面）。
- 瓦面：`tile-clip.ts` 的 `clipGeometryByPlane` 改为转调，`fill=true` —— 之前切完断面是
  张开的薄壳，从侧面能看进瓦腔；现在补出**壳厚那圈窄断面**（耳切，不是一张大平板）。
- 吻兽 ↔ 垂脊：症结不在「切不切」，而在**先收边再切**。弧长停在 y=0 时端面仍垂直于
  切向（斜切），切平面只能削掉越轴那一半，近侧仍是斜口，两半镜像后正面是个三角透空洞。
  改为**先沿末端切向越过中轴延伸**（延伸量 = 截面进深最大偏移 ÷ 末端切向进深分量，
  即「脊筒伸进吻兽座」），再按 y=0 平面整切（`bisectArrays`，`fill=false`：镜像的另一半
  就在同一平面上，补了反而多一道藏在座子里的隔墙）。`pieces` 只追加延伸所需的件数，
  `stepArc` 不变，脊筒节数外观不变。
- 顶点复用：`bisectArrays` 里「整片在保留侧」的三角形复用源顶点（`remap`），
  否则整块几何退化成非索引网格、顶点数翻三倍（弯筒首版 101776 → 49260）。
自检：新增 `check-cap-seam.ts` —— 13 个尖顶族垂脊，**跨面三角形 0、开口边 0、
切口边 278~354、面上顶点 1200+**（跨面 0 是「真的整切」的判据；没切的话末端斜口会
留下跨面三角形）。`check-tile-clip.ts` 增加「补封口」统计（抽样 48 片里 32~44 片补出
封口环，其余是整片在丢弃侧应丢的）。`check-cut-scene.mjs` 增加 `bent.*` 统计：七间重檐
歇山 `bent.cap.0` 49260 顶点、面上顶点 1200、z∈[−7.05,7.05]（两半对称）。
`check-cap-ridge` / `check-bent-ridge` / `check-corner` / `check-ridge-geo` 回归全过，
`npm run build` 通过。**待用户画面确认。**

## 2. 未闭合（按优先级，从第 1 项开始）

1. **山花板 / 博风板未画**（木作，非瓦作）。歇山山面是能看进去的洞。博风板目前用曲线带自建，
   无 `bofeng_source` 资产、未扣 `tileHeight`，板略高；歇山少 `direction='V'` 的水平裁剪。
2. ~~**套兽 `taoshou_location` 为 null**~~ **已闭合**（`diff:ridge` 41/41、残差 0；
   `ridge.ts` 的 `taoshou()` + `geom.eulerFrame()`，运行时 `npm run check:taoshou-scene`）。
3. **翼角侧的「瓦口点」标高**（`diff:tile` side mean 0.073 / eave 0.062，max 0.687）：
   `side_curve` 的抬高从 i=1 起恒 6·DK（已对），只有 i=0 的点要取**起翘后的檐口标高**
   （gold 7.10~10.76·DK）。这条决定翼角互裁界线的端点，见 docs/65 §4.2。
4. **三卷勾连搭（rs=8）的两山瓦面未出**：gold 出 2 张网，本实现只出 X 一张
   （山面末端是「卷棚圆脊 + 收山」的水平段）。`diff:tile` 剩下的 3 条就是它。
5. **庑殿/歇山瓦面互裁是整块瓦粒度**，边缘留一格锯齿，靠戗脊（宽 0.5 m）盖住；
   源码是真布尔。要干净必须做逐瓦布尔裁切。

## 3. 关键文件

| 文件 | 职责 |
|---|---|
| `src/core/spec/curve.ts` | NURBS/贝塞尔 → 弧长参数化，`sampleCurve` 等价 Blender `Resample Curve` |
| `src/core/spec/tile-array.ts` | `buildTileMesh` / `buildTileFaces` / `buildTilePieces` / `tileWidthReal` / `clipPiecesByHip` |
| `src/core/spec/surface.ts` | `MeshSurface.z(x,y)` / `meshSurface` / `hipBoundary`；越端点钳制到端点，不返回 null |
| `src/core/spec/tile.ts` | `roof_qiao_point` 为空时回退 `jiaoliang_child.qiao_point` |
| `src/scene/tile-geo.ts` | 资产 URL / `tileMatrix` / `mirrorSigns` / `mirrorGeometryX` / `splitByHandedness` |
| `src/scene/ridge-geo.ts` | `buildRidgePieces` + `buildTop/Front/SideTile/Corner/Side/Surround/Paoshou`；`cornerCurveFrom`；导出 `makePath/at/frameAt/isRoundRidge`；`arrayAlong` 的 `stopArc`；`capArcRange` 求山尖补段 |
| `src/scene/bent-ridge.ts` | 真弯筒顶点重映射：`buildBentSegmentGeometry(it,asset,dim,start,end)`（未镜像单份 → 山尖按 y=0 平面裁三角形 → 再镜像 → up）+ `buildBentRidgeGeometry`(卷棚整段) / `buildCapBentGeometry`(山尖补段) + `clipByCenterPlane` |
| `src/scene/bisect.ts` | 通用平面 bisect = 源码 `utils.addBisect`：半空间裁三角形（属性插值）+ `use_fill` 封口（切面边界环 → 耳切，跳过被包住的内环）；`fixWindingByNormals`；`bisectGeometry(Stats)` 带矩阵进世界系 |
| `src/scene/tile-clip.ts` | 翼角接缝逐瓦裁剪：`hipCutPlane`（求交线 → 竖直切割平面）+ `clipGeometryByPlane`(= bisect, `fill=true`) / `clipTileWithStats` |
| `src/scene/corner-eave.ts` | 翼角小连檐：`cornerEaveRings`(17 环) / `cornerEaveForms`(8 件) / `buildCornerEaveGeometry`（对角裁 = `bisectArrays` + 径向法线修正） |
| `src/scene/Stage.tsx` | `TileLayer` 数据源链；`AssetLoader` 按手性拆两批实例；`BentRidge` 弯筒 mesh（传 `build` 区分卷棚/山尖）；`CornerEave`(网格名 `corner.eave`) |
| `scripts/blender/export-tile-assets.py` | 导出 glb，含 `paoshou_0..10` |
| `scripts/analyze/check-tile-geo.ts` | ⑤ 项打印「镜像件 N / 拆分后仍为负 0」 |
| `scripts/blender/probe-corner-eave.py` | 拦在 `joinObjects` 之前抓小连檐真网格 + `crCurveData`（`-- <模板> <输出 json>`） |
| `scripts/analyze/check-corner-eave.ts` | 小连檐纯几何：截面/端点/铺装/法线/与 Blender 真值比对 |
| `scripts/analyze/check-corner-eave-scene.mjs` | 运行时核 `corner.eave` 网格（顶点数、NaN、四象限对称） |
| `scripts/analyze/check-ridge-geo.ts` | 按 Stage 口径接线 |
| `docs/63-瓦作-屋脊.md` | 瓦作完整推导（385 行），§14 是手性修复 |

## 4. 常用命令（纯文本验证，不截图）

> golden 样本（本机重生成，25 栋 × `getGridData,getRidgeData`）：
> ```bash
> "/d/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b \
>   --python scripts/blender/aca_golden.py -- \
>   --out "D:/tmp/golden-tile-full" --fn getGridData,getRidgeData
> ```
> 注意两点：**不要加 `--factory-startup`**（否则插件没启用，0 调用 FAIL）；
> `--out` 给**父目录**，脚本自己拼 `samples/`。

```bash
cd D:/桌面/building-main
npm run build                                    # tsc --noEmit && vite build
GOLDEN=D:/tmp/golden-tile-full/samples npm run diff:tile    # 47/50（余 3 条 = rs=8 两山瓦面）
npm run diff:ridge -- GOLDEN=D:/tmp/golden-tile-full/samples
npx tsx scripts/analyze/check-tile-geo.ts
npx tsx scripts/analyze/check-ridge-geo.ts
npx tsx scripts/analyze/check-corner.ts          # 歇山戗脊线打点核对（gold 口径，纯文本）
npx tsx scripts/analyze/check-bent-ridge.ts      # 卷棚罗锅脊真弯：末点闭合/弧顶水平核对
npx tsx scripts/analyze/check-cap-ridge.ts       # 山尖吻兽座补筒：起止/末端y=0/不越轴/卷棚排除
npx tsx scripts/analyze/check-tile-clip.ts       # 翼角逐瓦裁剪：跨界瓦拆分/顶点不越界/不误切空/补封口（glb 真顶点）
npx tsx scripts/analyze/check-cap-seam.ts        # 吻兽↔垂脊接缝：跨面三角形 0/开口边 0/切口边≥20（glb 真顶点）
npx tsx scripts/analyze/check-corner-eave.ts     # 翼角小连檐：截面/端点/8 件铺装/法线/与 Blender 真值（需 probe json）
node scripts/analyze/check-corner-eave-scene.mjs # 运行时：corner.eave 存在、顶点/NaN/四象限对称
node scripts/analyze/check-taoshou-scene.mjs     # 运行时：ridge_taoshou 四角各一只、四象限对称、倾角
npx tsx scripts/analyze/probe-taoshou.ts         # 套兽探针：逐栋打 gold 的 loc/rot 与我的戗脊端点
npx tsx scripts/analyze/probe-tile-cols.ts       # 瓦面行列数探针：gold 值 vs 取整前比值
node scripts/analyze/check-cut-scene.mjs         # 运行时读场景：tile.cut 网格数/顶点/包围盒，不截图
node scripts/analyze/audit-ridge-cut.mjs 七间重檐歇山  # ridge.cut 逐三角绕向审计，要求 flip=0
node scripts/analyze/check-wangban-scene.mjs     # puppeteer 读场景状态，不截图
```

黄金样本在 `D:/tmp/golden-tile-full/samples`，必须显式给 `GOLDEN=` 环境变量。
回归基线：瓦面差分 38/50；屋脊差分类型序列不变（正脊 50/50，垂脊 38/38）。

## 5. 口径与踩坑（别重新踩）

- Blender → three 的 `up(x,y,z)=[x,z,y]` 是**反射**（det=−1），不是绕 X 转 −90°。
  所以实例矩阵恰好一半为负；three 的 `WebGLRenderer` 只看 `object.matrixWorld.determinant()`，
  **不看实例级**。负行列式实例被当背面 → `DoubleSide` 再翻法线 → 整坡发暗。
  解法：`mirrorGeometryX` 烘进几何 + `splitByHandedness` 把矩阵转正（draw call 1→2）。
- 前坡行沿 y，两山行沿 x；`surfZ` 别把行轴/列轴搞混。
- 翼角起翘会让前坡檐口 y 超出两山范围 → 求交时钳制端点，不要返回 null。
- 正脊从 `-step/2` 铺满再镜像，避免脊心叠层。
- 跑兽高度沿标架 `ez` 抬（世界上向在法平面的投影），不要沿世界 Z，否则陡坡段沉进脊筒。
- 贴瓦/脊件**必须来自 `.blend` 真实顶点/面数据内嵌到代码**，不许 `BoxGeometry`/`LatheGeometry`
  按「比例、近似」凭空画；运行时不读外部模型/图片文件。

## 6. 用户约定（务必遵守）

- **动手前先复述对需求的理解，等用户确认再执行。**
- 「按照 / 参考 / 像 X 一样」要问清是复制还是只参考形状；「不要 / 没有 / 不对」要确认是删除还是换位/变形。
- 外观类需求**一次只改一个点**，用文字描述或 A/B 让用户指认；不攒一堆改动，不自行补全意图。
- **一律不用截图验证，也不生成截图文件。** 用构建、单元测试、读取 DOM/状态文本等纯文本方式确认。
- 现有柱顶石（方座 + 鼓镜程序化重建）是不符合 `.blend` 来源规则的遗留实现；是否返工必须先问用户。
