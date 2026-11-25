// Monaco 只在打开模板编辑器时动态加载：主包不背编辑器与语言服务的体积。
import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker'
import CssWorker from 'monaco-editor/language/css/css.worker?worker'
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker?worker'

// HTML 中的内联脚本也会请求 JS 诊断，必须交给 TypeScript worker。
;(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    if (label === 'html') return new HtmlWorker()
    // 多文件源码包会编辑独立 CSS；颜色与诊断请求不能交给通用编辑 worker。
    if (['css', 'scss', 'less'].includes(label)) return new CssWorker()
    if (label === 'javascript' || label === 'typescript') return new TypeScriptWorker()
    return new EditorWorker()
  }
}

export { monaco }
