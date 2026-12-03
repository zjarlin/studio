# 首屏骨架

`@zjarlin/startup-skeleton` 在 Vite 处理入口时把骨架的 HTML、CSS 和退场脚本内联进页面，
不增加资源请求，也不等 Vue、组件库或 Cordis 初始化。默认用于宿主的 `index.html` 和 `#app` 挂载点；
首个内容元素出现时移除骨架，等待超过 12 秒时显示刷新入口。窄屏使用单列，尊重系统深色和减少动态效果设置。

## 在 Studio 宿主使用

已接入 `vitePlugins()` 的宿主只需在前端的 `package.json` 声明工作区依赖，再从工作区根执行 `bun install`：

```json
{
  "dependencies": {
    "@zjarlin/startup-skeleton": "workspace:*"
  }
}
```

移除依赖后，下次启动开发服务或构建时就不再注入。宿主保留原来的 `<div id="app"></div>`，
无需复制本包里的页面片段，也不用在 Vue 主入口注册组件。

尚未接入自动发现的 Studio 宿主，可以在 Vite 配置里一次性加入：

```ts
import { fileURLToPath } from 'node:url'
import { vitePlugins } from '@zjarlin/permission-meta/vite-plugins'

// 传入前端 package.json 所在的目录。
const plugins = [vitePlugins(fileURLToPath(new URL('.', import.meta.url)))]
```

独立 Vite 项目也可以直接从 `@zjarlin/startup-skeleton/vite-plugin` 导入默认工厂，
在既有的 `plugins` 数组里调用一次。当前从 Studio 工作区消费，尚未发布到 npm。
