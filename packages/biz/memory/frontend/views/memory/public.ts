// 随心记功能切片的公开入口（SPI）。
//
// 同包内的兄弟切片（`components/`、`dialogs/`）只能从这里取纯函数与布局，
// 不能直连 `./query.ts` 这类实现文件 —— 门禁按「切片」判跨目录直连，
// 公开入口是唯一被允许的窄口，也让「哪些东西算公共」显式可读。
//
// 这里刻意**不导出组件**：组件的公开入口在 `components/public.ts`，
// 否则 `MarkdownView.vue` 引本文件会与「本文件引 MarkdownView」形成循环。
export * from './query.ts'
export * from './format.ts'
export * from './markdown.ts'
export * from './images.ts'
export * from './share.ts'
export * from './graph-layout.ts'
