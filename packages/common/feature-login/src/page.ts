// 路由页入口（`@zjarlin/feature-login/page`）。
//
// 单独一层 TS 门面而不是直接写 `./src/LoginPage.vue`：宿主的别名（Vite resolve.alias
// 与 tsconfig paths）都把子路径映射到 `src/*`，`.vue` 后缀不在 TS 的隐式解析列表里，
// 只有 `.ts` 门面能让「别名」与「package.json exports」给出同一个落点。
export { default } from './LoginPage.vue'
