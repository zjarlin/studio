import { describe, expect, it } from 'vitest'

import { applyMetadataDisplayTextPatches, createMetadataDisplayTextContext } from './metadata-display-text'

describe('metadata display text assistant context', () => {
  it('exposes only translatable model values and applies a matching patch', () => {
    const draft = {
      modelCode: 'device',
      name: 'Device',
      remark: '设备',
      fields: [{ fieldCode: 'projectId', label: 'Project', remark: '' }],
      queries: [],
      relations: [],
    }
    const context = createMetadataDisplayTextContext('model', draft)
    expect(context.rows.map((row) => row.values.targetKey)).toEqual(['model/name', 'field/projectId/label', 'field/projectId/remark'])
    expect(context.columns.filter((column) => column.agentEditable).map((column) => column.key)).toEqual(['value'])

    const result = applyMetadataDisplayTextPatches('model', draft, {
      tableId: context.tableId,
      revision: context.revision,
      patches: [{ rowKey: 'model/name', columnKey: 'value', expectedValue: 'Device', edits: [{ path: null, match: 'Device', replacement: '设备' }] }],
    })
    expect(result.conflicts).toEqual([])
    expect(result.applied).toBe(1)
    expect(result.draft).toMatchObject({ name: '设备', fields: [{ label: 'Project' }] })
  })

  it('rejects stale revisions before mutating the draft', () => {
    const draft = { dtoCode: 'user', name: 'User', fields: [] }
    const result = applyMetadataDisplayTextPatches('dto', draft, { tableId: 'metadata.display-text:dto:user', revision: 'stale', patches: [] })
    expect(result.applied).toBe(0)
    expect(result.conflicts).toEqual(['表格版本已变化'])
    expect(result.draft).toMatchObject(draft)
  })
})
