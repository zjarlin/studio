# 图元源码包

这是图元工坊的源码包校验、包内解析与编译模块，不负责存储、编辑器状态或 iframe 权限。输出继续交给既有 HTML 图元 sandbox；不在宿主执行作者模块。

```js
import { compileSourcePackage, validateSourcePackage } from './index.mjs'

const source = validateSourcePackage({
  version: 1,
  entry: 'Main.vue',
  dependencies: ['vue'],
  files: [
    { path: 'Main.vue', content: '<script setup lang="ts">import { label } from "./label"</script><template>{{ label }}</template>' },
    { path: 'label.ts', content: 'export const label: string = "设备"' }
  ]
})
const result = compileSourcePackage(source, {
  typescript,
  vueRuntime,
  previewEntry: 'Main.vue'
})
// result.html 写入既有 html.source；源码包单独保存，不能只保存编译结果。
```

`typescript` 是宿主已有 TypeScript 模块的编译 API；`vueRuntime` 是宿主固定的 `vue/dist/vue.runtime.global.prod.js?raw` 内容，不由作者输入。依赖注入避免此模块自行下载编译器或浏览器解析 Node 内置模块。宿主应按需导入编译器并通过生产浏览器验证其打包结果。

## 契约与结果

- `validateSourcePackage(unknown)` 返回标准化副本；`files` 为 `{path, content}[]`，便于显式检测重复路径。仅接受版本 1。
- `resolvePackageImport(package, importer, specifier)` 返回 `{kind: 'file'|'runtime', id}`。明确文件名优先，省略扩展名或目录 index 只在唯一候选时成立。
- `compileSourcePackage(package, options)` 返回 `{html, entry, files, dependencies}`。`files` 是实际编译依赖闭包，`dependencies` 是实际所需固定运行时。
- 失败抛 `SourcePackageError`，`diagnostic` 含 `code/file/message`，解析器能提供位置时附 `line/column`。编译失败不返回部分产物，调用者应保留草稿及之前可用版本。
- 允许 `.vue`、`.ts`、`.js`、`.mjs`、`.css`。入口及独立预览入口必须是包内 `.vue`。
- 允许显式声明的 `vue`、`echarts`。Vue 运行时内联；ECharts 沿用 `data-symbol-runtime="echarts"` 与 `window.echarts` 的既有 iframe 接入，不下载其他 npm 依赖。

限额按 UTF-8 计算：最多 32 文件、单文件 128 KiB、源码总计 512 KiB、编译 HTML 2 MiB。它们是本模块的上界，不会覆盖后端现有资产限额；持久化接入必须使用前后端均接受的更小上界，不能截断文本。

## 第一阶段边界

支持静态相对导入、具名/默认/命名空间导入、模块重导出、Vue SFC 的 JS/TS、模板、scoped CSS，以及 JS 副作用导入 CSS。每个模块变为静态函数工厂，生成代码无 eval、Function 或动态脚本加载。

明确拒绝循环依赖、动态 import、CommonJS 作者模块、任意裸包/URL/应用别名导入、路径穿越、CSS Modules、SFC 外部 src、CSS `@import` / `url()` / 转义资源路径和预处理语言。第一阶段没有资源文件、跨资产版本引用或声明文件虚拟文件系统；依赖外部类型文件的 Vue 宏会给编译错误。TypeScript 只做语法转换和转换诊断，不提供完整语义类型检查。

编译校验不是 JavaScript 安全沙箱：作者代码仍可使用浏览器语法和全局对象，必须留在已有受限 iframe / CSP 中，不能挪到宿主执行。此模块不创建 iframe、不改 sandbox/CSP、不注入宿主服务。

## 验收

仅在 182 TeamCity 构建机执行：

```bash
node --test studio/packages/biz/scada-ui/src/graphics/symbol-source-package/*.test.mjs
```

用例执行生成脚本，再用真实 Vue SSR 渲染入口与子组件，验证 TS/JS 模块结果、输入更新、重导出与 raw-text 转义；负样本覆盖路径、依赖、循环、编译诊断与限额。执行脚本的 Node VM 仅存在于测试，不进入浏览器编译模块，也不作为安全隔离实现。

2026-11-13 已在 182 通过源码包 7/7 测试；工坊生产浏览器夹具 5/5、目标类型检查通过，日志见 `studio/docs/features/code-in-database/README.md`。浏览器夹具使用内存保存；真实 HTTP 持久化与原生 canvas 绘制仍属于后续集成。
