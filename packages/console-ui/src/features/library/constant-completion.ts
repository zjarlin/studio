import type { ConstantCommand, ConstantItemCommand, LibraryFeatureView } from '@generated/openapi/models'

import type {
  StructuredOutputInput,
  StructuredOutputResult,
} from '@/components/composed/structured-output-action/commands'

type Feature = NonNullable<LibraryFeatureView>

export function constantCompletionInput(
  feature: Feature,
  group: ConstantCommand,
  constant: ConstantItemCommand,
): StructuredOutputInput {
  return {
    feature: { code: feature.featureCode, name: feature.name },
    group: {
      code: group.groupCode,
      objectName: group.objectName,
      description: group.description,
    },
    constant: {
      name: constant.name,
      type: constant.type,
      value: constant.value,
      description: constant.description,
    },
  }
}

export function canCompleteConstant(constant: ConstantItemCommand): boolean {
  return [constant.name, constant.value, constant.description].some((value) => value.trim().length > 0)
}

export function applyConstantCompletion(
  current: ConstantItemCommand,
  output: StructuredOutputResult,
): ConstantItemCommand {
  const generatedType = text(output.type)
  return {
    ...current,
    name: text(output.name) || current.name,
    type: CONSTANT_TYPES.has(generatedType) ? generatedType : current.type,
    value: current.value || text(output.value),
    description: text(output.description) || current.description,
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

const CONSTANT_TYPES = new Set(['BOOLEAN', 'INT', 'LONG', 'STRING'])
