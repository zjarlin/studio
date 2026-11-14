# 示例：首页概览（多文件 Vue 图元）

把宿主首页 `ui/src/pages/home/index.vue` 的最简版拆成一个**多文件源码包**，用来验证
图元工坊「源码 → 多文件 Vue 组件」链路（`SymbolSourcePackage` v1，入口 `Main.vue`）。

已在本地 5174 dev server 的图元工坊里创建为全局图元 `custom_10`「首页概览（多文件）」，
保存后重新打开可原样回填 7 个文件并重新编译（编译产物 129 KB，无诊断）。

## 文件怎么分

| 文件 | 职责 | 对应宿主原页面 |
| --- | --- | --- |
| `Main.vue` | 入口：`withDefaults(defineProps)` 收 `title/subtitle/label/value`，`defineEmits<{open:[path:string]}>()` 抛导航意图，拼装三个子组件 | 首页模板骨架 |
| `components/HomeWelcome.vue` | 欢迎卡：标题、副标题、状态胶囊、纯 CSS 插画 | 首页 hero 区 |
| `components/QuickEntryCard.vue` | 快捷入口卡（blue/teal/violet 三色），点击发 `open` | 首页三张入口卡 |
| `components/WorkspaceTips.vue` | 底部三栏提示 | 首页「从这里开始」 |
| `components/AppIcon.vue` | 线性图标，全部内联 `<path>` | 原页面用图标组件的地方 |
| `data/home-content.ts` | `HomeEntry` / `WorkspaceTip` 类型 + 文案常量 | 首页的静态配置 |
| `styles/home.css` | 全局布局与 ≤480px 紧凑档 | 首页外层布局 |

## 组件契约

- 输入：`label` → 厂站名（默认「示例水厂」）、`value` → 在线点位数（默认 42）；
  画布节点的 `config.componentProps` 和工坊的「组件参数 JSON」覆盖同一套字段。
- 输出：`open` 事件 → 包成 `CHANGE` 事件 `{source:'component',event:'open',args:[path]}`。
- 尺寸：图元盒默认 128×128，所以样式里给了 `@media (max-width:480px)` 紧凑档（只留欢迎卡）；
  放进更大的盒子（≥481px）自动铺开成三卡布局。

## 编译约束（踩过的坑）

- 不支持 `@element-plus/icons-vue` 之类的图标包导入 → 图标一律内联 SVG。
- CSS 只接受副作用 `import './x.css'`；样式里的 `url()` 与 `@import` 会被拒绝 → 纯渐变/图形，无外链图片。
- 单文件模式不支持 TypeScript；想要 `.ts` / `<script setup lang="ts">` 必须用多文件模式。
- `vue` 与 `echarts` 是唯一预置运行时；其他依赖要写精确版本走 npm 静态内联。
- 子组件里 `import type { HomeEntry } from '../data/home-content'` 走类型擦除，不会进运行时闭包。

## 复核

```bash
# 编译产物在浏览器 iframe 里独立运行，本地只做静态核对，构建/验收在 182。
ssh -p 50022 root@61.163.60.12 '...'
```

图元存于后端 `PUT /admin-api/iot/scada-asset/symbols`，`content.html.sourcePackage.files` 保 7 个文件、
`content.html.source` 保编译产物；两者缺一不可（只存 html 会丢失可再编辑的源码）。
