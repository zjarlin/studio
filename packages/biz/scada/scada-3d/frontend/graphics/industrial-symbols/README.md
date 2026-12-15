# 三维图元工坊

**画面工作台 → 图元工坊 → 3D 图元**。也可打开 `#/scada/screen?tool=workshop&workshopTab=symbols&symbolView=3d`。
图元维度只筛选工坊，不会把已有的 2D 画面切换成空的 3D 画布。

![已发布图元与内置模板](docs/workshop.png)

## 制作与放置

1. 在 12 个内置设备中点「基于模板新建」，或点「新建 3D 图元」选择 Vue SFC、GLB 素材或参数化设备。
2. 填名称，选择设备族和尺寸。在三维视口拖动旋转、滚轮缩放，点「适应视图」复位。预览校验通过后点「发布图元」。标识由名称派生，改名不改变原标识。
3. 新建空白画面，在首次保存前选 3D，或打开已有三维画面。点击左侧已发布图元放置实例。选中后可以调整位置、尺寸、旋转和颜色，带旋转电机的实例可单独启停。
4. 点「连线」，从一台设备的输出端口连到另一台的输入端口，介质必须相同。保存画面，再进入「运行」。运行视口允许观察、旋转和缩放，不提供编辑工具。

![三台设备与两条管线](docs/scene.png)

## 使用 GLB

在「新建 3D 图元」中选「GLB 素材」。模型下拉框按分类分组，可输入分类名、中文名称或文件名，例如 `罐体容器`、`立式储罐` 或 `vertical-storage-tank.glb`。选中后，左侧显示原始模型的网格、面数、材质与包围盒，右侧按设备尺寸预览实际外观。设备族决定端口，模型决定外观。

桌面和手机都从图元工坊进入。旧 `tool=models` 与 `tool=workshop&workshopTab=models` 书签会转到「3D 图元」。[模型目录](../model-library/README.md)和画面中保存的 `modelId` 不变，不需要重新发布图元。

![GLB 选择与预览](docs/glb-preview.png)
![手机 GLB 预览](docs/mobile-glb-preview.png)

## Vue SFC 示例

新建后自带可编辑样例。下面的组件使用宽、高、深 `3 × 4 × 3` 米，两个端口和一个可启停电机。

```vue
<script setup lang="ts">
defineProps<{ color: string; running: boolean }>()
</script>
<template>
  <Group>
    <Box :size="[2.6,2,2.4]" color="#cd2678" />
    <Box :size="[2.7,0.16,2.5]" :position="[0,1,0]" color="#e2e8f0" />
    <Motor :position="[0,1.4,0]" :size="[2,0.7,1]" :color="color" :running="running" />
    <Port name="feed" direction="in" :position="[-1.3,0,0]" />
    <Port name="drain" direction="out" :position="[1.3,0,0]" />
  </Group>
</template>
```

- `Group` 为唯一根节点，直接子节点最多 64 个几何体，可另加 `Port`。尺寸与位置单位为米，原点是设备中心，Y 轴向上，`rotation` 是三轴角度数组。实例尺寸变化同步缩放几何和端口坐标。
- `Box`、`Motor` 接受 `size`，`Sphere` 接受 `radius`，`Cylinder` 接受 `radius` 和 `height`。颜色用六位十六进制或 `:color="color"`。仅 `Motor` 可用 `:running="running"`；开关表示动画状态，不代表现场采集值。
- `Port` 使用唯一的 `name`、`direction`（`in`、`out`、`both`）、`position` 和可选的 `diameter`。端口介质按设备族和当前场景确定。
- 这是 Vue 单文件组件的声明式子集。解析模板和可选的 `defineProps` 声明，不执行作者脚本，不支持导入、事件、任意表达式、样式块或网络请求。语法错误时保留上一次预览，不能发布。

![桌面 SFC 预览](docs/sfc-preview.png)
![手机 SFC 预览](docs/mobile-preview.png)

## 发布与回放

工坊走全局 `SYMBOL` 的权限和修订校验。`content.industrialSymbol` 保存来源、设备族、颜色、尺寸以及可选源码和端口，`parts` 中的 PNG 仅作缩略图。2D 图元列表不会拿它当成二维部件。

放置设备时将标识、修订号和渲染数据写入 `industrialScene.equipment[].symbol`，不带 SFC 源码。实例复用同一场景、相机和渲染器。发布新修订不会替换旧画面里的设备，归档图元也不会使旧画面依赖在线目录。GLB 只记录随包素材的稳定标识，回放仍需保留对应素材；不支持任意外链或上传新网格。新增图元无需重新打包，已打开的其他工作台重新进入画面即可读取新目录。

![桌面运行视口](docs/runtime.png)
![手机运行视口](docs/mobile-runtime.png)

## 验收记录：2026-12-14

本地 `okm252`，下列命令均退出 0：

- `bun run --cwd ui typecheck`（宿主、页面、其余 Studio 前端）和 `bun run --cwd ui test:industrial-authoring:types`。
- 在 `ui` 下执行 `node scripts/scada/run-tests.mjs '../studio/packages/biz/scada/scada-3d/tests/**/*.test.mjs' '../studio/packages/biz/scada/scada-kernel/tests/industrial-scene-dsl.test.mjs' '../studio/packages/biz/scada/scada-symbols/tests/**/*.test.mjs' '../studio/packages/biz/scada/scada-ui/tests/**/*.test.mjs'`，263 项通过。旧清单分页用例随独立页移除，增加旧布局兼容和模型搜索用例。
- `node --test ui/test/workspace-height-guard.test.mjs` 9 项通过；`bun run --cwd ui test:workspace-explorer:types`、`bun run --cwd ui check:breakpoints`、`bun run check:catalog`、`bun run check:agents` 通过。
- `bun run --cwd studio/packages/biz/scada/scada-asset test --test-name-pattern '三维工坊图元|validateSymbolSnapshot'`，10 项通过，11 项数据库用例跳过。后端源码和本次改动的测试按包配置定向类型检查无诊断。

浏览器在 `okm182` 的隔离 Chromium 151 上运行，SwiftShader WebGL，Playwright 通过 CDP 连接，开发服务通过 SSH 反向转发。实际 Vue 路由、Monaco、Three.js 与 GLB 文件，登录、资产接口和告警连接使用内存夹具。没有在生产环境写入图元，未做数据库落库、打包发布或 TeamCity 流水线验收。

从仓库根运行 `bun run --cwd ui test:industrial-symbol-workshop:browser`。远程验收传入 `WORKSHOP_BASE`（浏览器可访问的前端地址）和 `PLAYWRIGHT_CDP`（浏览器调试入口）。不传时脚本启动隔离缓存的 Vite 和本机 Chromium，需在允许浏览器验收的主机运行。

该命令退出 0。验证 2D/3D 分类、前进后退和刷新，粘贴非法源码后禁止发布，SFC 发布后修订至 v2，内置设备与 GLB 发布后直接入图。三台设备共用一个 Three.js 视口，两条管线分别接入 `feed` 和 `drain`。移除夹具中的全局图元后重新加载，编辑与运行仍显示已保存的几何。桌面 `1600 × 1000` 和手机 `390 × 844` 的 WebGL 像素采样均验证拖动前后投影改变，换向后边缘无裁切，控制台无错误。

入口合并复验：`test:industrial-symbol-workshop:browser` 退出 0。桌面导轨与手机页签均只保留画面、图元工坊、接口库；两种旧书签保留宿主查询参数，前进后退不再经过旧页。先验证未选 GLB 时没有下载网格，再按分类、中文名、文件名查找，从三叶离心泵切换到立式储罐，检查三角面数据、预览像素、图元和画面中的 `modelId`。

侧栏和二维工坊回归：在 `ui` 目录用 Playwright CDP 连接同一台隔离浏览器，分别运行 `scripts/verify-workspace-explorer.mjs`（14 项）和 `scripts/verify-workshop-symbols.mjs`（8 项），均退出 0。原有画布回归 `ui/scripts/verify-component-renderer-workspace.mjs`（8 项）和 `ui/scripts/verify-canvas-scene-view.mjs`（11 项）此前通过。已有画面重开不再显示维度切换，自动和 DOM 渲染偏好保持独立，混合画面旧链接仍可回放。

未通过的仓库检查：`bun run --cwd ui lint` 在 `ui/test/metadata-page-agent.test.ts:42` 报缺少 `modelValue` 默认值；在 `studio` 执行 `node scripts/feature-package-check/cli.mjs` 报 `runtime-crud/frontend/FieldDialog.vue` 表单未采用契约渲染。两项均退出 1，未改这些文件。此前 `scada-asset` 全包 `tsc` 也因 `tests/route.test.ts` 的请求与响应类型错误退出 1。
