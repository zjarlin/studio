/**
 * 无 Cordis 运行时用的窄入口：唯一的 Inversify 注册表本身。
 *
 * 页面图元沙箱、截图夹具、独立预览与验收脚本用 `createHostContainer()` 建一个容器，
 * 把宿主端口按 `Symbol.for('host:xxx')` 绑进去；绑定即广播，端口模块的 live binding
 * 自动跟上，不需要第二套 `configureHostXxx()` setter。
 *
 * 不带 `@deepseek-ai/cordis`：这些宿主没有 Fiber，容器卸载由调用方自己 `dispose()`。
 */
export { createHostContainer, type DiContainerHandle } from './backend/container.ts'
