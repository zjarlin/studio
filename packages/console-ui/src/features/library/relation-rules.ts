import type { RelationCommand, RelationCommandRelationType } from '@generated/openapi/models'

export function applyRelationCode(relation: RelationCommand, relationCode: string): RelationCommand {
  if (!ownsJoinColumn(relation)) return { ...relation, relationCode }
  const previousColumn = suggestedJoinColumn(relation.relationCode)
  const nextColumn = suggestedJoinColumn(relationCode)
  const joinColumn = !relation.joinColumn || relation.joinColumn === previousColumn
    ? nextColumn || null
    : relation.joinColumn
  return { ...relation, relationCode, joinColumn }
}

export function applyRelationType(relation: RelationCommand, relationType: RelationCommandRelationType): RelationCommand {
  const next = { ...relation, relationType }
  if (relationType === 'MANY_TO_ONE') {
    return {
      ...next,
      joinColumn: next.joinColumn || suggestedJoinColumn(next.relationCode) || null,
      mappedBy: null,
      joinTable: null,
      joinTableJoinColumn: null,
      joinTableInverseColumn: null,
    }
  }
  if (relationType === 'ONE_TO_MANY') {
    return {
      ...next,
      joinColumn: null,
      dissociateAction: 'NONE',
      joinTable: null,
      joinTableJoinColumn: null,
      joinTableInverseColumn: null,
    }
  }
  if (relationType === 'ONE_TO_ONE') {
    return {
      ...next,
      joinTable: null,
      joinTableJoinColumn: null,
      joinTableInverseColumn: null,
    }
  }
  return {
    ...next,
    joinColumn: null,
    mappedBy: null,
    dissociateAction: 'NONE',
  }
}

export function ownsJoinColumn(relation: RelationCommand): boolean {
  return relation.relationType === 'MANY_TO_ONE' || (relation.relationType === 'ONE_TO_ONE' && Boolean(relation.joinColumn))
}

function suggestedJoinColumn(relationCode: string): string {
  const base = toSnakeCase(relationCode.replace(/List$/, ''))
  return base ? `${base}_id` : ''
}

function toSnakeCase(value: string): string {
  return value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[\s.-]+/g, '_')
    .replace(/_+/g, '_')
    .toLowerCase()
}
