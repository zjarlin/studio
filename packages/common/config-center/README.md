# Config Center（前端）

运行期应用配置中心：宿主用 Vite 环境变量确定「应用是谁、后端在哪」，其余所有
「发版之后还想改」的内容（标题、logo、主题色、语言、页签/页脚、登录页展示、DevTools 门控）
都在 `mount()` 之前从后端取一次。

仓库内通过 `@zjarlin/config-center` 消费；未发布为独立 npm 制品。

- 公共入口：`src/index.ts`
- 构建期解析：`src/env.ts`
- 传输：`src/client.mjs`（一次带超时的 GET，失败不抛；包络按 `code === 0` 判成功）
- 归一化白名单：`src/normalize.mjs`
- Agent 使用与验证边界：[`AGENTS.md`](./AGENTS.md)

## 为什么不再用 app.config.json

静态 JSON 有两类字段混在一起：`appId` / `basePath` / `apiBase` / `dataMode` 是**部署事实**，
构建时就写进了资源路径和请求客户端；而 `title` / `themeColor` / `login` / `devtools` 是**运营内容**，
放在产物里就意味着「改一句品牌文案要重新构建发版」。

所以按判据拆开：**浏览器发出任何请求之前就必须确定的，进 `VITE_*`；其余全部走后端。**
后端的存放位置是 `infra_config` 的 `category='ui'` 若干行，见宿主仓的种子迁移。

## 最小使用

```ts
import { createConfigurationCenter, readBuildConfiguration } from '@zjarlin/config-center'

const build = readBuildConfiguration(import.meta.env)
const center = createConfigurationCenter({ build, defaults: { title: build.title, themeColor: '#409eff' } })
await center.load()          // 必须在 createApp()/mount() 之前
Object.assign(appConfig, center.value)
```

不自动请求是刻意的：自动请求会让人误以为「读到的时候一定是远端值」，而实际拿到的是默认值。
