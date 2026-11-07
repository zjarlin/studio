// Monaco 只在打开模板编辑器时动态加载：主包不背编辑器与语言服务的体积。
import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker'

// HTML 语言服务用于模板高亮与折叠；其余语言共用基础 worker。
;(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    return label === 'html' ? new HtmlWorker() : new EditorWorker()
  }
}

export { monaco }
