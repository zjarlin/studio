import { useId } from 'react'
import type { LsiDtoDefaultValue, LsiDtoDefaultValueKind } from '@generated/openapi/models'
import { LsiDtoDefaultValueKind as DefaultValueKinds } from '@generated/openapi/models'

import { SelectField } from '@/components/composed/select-field/select-field'
import { Field, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

const KIND_LABELS: Record<LsiDtoDefaultValueKind, string> = {
  NULL: 'null',
  DECLARED: '已声明（源码生成不支持）',
  BOOLEAN: '布尔值',
  INTEGER: '整数',
  STRING: '字符串',
  ENUM: '枚举项',
  EMPTY_INSTANCE: '空实例',
  EMPTY_LIST: '空列表',
  EMPTY_MAP: '空映射',
  EMPTY_SET: '空集合',
}

const SUPPORTED_KINDS = Object.values(DefaultValueKinds).filter((kind) => kind !== DefaultValueKinds.DECLARED)

export function DefaultValueEditor({ disabled, onChange, value }: Readonly<{
  disabled: boolean
  onChange: (value: LsiDtoDefaultValue) => void
  value: LsiDtoDefaultValue
}>) {
  const inputId = useId()
  const kind = value?.kind ?? ''
  const options = [
    { value: '', label: '无默认值' },
    ...(kind === DefaultValueKinds.DECLARED ? [{ value: DefaultValueKinds.DECLARED, label: KIND_LABELS.DECLARED }] : []),
    ...SUPPORTED_KINDS.map((supportedKind) => ({ value: supportedKind, label: KIND_LABELS[supportedKind] })),
  ]

  return <FieldGroup className="default-value-editor">
    <Field data-disabled={disabled}>
      <FieldLabel>默认值</FieldLabel>
      <SelectField ariaLabel="DTO 字段默认值类型" disabled={disabled} onChange={(next) => onChange(next ? createDefaultValue(next as LsiDtoDefaultValueKind) : null)} options={options} value={kind} />
    </Field>
    {value && defaultValueNeedsInput(value.kind) ? <Field data-disabled={disabled}>
      <FieldLabel htmlFor={inputId}>默认值内容</FieldLabel>
      {value.kind === DefaultValueKinds.BOOLEAN
        ? <SelectField ariaLabel="DTO 字段默认值内容" disabled={disabled} onChange={(next) => onChange({ ...value, value: next })} options={[{ value: 'false', label: 'false' }, { value: 'true', label: 'true' }]} value={value.value ?? 'false'} />
        : <Input aria-label="DTO 字段默认值内容" disabled={disabled} id={inputId} onChange={(event) => onChange({ ...value, value: event.target.value })} step={value.kind === DefaultValueKinds.INTEGER ? 1 : undefined} type={value.kind === DefaultValueKinds.INTEGER ? 'number' : 'text'} value={value.value ?? ''} />}
    </Field> : null}
  </FieldGroup>
}

function createDefaultValue(kind: LsiDtoDefaultValueKind): NonNullable<LsiDtoDefaultValue> {
  if (kind === DefaultValueKinds.BOOLEAN) return { kind, value: 'false' }
  if (kind === DefaultValueKinds.INTEGER) return { kind, value: '0' }
  if (kind === DefaultValueKinds.STRING || kind === DefaultValueKinds.ENUM) return { kind, value: '' }
  return { kind, value: null }
}

function defaultValueNeedsInput(kind: LsiDtoDefaultValueKind): boolean {
  return kind === DefaultValueKinds.BOOLEAN
    || kind === DefaultValueKinds.INTEGER
    || kind === DefaultValueKinds.STRING
    || kind === DefaultValueKinds.ENUM
}
