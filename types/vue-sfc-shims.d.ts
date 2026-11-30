// 给**非 vue-tsc** 的 tsc 用的 `.vue` 兜底声明。
//
// 为什么需要：本文件只被 `studio/tsconfig.json`（编辑器 / ts-plugin 视图）include。
// 那个视图用仓库根的 `typescript`（6.0.3）跑，**没有** vue-tsc 的 `.vue` 语言服务，
// 于是 `import X from './Foo.vue'` 一律 TS2307「找不到模块」—— 67 条假错里绝大多数
// 都是这一条，真正的问题被淹在里面。
//
// 为什么不是放在 `ui-kit/frontend/types/` 下：`ui/tsconfig.pages.json` 用
// `../studio/packages/common/ui-kit/frontend/types/**/*.d.ts` 通配 include，
// 放那儿会被宿主的 vue-tsc 一并收进去，让**所有** `.vue` 退化成
// `DefineComponent<Record<string, unknown>, …>`，宿主侧的真实类型检查随之消失。
//
// 为什么通配声明不削弱宿主的真类型：TypeScript 只在**解析不到真实文件**时才用
// 通配模块声明。vue-tsc 能解析 `.vue`，真实模块永远优先。
declare module '*.vue' {
    import type { DefineComponent } from 'vue'
    const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
    export default component
}
