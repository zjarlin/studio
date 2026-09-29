# IoT 桌面 Sidecar

`sidecars.json` 由生成的 Electron 宿主读取。当前配置启动官方 Node-RED：

- `node` 运行 `node_modules/node-red/red.js`；
- 用户目录和流程文件位于 desktop 数据目录下的 `node-red/`；
- 编辑器挂在 sidecar 的真实 loopback origin，Vue 页面通过 `window.__codeStudioSidecars` 发现它。

`sidecars/package.json` 与 `package-lock.json` 只声明 sidecar 依赖。`desktop/build.cjs`
在 staging 前执行 `npm ci --omit=dev`，不会把 Node-RED 依赖纳入应用自己的 `package.json`。
构建产物里的 `Resources/sidecars/node_modules` 即完整运行时。

Node-RED 是可选 sidecar；启动失败不会阻止 JVM 后端和主界面启动。桌面菜单的
“Node-RED”页面会提示 sidecar 未运行，而不是伪造空编辑器。

## 本地验证

先安装 sidecar 依赖，再用真实桌面 smoke 启动：

```bash
cd apps/iot-app/desktop/sidecars
npm ci --omit=dev
cd ..
node -e "require('../../../../packages/cli/templates/desktop/sidecars.cjs')"
```

正式构建会重复安装并验证，无需提交 `node_modules`。
