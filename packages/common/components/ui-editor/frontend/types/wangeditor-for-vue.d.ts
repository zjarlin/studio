// `@wangeditor/editor-for-vue` 的 package.json 有 d.ts，但 `exports` 没声明 types，
// 在 bundler 解析下会退化为 any。这里只声明模板实际使用的两个导出。
declare module '@wangeditor/editor-for-vue' {
  import type { DefineComponent } from 'vue'

  export const Editor: DefineComponent<Record<string, unknown>>
  export const Toolbar: DefineComponent<Record<string, unknown>>
}
