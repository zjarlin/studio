import type { MetadataTableContextView } from '@generated/openapi/models'

export type DisplayTextContext = NonNullable<MetadataTableContextView>

export const DISPLAY_TEXT_PROMPT = '检查并中文化全部未翻译的展示元数据。仅翻译候选表中的展示文本，并在语义明确时补全空说明；保留技术缩写，不得修改 ID、编码、字段、类型、路径、映射、顺序或结构。'

export function displayTextSnapshotCommand(context: DisplayTextContext) {
  return {
    scene: 'agent.workspace.display-text',
    state: {
      scope: 'table',
      operation: {
        type: 'translate',
        targetLanguage: '中文',
        instruction: '检查全部候选展示文本，翻译尚未中文化的项，并仅在语义明确时补全空说明；保留通用技术缩写和已有准确中文，无法可靠处理时写入 questions。',
      },
      table: context,
    },
  }
}
