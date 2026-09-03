import type { DtoCommand, DtoCommandKind, DtoFieldCommand } from '@generated/openapi/models'
import { DtoCommandKind as DtoKinds, DtoCommandSelectionMode as SelectionModes, DtoFieldCommandNullability as NullabilityModes } from '@generated/openapi/models'

import { apiSchemaForKind } from './api-schema'

export function applyDtoKind(draft: DtoCommand, kind: DtoCommandKind): DtoCommand {
  const structure = kind === DtoKinds.STRUCTURE
  const projection = !structure && Boolean(draft.sourceModelCode)
  return {
    ...draft,
    kind,
    sourceModelCode: structure ? null : draft.sourceModelCode,
    selectionMode: SelectionModes.EXPLICIT,
    excludedPaths: structure ? [] : draft.excludedPaths,
    fields: (draft.fields ?? []).map((field) => ({
      ...field,
      schema: structure || projection ? undefined : field.schema ?? apiSchemaForKind('string'),
      kotlinType: structure ? field.kotlinType ?? kotlinStringType() : undefined,
      validations: structure ? [] : field.validations,
      nullability: field.nullability === NullabilityModes.INHERIT && !projection
        ? NullabilityModes.NON_NULL
        : field.nullability,
    })),
  }
}

export function applyDtoSourceModel(draft: DtoCommand, sourceModelCode: string): DtoCommand {
  if (draft.kind === DtoKinds.STRUCTURE) return draft
  return {
    ...draft,
    sourceModelCode: sourceModelCode || null,
    selectionMode: SelectionModes.EXPLICIT,
    excludedPaths: [],
    fields: [],
  }
}

export function createDtoField(index: number, kind: DtoCommandKind, independent: boolean): DtoFieldCommand {
  const structure = kind === DtoKinds.STRUCTURE
  return {
    name: `field${index + 1}`,
    sourcePath: `field${index + 1}`,
    description: '',
    nullability: independent ? NullabilityModes.NON_NULL : NullabilityModes.INHERIT,
    ...(structure ? { kotlinType: kotlinStringType() } : independent ? { schema: apiSchemaForKind('string') } : {}),
    validations: [],
    annotations: [],
  }
}

function kotlinStringType() {
  return { qualifiedName: 'kotlin.String', arguments: [], nullable: false }
}
