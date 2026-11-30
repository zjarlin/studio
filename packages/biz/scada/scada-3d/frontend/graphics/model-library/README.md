# 模型素材库（GLB 预览）

读 `@zjarlin/scada-resource` 里的 GLB 实体模型，只读预览面数、材质与包围盒。
图元工坊的「模型素材」页签就是它。

## 一句话原理

**同名 SVG 是这份 GLB 的等轴测投影**，两者由 `tools/blender` 里同一份参数化几何产出。
所以这里看到的实体，就是图纸上那个符号的真身——不存在「手绘图与三维对不上」。

## 文件

| 文件 | 职责 |
| --- | --- |
| `models.core.mjs` | 纯函数：glob 键 → 条目、分组、筛选。**不碰磁盘也不碰 Vite**，因此 `node --test` 能直接跑。glob 键有三种真实形状（别名、宿主解析后的相对路径、裸 `glb/…`），归一规则就在 `relativePathOf` |
| `models.catalog.mjs` | 两件 Node 做不到的事：`import.meta.glob('@scada-resource/glb/**/*.glb', { query: '?url' })` 与 `specs/targets.json?raw` |
| `ModelViewport.vue` | 单个 GLB 的 WebGL 视口：`GLTFLoader` 载入、按包围盒对相机、释放旧几何 |
| `ModelLibrary.vue` | 列表 + 分类筛选 + 信息面板；`ModelViewport` 走异步边界 |
| `messages.ts` | 本目录的中英文词条（`useScope: 'local'`） |

## 三条不能改的约定

1. **清单只补名字，不决定去留**。磁盘上有、`specs/targets.json` 里没有的 GLB 仍会列出，
   标成「未登记」——那是 Blender 的中间产物，看得见比静默消失好。
2. **按路径去重，不按 URL**。素材里存在逐字节相同的一对文件
   （`meter/flowmeter.glb` 与 `meter/electromagnetic-flowmeter.glb`，2026-11-28 实测），
   它们是不同素材名、各有清单条目；按 URL 合并会让其中一个从列表里消失。
   重复多少对是 Blender 侧的事，这里只保证不受它影响。
3. **一次只留一个模型在场景里**。整包近百个 GLB 合计十几 MB（2026-11-28：99 个、
   11.3 MiB），同时建树会撞浏览器的 WebGL 上下文上限（16 个），症状是「点着点着
   画布变黑」。切换时几何、材质、贴图逐个 `dispose`，见 `ModelViewport.vue` 的
   `disposeModel`。

## 依赖方向

`three` 只在本包出现（全仓唯一）。`scada-symbols` 不预览三维，也不依赖本包：
两个预览器服务不同的东西——组件库读**图元**（可绑定、可改参数的 SVG/HTML/Vue 组件），
这里读**素材**（随包发布的静态网格）。

## 验收

纯函数用例（本机可跑）：

```bash
node --test studio/packages/biz/scada/scada-3d/tests/model-catalog.test.mjs
```

素材与加载链路（本机可跑，需要 `ui/node_modules/three`；缺 three 时第 4 条跳过）：

```bash
node --test studio/packages/biz/scada/scada-3d/tests/model-glb.test.mjs
```

第 4 条用 three 官方的 `GLTFLoader` 逐个解析全部素材，断言包围盒非空、长边落在
2.0 附近、底面不低于 `y=0`——这是「浏览器里画得出来」在 Node 侧能验证到的极限。

浏览器验收（需要真实 Chromium + WebGL）：

```bash
cd ui
PLAYWRIGHT_MODULE=playwright-core bun run test:model-library:browser
```

本机没装 `playwright` 包时用 `PLAYWRIGHT_MODULE=playwright-core` 指向已有副本；
Chromium 不是系统包时用 `CHROMIUM_PATH` 指定可执行文件（NixOS 上要指 `/nix/store/…/bin/chromium`
这个 wrapper，直接指 `chrome-linux64/chrome` 会因为绕过 wrapper 而报缺 `libatk` / `libX11` /
`libnspr4`——那不是「机器跑不了浏览器」，只是找错了二进制）。
证据落在 `ui/artifacts/model-library/`：清单、渲染、连续切换、搜索、分类五张截图。

2026-11-28 本机实测：纯函数 8 条、素材 4 条全绿；浏览器验收 7 条全绿。
这套浏览器用例抓到过三个只有真跑才暴露的缺陷，都是纯函数用例看不见的：

1. `import.meta.glob` 的键在宿主里被解析成 `../studio/…/glb/pump/x.glb`（不是别名前缀），
   于是分类退化成路径段 `studio`、清单一项都对不上；现在按最后一个 `/glb/` 段切。
2. 词条占位符写 `{count}`、传参写 `total`，整句渲染成「 个模型 · 个已登记」。
3. 筛选把选中项排除后详情仍显示旧模型：左边一列阀门、右边画着弯头。

同一个目录还有第二套验收，回答的是另一个问题——「它确实接进了工坊、并且不拖累
另外两个页签」。它挂的是生产组件 `WorkshopPanel`（不是本目录的组件）：

```bash
cd ui
PLAYWRIGHT_MODULE=playwright-core bun run test:workshop-models:browser
```

六条断言里最要紧的是第一条：停在图元工坊时，模型素材的 chunk 与 GLB 一个都没请求。
`defineAsyncComponent` 加「首次访问才挂载」两层叠起来才有这个结果，去掉任何一层都会
在首屏多付一次载入。反过来，「切回来筛选还在」保证别把它改成 `v-if`。
