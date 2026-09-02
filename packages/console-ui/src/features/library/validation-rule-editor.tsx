import type {
  ApiSchema,
  DtoCommand,
  DtoFieldCommand,
  LsiDtoType,
  LsiValidationRule,
  LsiValidationRuleMetadata,
  ModelCommand,
} from '@generated/openapi/models'

import { CheckboxField } from '@/components/composed/checkbox-field/checkbox-field'
import { DataTable } from '@/components/composed/data-table/data-table'
import { Field, FieldDescription, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

type ValueKind = LsiValidationRuleMetadata['supportedValueKinds'][number]

export function ValidationRuleEditor({ disabled, dto, field, models, onChange, rules }: Readonly<{
  disabled: boolean
  dto: DtoCommand
  field: DtoFieldCommand
  models: ModelCommand[]
  onChange: (validations: LsiValidationRule[]) => void
  rules: LsiValidationRuleMetadata[]
}>) {
  const valueKind = validationValueKind(dto, field, models)
  const available = rules.filter((rule) => valueKind && rule.supportedValueKinds.includes(valueKind))
  const validations = field.validations ?? []
  const configured = new Map(validations.map((rule) => [rule.code, rule]))
  const updateRule = (code: string, patch: Partial<LsiValidationRule>) => {
    onChange(validations.map((rule) => rule.code === code ? { ...rule, ...patch } : rule))
  }

  return (
    <div className="validation-rule-table"><DataTable
      ariaLabel="DTO 字段校验规则"
      columns={[
        { key: 'enabled', header: '启用', width: '60px', cell: (_, row) => <CheckboxField ariaLabel={`${row.metadata.name} 启用`} checked={row.enabled} disabled={disabled} label="" onChange={(enabled) => onChange(enabled
          ? [...validations.filter((rule) => rule.code !== row.metadata.code), createValidation(row.metadata)]
          : validations.filter((rule) => rule.code !== row.metadata.code))} /> },
        { key: 'name', header: '规则', width: '150px', cell: (_, row) => <div className="validation-rule-name"><strong>{row.metadata.name}</strong><small>{row.metadata.description}</small></div> },
        { key: 'message', header: '消息', cell: (_, row) => <Input aria-label={`${row.metadata.name} 校验消息`} disabled={disabled || !row.enabled} onChange={(event) => updateRule(row.metadata.code, { message: event.target.value || null })} placeholder={row.metadata.defaultMessage} value={row.rule?.message ?? ''} /> },
        { key: 'parameters', header: '参数', cell: (_, row) => <div className="validation-rule-parameters">{row.metadata.parameters?.map((parameter) => <Field data-disabled={disabled || !row.enabled} key={parameter.code}>
          <FieldLabel>{parameter.name}</FieldLabel>
          <Input
            aria-label={`${row.metadata.name} ${parameter.name}`}
            disabled={disabled || !row.enabled}
            max={parameter.maximum ?? undefined}
            min={parameter.minimum ?? undefined}
            onChange={(event) => updateRule(row.metadata.code, { parameters: { ...(row.rule?.parameters ?? {}), [parameter.code]: event.target.value } })}
            required={parameter.required}
            type={parameter.kind === 'INTEGER' ? 'number' : 'text'}
            value={row.rule?.parameters?.[parameter.code] ?? ''}
          />
          <FieldDescription>{parameter.description}</FieldDescription>
        </Field>)}</div> },
      ]}
      data={available.map((metadata) => ({
        enabled: configured.has(metadata.code),
        metadata,
        name: metadata.name,
        message: configured.get(metadata.code)?.message ?? '',
        parameters: configured.get(metadata.code)?.parameters ?? {},
        rule: configured.get(metadata.code),
      }))}
      emptyText={valueKind ? '当前字段没有可用规则' : '当前字段类型不支持值校验'}
      getRowId={(row) => row.metadata.code}
    /></div>
  )
}

function createValidation(metadata: LsiValidationRuleMetadata): LsiValidationRule {
  return {
    code: metadata.code,
    message: null,
    parameters: Object.fromEntries((metadata.parameters ?? []).map((parameter) => [parameter.code, ''])),
  }
}

export function validationValueKind(dto: DtoCommand, field: DtoFieldCommand, models: ModelCommand[]): ValueKind | undefined {
  if (field.schema) return schemaValueKind(field.schema)
  if (field.kotlinType) return kotlinValueKind(field.kotlinType)
  const sourceField = models
    .find((model) => model.modelCode === dto.sourceModelCode)
    ?.fields?.find((candidate) => candidate.fieldCode === field.sourcePath)
  return sourceField ? kotlinNameValueKind(sourceField.kotlinType) : undefined
}

function schemaValueKind(schema: ApiSchema): ValueKind | undefined {
  if (schema.type === 'string') return 'TEXT'
  if (schema.type === 'array' && schema.items?.type === 'string') return 'TEXT_COLLECTION'
  if (schema.type === 'array' || schema.type === 'object') return 'COLLECTION'
  return undefined
}

function kotlinValueKind(type: LsiDtoType): ValueKind | undefined {
  const qualifiedName = type.qualifiedName
  if (qualifiedName === 'String' || qualifiedName === 'kotlin.String') return 'TEXT'
  const collection = /^(?:kotlin\.collections\.)?(?:List|Set)$/.test(qualifiedName)
  if (collection && type.arguments?.[0] && kotlinValueKind(type.arguments[0]) === 'TEXT') return 'TEXT_COLLECTION'
  if (collection || /^(?:kotlin\.collections\.)?Map$/.test(qualifiedName)) return 'COLLECTION'
  return kotlinNameValueKind(qualifiedName)
}

function kotlinNameValueKind(qualifiedName: string): ValueKind | undefined {
  if (qualifiedName === 'String' || qualifiedName === 'kotlin.String') return 'TEXT'
  if (/^(?:kotlin\.collections\.)?(?:List|Set)<(?:kotlin\.)?String>$/.test(qualifiedName)) return 'TEXT_COLLECTION'
  if (/^(?:kotlin\.collections\.)?(?:List|Set|Map)</.test(qualifiedName)) return 'COLLECTION'
  return undefined
}
