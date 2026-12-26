// @vue/devtools-core 8.2.1 的分发包只带运行时代码；这里声明页面实际使用的函数表入口。
declare const __STD_DEVTOOLS_EDITOR_LINK__:
  | {
      id: string
      label: string
      base: string
      root: string
      remote: string
    }
  | null

declare module '@vue/devtools-core' {
  export const functions: object
}

declare module 'sortablejs' {
  const Sortable: unknown
  export default Sortable
}
