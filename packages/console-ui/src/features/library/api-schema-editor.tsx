import type { ApiSchema } from '@generated/openapi/models'

import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { CheckboxField } from '@/components/composed/checkbox-field/checkbox-field'
import { DataTable } from '@/components/composed/data-table/data-table'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Field, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

import {
  apiSchemaForKind,
  apiSchemaKind,
  apiSchemaReferenceValue,
  nextApiSchemaPropertyName,
  normalizeApiSchema,
  type ApiSchemaKind,
  type ApiSchemaTypeOption,
} from './api-schema'

const KIND_OPTIONS: Array<{ value: ApiSchemaKind; label: string }> = [
  { value: 'string', label: 'String' },
  { value: 'long', label: 'Long' },
  { value: 'int', label: 'Int' },
  { value: 'double', label: 'Double' },
  { value: 'decimal', label: 'BigDecimal' },
  { value: 'boolean', label: 'Boolean' },
  { value: 'date', label: 'LocalDate' },
  { value: 'date-time', label: 'LocalDateTime' },
  { value: 'object', label: '对象' },
  { value: 'array', label: '列表' },
  { value: 'reference', label: '实体 / DTO 引用' },
  { value: 'oneOf', label: '联合类型' },
]

export function ApiSchemaEditor({ depth = 0, disabled, onChange, typeOptions = [], value }: Readonly<{
  depth?: number
  disabled: boolean
  onChange: (schema: ApiSchema) => void
  typeOptions?: ApiSchemaTypeOption[]
  value: ApiSchema
}>) {
  const kind = apiSchemaKind(value)
  const properties = Object.entries(value.properties ?? {})
  const update = (patch: Partial<ApiSchema>) => onChange(normalizeApiSchema({ ...value, ...patch }))
  const updateKind = (next: string) => {
    const description = value.description?.trim()
    onChange({ ...apiSchemaForKind(next as ApiSchemaKind, typeOptions[0]), ...(description ? { description } : {}) })
  }
  const updateReference = (reference: string) => {
    const selected = typeOptions.find((option) => option.value === reference)
    update({ typeRef: selected ? { modelCode: selected.modelCode, dtoCode: selected.dtoCode } : { modelCode: null, dtoCode: '' } })
  }
  const updateProperty = (index: number, schema: ApiSchema) => {
    update({ properties: Object.fromEntries(properties.map(([name, child], itemIndex) => [name, itemIndex === index ? schema : child])) })
  }
  const renameProperty = (index: number, name: string) => {
    const nextName = name.trim()
    const previousName = properties[index]?.[0]
    if (!nextName || !previousName || properties.some(([candidate], itemIndex) => candidate === nextName && itemIndex !== index)) return
    update({
      properties: Object.fromEntries(properties.map(([key, schema], itemIndex) => [itemIndex === index ? nextName : key, schema])),
      required: (value.required ?? []).map((required) => required === previousName ? nextName : required),
    })
  }
  const setPropertyRequired = (name: string, required: boolean) => {
    const names = new Set(value.required ?? [])
    if (required) names.add(name)
    else names.delete(name)
    update({ required: [...names] })
  }

  return (
    <section className="api-schema-editor" data-depth={depth}>
      <div className="api-schema-toolbar">
        <Field data-disabled={disabled}>
          <FieldLabel>类型</FieldLabel>
          <SelectField ariaLabel="API Schema 类型" disabled={disabled} onChange={updateKind} options={KIND_OPTIONS} value={kind} />
        </Field>
        {kind === 'reference' && <Field data-disabled={disabled}>
          <FieldLabel>引用类型</FieldLabel>
          <SelectField ariaLabel="API Schema 引用类型" disabled={disabled} onChange={updateReference} options={[{ value: '', label: '选择引用类型' }, ...typeOptions]} value={apiSchemaReferenceValue(value)} />
        </Field>}
        <Field data-disabled={disabled}>
          <FieldLabel>类型说明</FieldLabel>
          <Input aria-label="API Schema 类型说明" disabled={disabled} onChange={(event) => update({ description: event.target.value || null })} value={value.description ?? ''} />
        </Field>
      </div>
      {kind === 'array' && <div className="api-schema-nested-block">
        <strong>元素类型</strong>
        <ApiSchemaEditor depth={depth + 1} disabled={disabled} onChange={(items) => update({ items })} typeOptions={typeOptions} value={value.items ?? apiSchemaForKind('string')} />
      </div>}
      {kind === 'object' && <div className="api-schema-nested-block">
        <header className="resource-section-heading">
          <strong>对象属性</strong>
          {!disabled && <CatalogIconAction elementKey="studio.library.schema.property.create" onClick={() => {
            const name = nextApiSchemaPropertyName(value.properties ?? {})
            update({ properties: { ...(value.properties ?? {}), [name]: apiSchemaForKind('string') } })
          }} />}
        </header>
        <DataTable
          ariaLabel="API Schema 对象属性"
          columns={[
            { key: 'name', header: '属性名', width: '150px', cell: (_, row) => <Input aria-label="Schema 属性名" disabled={disabled} onBlur={(event) => renameProperty(row.index, event.target.value)} defaultValue={row.name} /> },
            { key: 'required', header: '必填', width: '64px', cell: (_, row) => <CheckboxField ariaLabel={`${row.name} 必填`} checked={row.required} disabled={disabled} label="" onChange={(required) => setPropertyRequired(row.name, required)} /> },
            { key: 'schema', header: '类型', cell: (_, row) => <ApiSchemaEditor depth={depth + 1} disabled={disabled} onChange={(schema) => updateProperty(row.index, schema)} typeOptions={typeOptions} value={row.schema} /> },
            { key: 'index', header: '操作', width: '48px', cell: (_, row) => disabled ? null : <CatalogIconAction elementKey="studio.library.schema.property.delete" onClick={() => update({ properties: Object.fromEntries(properties.filter((_, index) => index !== row.index)), required: (value.required ?? []).filter((name) => name !== row.name) })} variant="destructive" /> },
          ]}
          data={properties.map(([name, schema], index) => ({ name, schema, index, required: (value.required ?? []).includes(name) }))}
          emptyText="尚未配置对象属性"
          getRowId={(row) => String(row.index)}
        />
      </div>}
      {kind === 'oneOf' && <div className="api-schema-nested-block">
        <header className="resource-section-heading">
          <strong>候选类型</strong>
          {!disabled && <CatalogIconAction elementKey="studio.library.schema.variant.create" onClick={() => update({ oneOf: [...(value.oneOf ?? []), apiSchemaForKind('string')] })} />}
        </header>
        <DataTable
          ariaLabel="API Schema 联合类型"
          columns={[
            { key: 'position', header: '#', width: '44px' },
            { key: 'schema', header: '类型', cell: (_, row) => <ApiSchemaEditor depth={depth + 1} disabled={disabled} onChange={(schema) => update({ oneOf: (value.oneOf ?? []).map((child, index) => index === row.index ? schema : child) })} typeOptions={typeOptions} value={row.schema} /> },
            { key: 'index', header: '操作', width: '48px', cell: (_, row) => disabled ? null : <CatalogIconAction elementKey="studio.library.schema.variant.delete" onClick={() => update({ oneOf: (value.oneOf ?? []).filter((_, index) => index !== row.index) })} variant="destructive" /> },
          ]}
          data={(value.oneOf ?? []).map((schema, index) => ({ position: index + 1, schema, index }))}
          emptyText="尚未配置候选类型"
          getRowId={(row) => String(row.index)}
        />
      </div>}
    </section>
  )
}
