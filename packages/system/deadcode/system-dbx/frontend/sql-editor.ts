/**
 * SQL 编辑器：Monaco 的**按需**加载与最小配置。
 *
 * ## 为什么动态 import
 *
 * Monaco 是这套前端里最重的一块（`esm/vs/index.js` 连带编辑器内核与几十个
 * contribution，压缩后仍以兆计）。工作台只是一个页面，首屏不该为它付这份体积；
 * 而 `import('monaco-editor')` 让打包器把它切成独立 chunk，只有真正打开这一页
 * 且编辑器挂载时才拉。
 *
 * ## 为什么只需要一个 worker
 *
 * Monaco 的 worker 是**按语言**分工的：JSON / CSS / HTML / TypeScript 各有一个
 * 语言服务 worker，负责诊断与补全。SQL 没有语言服务（`basic-languages` 里
 * `sql` / `pgsql` / `mysql` 都只是 Monarch 语法高亮），所以：
 *
 * - `getWorker` 一律返回**通用编辑 worker** —— 它承担分词、链接检测、差异比对；
 * - 一个语言服务 chunk 都不引，界面上的补全也就只剩「按当前文档出现的词」。
 *
 * 这是有意的取舍：接一个真正的 SQL 语言服务（`pg` 的 catalog 做补全源）要先把
 * 整个库的表/列索引搬到浏览器，那是另一个功能的体量。**现在写清楚「没有补全」，
 * 比装作有补全、结果补的是错的表名要好。**
 *
 * ## 为什么 worker 用 `?worker` 而不是路径字符串
 *
 * Vite 的 `?worker` 后缀会把它编译成 `new Worker(new URL(...), {type: 'module'})`，
 * 走打包器的 chunk 图 —— 生产构建里 worker 与主包共享 hash 与 publicPath。
 * 手写 `'/assets/editor.worker.js'` 只在 dev server 成立，产物一部署就 404
 * （Monaco 对 worker 加载失败**不报错**，症状是「补全没了、折叠也没了」）。
 */
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'

/** 页面需要的编辑器能力。只暴露用到的那几个，不把整个 namespace 漏出去。 */
export interface SqlEditor {
  /** 取当前文本。 */
  readonly value: () => string
  /** 整体替换（历史回填、插入表名）。 */
  readonly setValue: (text: string) => void
  /** 只读开关：执行中锁住输入，避免「跑的是哪一版」说不清。 */
  readonly setReadOnly: (readOnly: boolean) => void
  /** 焦点回到编辑器（执行完让用户能接着改）。 */
  readonly focus: () => void
  readonly dispose: () => void
}

interface MonacoModule {
  readonly editor: typeof import('monaco-editor').editor
}

/** 宿主元素上挂一个编辑器，返回受控句柄。 */
export async function createSqlEditor(
  host: HTMLElement,
  options: {
    readonly value: string
    readonly readOnly: boolean
    /** 按 Ctrl/Cmd+Enter 时回调；返回 `true` 表示已处理（编辑器不再插入换行）。 */
    readonly onSubmit: () => boolean
  },
): Promise<SqlEditor> {
  // worker 只在这一刻装配：`getWorker` 是 Monaco 首次需要一个 worker 时才查的，
  // 而那时本模块已经求值完，`Milestone` 表就在这里。
  ;(self as unknown as { MonacoEnvironment?: unknown }).MonacoEnvironment = {
    getWorker: () => new EditorWorker(),
  }
  const monaco = (await import('monaco-editor')) as unknown as MonacoModule
  const light = document.documentElement.classList.contains('light')
  const editor = monaco.editor.create(host, {
    value: options.value,
    language: 'sql',
    theme: light ? 'vs' : 'vs-dark',
    automaticLayout: true,
    readOnly: options.readOnly,
    fontSize: 13,
    lineHeight: 20,
    tabSize: 2,
    minimap: { enabled: false },
    // 逐行高亮会在滚动时重绘整屏，工作台不需要它。
    renderLineHighlight: 'none',
    scrollBeyondLastLine: false,
    // 一条长 `in (...)` 列表不该被折成十几行：横向滚动更好读懂对齐。
    wordWrap: 'off',
    padding: { top: 8, bottom: 8 },
    scrollbar: { alwaysConsumeMouseWheel: false },
    // 补全来自「当前文档里出现过的词」——这正是本文件头说的「没有语言服务」的形态。
    quickSuggestions: { other: true, comments: false, strings: false },
  })
  const subscription = editor.onKeyDown((event) => {
    const keyboard = event.browserEvent
    const submit = (keyboard.ctrlKey || keyboard.metaKey) && keyboard.key === 'Enter'
    if (!submit) return
    // 必须自己 `preventDefault`：否则 Monaco 会把这一下当成「插入换行」，
    // 于是每执行一次 SQL 就多一个空行。
    event.preventDefault()
    event.stopPropagation()
    options.onSubmit()
  })
  return {
    value: () => editor.getValue(),
    setValue: (text: string) => {
      if (editor.getValue() === text) return
      editor.setValue(text)
    },
    setReadOnly: (readOnly: boolean) => editor.updateOptions({ readOnly }),
    focus: () => editor.focus(),
    dispose: () => {
      subscription.dispose()
      editor.dispose()
    },
  }
}
