// 随心记页面组件的公开入口（SPI）。
//
// 对话框切片不直接 `import '../components/MarkdownView.vue'`：切片之间只认公开入口，
// 这样组件改名 / 挪目录只需要改这一个文件。
export { default as MarkdownView } from './MarkdownView.vue'
export { default as MemoryGraphView } from './MemoryGraph.vue'
