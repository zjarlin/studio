import type {
  FieldCommand,
  InheritanceRootCommand,
  InheritanceSubtypeCommand,
  ModelCommand,
} from '@generated/openapi/models'

import { SelectField } from '@/components/composed/select-field/select-field'
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

type InheritanceRoot = NonNullable<InheritanceRootCommand>
type InheritanceSubtype = NonNullable<InheritanceSubtypeCommand>

export function EntityInheritanceFields({ editable, fields, models, root, subtype, onRootChange, onSubtypeChange }: Readonly<{
  editable: boolean
  fields: FieldCommand[]
  models: ModelCommand[]
  onRootChange: (value: InheritanceRoot) => void
  onSubtypeChange: (value: InheritanceSubtype) => void
  root?: InheritanceRoot | null
  subtype?: InheritanceSubtype | null
}>) {
  if (root) {
    return <InheritanceRootFields editable={editable} fields={fields} onChange={onRootChange} value={root} />
  }
  if (subtype) {
    return <InheritanceSubtypeFields editable={editable} models={models} onChange={onSubtypeChange} value={subtype} />
  }
  return null
}

function InheritanceRootFields({ editable, fields, onChange, value }: Readonly<{
  editable: boolean
  fields: FieldCommand[]
  onChange: (value: InheritanceRoot) => void
  value: InheritanceRoot
}>) {
  return (
    <FieldSet>
      <FieldLegend variant="label">继承根模型</FieldLegend>
      <FieldGroup className="metadata-form-grid">
        <Field data-disabled={!editable}>
          <FieldLabel>存储策略</FieldLabel>
          <SelectField
            ariaLabel="继承根策略"
            disabled={!editable}
            onChange={(strategy) => onChange({ ...value, strategy: strategy as InheritanceRoot['strategy'] })}
            options={[
              { value: 'JOINED', label: 'JOINED' },
              { value: 'SINGLE_TABLE', label: 'SINGLE_TABLE' },
            ]}
            value={value.strategy}
          />
        </Field>
        <Field data-disabled={!editable}>
          <FieldLabel>判别字段</FieldLabel>
          <SelectField
            ariaLabel="继承判别字段"
            disabled={!editable}
            onChange={(discriminatorField) => onChange({ ...value, discriminatorField })}
            options={[
              { value: '', label: '选择非空标量字段' },
              ...fields
                .filter((field) => field.required && !field.serialized)
                .map((field) => ({ value: field.fieldCode, label: field.label })),
            ]}
            value={value.discriminatorField}
          />
        </Field>
        <Field data-disabled={!editable}>
          <FieldLabel>根类型实例化</FieldLabel>
          <SelectField
            ariaLabel="根类型实例化"
            disabled={!editable}
            onChange={(instantiability) => onChange({
              ...value,
              instantiability: instantiability as InheritanceRoot['instantiability'],
            })}
            options={[
              { value: 'AUTO', label: '自动' },
              { value: 'ABSTRACT', label: '抽象' },
              { value: 'INSTANTIABLE', label: '可实例化' },
            ]}
            value={value.instantiability}
          />
        </Field>
        {value.instantiability === 'INSTANTIABLE' ? (
          <Field data-disabled={!editable}>
            <FieldLabel htmlFor="entity-root-discriminator-value">根类型判别值</FieldLabel>
            <Input
              disabled={!editable}
              id="entity-root-discriminator-value"
              onChange={(event) => onChange({ ...value, discriminatorValue: event.target.value || null })}
              value={value.discriminatorValue ?? ''}
            />
          </Field>
        ) : null}
        {value.strategy === 'JOINED' ? (
          <Field data-disabled={!editable}>
            <FieldLabel>JOINED 删除策略</FieldLabel>
            <SelectField
              ariaLabel="JOINED 删除策略"
              disabled={!editable}
              onChange={(joinedTableDissociateAction) => onChange({
                ...value,
                joinedTableDissociateAction: joinedTableDissociateAction as InheritanceRoot['joinedTableDissociateAction'],
              })}
              options={[
                { value: 'DELETE', label: '删除分支行' },
                { value: 'LAX', label: '数据库级联' },
              ]}
              value={value.joinedTableDissociateAction ?? 'DELETE'}
            />
          </Field>
        ) : null}
      </FieldGroup>
    </FieldSet>
  )
}

function InheritanceSubtypeFields({ editable, models, onChange, value }: Readonly<{
  editable: boolean
  models: ModelCommand[]
  onChange: (value: InheritanceSubtype) => void
  value: InheritanceSubtype
}>) {
  const parentOptions = models
    .filter((model) => model.modelType === 'ENTITY' && model.modelCode)
    .map((model) => ({ value: model.modelCode, label: model.name }))

  return (
    <FieldSet>
      <FieldLegend variant="label">继承子类型</FieldLegend>
      <FieldGroup className="metadata-form-grid">
        <Field data-disabled={!editable}>
          <FieldLabel>父模型</FieldLabel>
          <SelectField
            ariaLabel="继承父模型"
            disabled={!editable}
            onChange={(parentModelCode) => onChange({ ...value, parentModelCode })}
            options={[{ value: '', label: '选择父模型' }, ...parentOptions]}
            value={value.parentModelCode}
          />
        </Field>
        <Field data-disabled={!editable}>
          <FieldLabel>子类型实例化</FieldLabel>
          <SelectField
            ariaLabel="子类型实例化"
            disabled={!editable}
            onChange={(instantiability) => onChange({
              ...value,
              instantiability: instantiability as InheritanceSubtype['instantiability'],
            })}
            options={[
              { value: 'AUTO', label: '自动' },
              { value: 'ABSTRACT', label: '抽象' },
              { value: 'INSTANTIABLE', label: '可实例化' },
            ]}
            value={value.instantiability ?? 'AUTO'}
          />
        </Field>
        {value.instantiability !== 'ABSTRACT' ? (
          <Field data-disabled={!editable}>
            <FieldLabel htmlFor="entity-subtype-discriminator-value">子类型判别值</FieldLabel>
            <Input
              disabled={!editable}
              id="entity-subtype-discriminator-value"
              onChange={(event) => onChange({ ...value, discriminatorValue: event.target.value || null })}
              value={value.discriminatorValue ?? ''}
            />
          </Field>
        ) : null}
      </FieldGroup>
    </FieldSet>
  )
}

export function createInheritanceRoot(fields: FieldCommand[]): InheritanceRoot {
  return {
    strategy: 'JOINED',
    discriminatorField: fields.find((field) => field.required && !field.serialized)?.fieldCode ?? '',
    instantiability: 'ABSTRACT',
    discriminatorValue: null,
    joinedTableDissociateAction: 'DELETE',
  }
}

export function createInheritanceSubtype(models: ModelCommand[]): InheritanceSubtype {
  return {
    parentModelCode: models.find((model) => model.modelType === 'ENTITY' && model.modelCode)?.modelCode ?? '',
    discriminatorValue: null,
    instantiability: 'AUTO',
  }
}
