import { describe, expect, it } from 'vitest'

import { displayTextSnapshotCommand } from './display-text'

describe('displayTextSnapshotCommand', () => {
  it('keeps the server revision and limits the agent to table translation', () => {
    const command = displayTextSnapshotCommand({
      tableId: 'metadata.display-text:workspace',
      revision: 'revision-1',
      targetColumnKey: 'value',
      rowIdentityKey: 'targetKey',
      context: { metadataScope: 'workspace' },
      operations: ['translate'],
      columns: [],
      rows: [],
      selection: { rowKeys: [], filteredRowCount: 0 },
    })

    expect(command.scene).toBe('agent.workspace.display-text')
    expect(command.state.operation).toMatchObject({ type: 'translate', targetLanguage: '中文' })
    expect(command.state.table.revision).toBe('revision-1')
  })
})
