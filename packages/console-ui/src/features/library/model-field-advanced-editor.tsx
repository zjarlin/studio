import type { FieldCommand, FieldCommandEnumStorage } from '@generated/openapi/models'
import { FieldCommandEnumStorage as EnumStorages } from '@generated/openapi/models'

import { CheckboxField } from '@/components/composed/checkbox-field/checkbox-field'
import { Disclosure } from '@/components/composed/disclosure/disclosure'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Field, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

export function ModelFieldAdvancedEditor({ editable, field, fields, onChange }: Readonly<{
  editable: boolean
  field: FieldCommand
  fields: readonly FieldCommand[]
  onChange: (patch: Partial<FieldCommand>) => void
}>) {
  const formControls = formControlsFor(field, fields)
  const formControlOptions = field.formControl && !formControls.includes(field.formControl)
    ? [{ value: field.formControl, label: `${field.formControl}（历史值）` }]
    : []
  return <Disclosure defaultOpen label="字段高级设置">
    <FieldGroup className="field-advanced-grid">
      <Field data-disabled={!editable}><FieldLabel>字典编码</FieldLabel><Input aria-label="字段字典编码" disabled={!editable} onChange={(event) => onChange({ dictCode: event.target.value || null })} value={field.dictCode ?? ''} /></Field>
      <Field data-disabled={!editable}><FieldLabel>默认值</FieldLabel><Input aria-label="字段默认值" disabled={!editable} onChange={(event) => onChange({ defaultValue: event.target.value || null })} value={field.defaultValue ?? ''} /></Field>
      <Field data-disabled={!editable}><FieldLabel>最大长度</FieldLabel><Input aria-label="字段最大长度" disabled={!editable} onChange={(event) => onChange({ maxLength: event.target.value ? Number(event.target.value) : null })} type="number" value={field.maxLength ?? ''} /></Field>
      <Field data-disabled={!editable}><FieldLabel>表单控件</FieldLabel><SelectField ariaLabel="字段表单控件" disabled={!editable} onChange={(value) => onChange({ formControl: value || undefined })} options={[{ value: '', label: '默认' }, ...formControls.map((control) => ({ value: control, label: control })), ...formControlOptions]} value={field.formControl ?? ''} /></Field>
      <Field data-disabled={!editable}><FieldLabel>枚举存储</FieldLabel><SelectField ariaLabel="字段枚举存储" disabled={!editable} onChange={(value) => onChange({ enumStorage: value ? value as FieldCommandEnumStorage : undefined })} options={[{ value: '', label: '默认' }, ...Object.values(EnumStorages).map((storage) => ({ value: storage, label: storage }))]} value={field.enumStorage ?? ''} /></Field>
      <CheckboxField checked={field.createWritable ?? false} disabled={!editable} label="新增可写" onChange={(createWritable) => onChange({ createWritable })} />
      <CheckboxField checked={field.updateWritable ?? false} disabled={!editable} label="修改可写" onChange={(updateWritable) => onChange({ updateWritable })} />
      <CheckboxField checked={field.listVisible ?? false} disabled={!editable} label="列表显示" onChange={(listVisible) => onChange({ listVisible })} />
      <CheckboxField checked={field.formVisible ?? false} disabled={!editable} label="表单显示" onChange={(formVisible) => onChange({ formVisible })} />
      <CheckboxField checked={field.key ?? false} disabled={!editable} label="自然键" onChange={(key) => onChange({ key })} />
      <CheckboxField checked={field.serialized ?? false} disabled={!editable} label="JSON 序列化" onChange={(serialized) => onChange({ serialized })} />
      <Field className="field-advanced-wide" data-disabled={!editable}><FieldLabel>备注</FieldLabel><Input aria-label="字段备注" disabled={!editable} onChange={(event) => onChange({ remark: event.target.value || null })} value={field.remark ?? ''} /></Field>
    </FieldGroup>
  </Disclosure>
}

const STANDARD_FORM_CONTROLS = [
  'input',
  'textarea',
  'select',
  'radio',
  'checkbox',
  'switch',
  'date',
  'datetime',
  'number',
]

function formControlsFor(field: FieldCommand, fields: readonly FieldCommand[]) {
  const controls = [...STANDARD_FORM_CONTROLS]
  if (field.serialized === true) {
    controls.push('json-editor')
  }
  if (field.kotlinType.replace('kotlin.', '').replace(/\?$/, '') === 'String') {
    controls.push('image-upload', 'file-upload')
  }
  const mapFields = new Set(fields.filter(isGeneratedFormField).map((candidate) => candidate.fieldCode))
  if (field.fieldCode === 'address' && mapFields.has('longitude') && mapFields.has('latitude')) {
    controls.push('map')
  }
  return controls
}

function isGeneratedFormField(field: FieldCommand) {
  return field.formVisible !== false && (field.createWritable !== false || field.updateWritable !== false)
}
