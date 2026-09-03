import type { DtoCommand, DtoCommandKind, DtoFieldCommand } from '@generated/openapi/models'
import { DtoCommandKind as DtoKinds, DtoCommandSelectionMode as SelectionModes, DtoFieldCommandNullability as NullabilityModes } from '@generated/openapi/models'

import { apiSchemaForKind } from './api-schema'

export function normalizeDtoCommand(draft: DtoCommand): DtoCommand {
  return draft.kind === DtoKinds.VIEW ? { ...draft, kind: DtoKinds.OUTPUT } : draft
}

export function applyDtoClassName(draft: DtoCommand, className: string): DtoCommand {
  const suffix = dtoClassSuffix(draft.kind)
  const previousCode = dtoCodeForClassName(draft.className, suffix)
  return {
    ...draft,
    className,
    dtoCode: !draft.dtoCode || draft.dtoCode === previousCode
      ? dtoCodeForClassName(className, suffix)
      : draft.dtoCode,
  }
}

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

function dtoClassSuffix(kind: DtoCommandKind): string {
  if (kind === DtoKinds.OUTPUT) return 'Output'
  if (kind === DtoKinds.VIEW) return 'View'
  if (kind === DtoKinds.INPUT) return 'Input'
  return ''
}

function dtoCodeForClassName(className: string, suffix: string): string {
  const normalized = className.trim()
  const baseName = suffix && normalized.endsWith(suffix)
    ? normalized.slice(0, -suffix.length)
    : normalized
  return baseName ? `${baseName.charAt(0).toLowerCase()}${baseName.slice(1)}` : ''
}
