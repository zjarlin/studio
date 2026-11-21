// 固定 404 路由入口，供宿主懒加载挂载。
//
// 保留这层 `.ts` 门面而不是让宿主直接写 `NotFoundPage.vue`：`.vue` 后缀不在 TS 的隐式
// 解析列表里，宿主的 Vite alias 与 tsconfig paths 都指向本包目录，只有 `.ts` 文件能让
// 「别名」「package.json exports」与「类型检查」落到同一个落点。
// 包只有这一个路由页，`"."` 就是入口，不再另外开 `./page` 重复一层。
export { default } from './NotFoundPage.vue'
