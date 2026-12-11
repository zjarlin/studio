import Editor from './src/Editor.vue'
import type { IDomEditor } from '@wangeditor/editor'

export interface EditorExpose {
  getEditorRef: () => Promise<IDomEditor>
}

export type { EditorInsertFn } from './src/types'
export { Editor }
