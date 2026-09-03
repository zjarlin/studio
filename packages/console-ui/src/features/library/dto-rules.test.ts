import { describe, expect, it } from 'vitest'
import type { DtoCommand } from '@generated/openapi/models'

import { applyDtoClassName, applyDtoKind, applyDtoSourceModel, createDtoField, normalizeDtoCommand } from './dto-rules'

describe('DTO rules', () => {
  it('derives hidden conventional codes from Kotlin class names', () => {
    expect(applyDtoClassName({ ...dto(), dtoCode: '', className: '' }, 'MaintenanceStatisticsOutput').dtoCode)
      .toBe('maintenanceStatistics')
    expect(applyDtoClassName({ ...dto(), dtoCode: 'legacy_statistics', className: 'LegacyStatisticsOutput' }, 'StatisticsOutput').dtoCode)
      .toBe('legacy_statistics')
    expect(normalizeDtoCommand({ ...dto(), kind: 'VIEW' }).kind).toBe('OUTPUT')
  })

  it('converts fields between independent and structure contracts', () => {
    const structure = applyDtoKind(dto(), 'STRUCTURE')
    expect(structure).toMatchObject({ sourceModelCode: null, selectionMode: 'EXPLICIT', excludedPaths: [] })
    expect(structure.fields).toMatchObject([{ schema: undefined, kotlinType: { qualifiedName: 'kotlin.String' }, validations: [], nullability: 'NON_NULL' }])

    const output = applyDtoKind(structure, 'OUTPUT')
    expect(output.fields).toMatchObject([{ schema: { type: 'string' }, kotlinType: undefined }])
  })

  it('keeps projection fields bound to source paths when changing kind', () => {
    const input = applyDtoKind(dto(), 'INPUT')

    expect(input.fields).toMatchObject([{ schema: undefined, kotlinType: undefined, nullability: 'INHERIT' }])
  })

  it('clears source-specific metadata when changing source models', () => {
    expect(applyDtoSourceModel(dto(), 'account')).toMatchObject({
      sourceModelCode: 'account',
      selectionMode: 'EXPLICIT',
      excludedPaths: [],
      fields: [],
    })
  })

  it('creates mode-specific field types', () => {
    expect(createDtoField(0, 'OUTPUT', true)).toHaveProperty('schema.type', 'string')
    expect(createDtoField(0, 'OUTPUT', false)).not.toHaveProperty('schema')
    expect(createDtoField(0, 'STRUCTURE', true)).toHaveProperty('kotlinType.qualifiedName', 'kotlin.String')
  })
})

function dto(): DtoCommand {
  return {
    featureId: 1,
    dtoCode: 'orderOutput',
    name: '订单输出',
    className: 'OrderOutput',
    kind: 'OUTPUT',
    sourceModelCode: 'order',
    selectionMode: 'ALL_TABLE_FIELDS',
    excludedPaths: ['secret'],
    fields: [{ name: 'id', sourcePath: 'id', nullability: 'INHERIT', schema: { type: 'string' }, validations: [{ code: 'NotBlank', parameters: {} }] }],
  }
}
