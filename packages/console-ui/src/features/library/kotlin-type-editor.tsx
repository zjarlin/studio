import { useId } from 'react'
import type { LsiDtoType } from '@generated/openapi/models'

import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { CheckboxField } from '@/components/composed/checkbox-field/checkbox-field'
import { DataTable } from '@/components/composed/data-table/data-table'
import { Field, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

export function KotlinTypeEditor({ allowNullable = true, disabled, label = 'Kotlin 类型', onChange, value }: Readonly<{
  allowNullable?: boolean
  disabled: boolean
  label?: string
  onChange: (value: LsiDtoType) => void
  value: LsiDtoType
}>) {
  const inputId = useId()
  const argumentsList = value.arguments ?? []
  const updateArgument = (index: number, argument: LsiDtoType) => {
    onChange({ ...value, arguments: argumentsList.map((current, currentIndex) => currentIndex === index ? argument : current) })
  }

  return <FieldGroup className="kotlin-type-editor">
    <div className="kotlin-type-fields">
      <Field data-disabled={disabled}>
        <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
        <Input aria-label={label} disabled={disabled} id={inputId} onChange={(event) => onChange({ ...value, qualifiedName: event.target.value })} required value={value.qualifiedName} />
      </Field>
      {allowNullable ? <CheckboxField checked={value.nullable ?? false} disabled={disabled} label={`${label}可空`} onChange={(nullable) => onChange({ ...value, nullable })} /> : null}
    </div>
    <section className="kotlin-type-arguments">
      <header className="resource-section-heading">
        <div><strong>泛型参数</strong><span>{argumentsList.length} 项</span></div>
        {!disabled ? <CatalogIconAction elementKey="studio.library.dto.type.create" onClick={() => onChange({ ...value, arguments: [...argumentsList, createKotlinType()] })} /> : null}
      </header>
      {argumentsList.length ? <div className="kotlin-type-table"><DataTable
        ariaLabel={`${label}泛型参数`}
        columns={[
          { key: 'type', header: '类型', cell: (_, row) => <KotlinTypeEditor disabled={disabled} label={`类型参数 ${row.index + 1}`} onChange={(argument) => updateArgument(row.index, argument)} value={row.type} /> },
          { key: 'index', header: '操作', width: '48px', cell: (_, row) => disabled ? null : <CatalogIconAction elementKey="studio.library.dto.type.delete" onClick={() => onChange({ ...value, arguments: argumentsList.filter((_, index) => index !== row.index) })} variant="destructive" /> },
        ]}
        data={argumentsList.map((type, index) => ({ index, type }))}
        emptyText="尚未配置泛型参数"
        getRowId={(row) => String(row.index)}
      /></div> : null}
    </section>
  </FieldGroup>
}

export function KotlinTypeListEditor({ disabled, onChange, types }: Readonly<{
  disabled: boolean
  onChange: (types: LsiDtoType[]) => void
  types: LsiDtoType[]
}>) {
  const updateType = (index: number, type: LsiDtoType) => {
    onChange(types.map((current, currentIndex) => currentIndex === index ? { ...type, nullable: false } : current))
  }

  return <section className="kotlin-super-type-editor">
    <header className="resource-section-heading">
      <div><strong>父类型</strong><span>{types.length} 项</span></div>
      {!disabled ? <CatalogIconAction elementKey="studio.library.dto.type.create" onClick={() => onChange([...types, createKotlinType('')])} /> : null}
    </header>
    <div className="kotlin-type-table"><DataTable
      ariaLabel="DTO 父类型"
      columns={[
        { key: 'type', header: '类型', cell: (_, row) => <KotlinTypeEditor allowNullable={false} disabled={disabled} label={`父类型 ${row.index + 1}`} onChange={(type) => updateType(row.index, type)} value={row.type} /> },
        { key: 'index', header: '操作', width: '48px', cell: (_, row) => disabled ? null : <CatalogIconAction elementKey="studio.library.dto.type.delete" onClick={() => onChange(types.filter((_, index) => index !== row.index))} variant="destructive" /> },
      ]}
      data={types.map((type, index) => ({ index, type }))}
      emptyText="尚未配置父类型"
      getRowId={(row) => String(row.index)}
    /></div>
  </section>
}

export function createKotlinType(qualifiedName = 'kotlin.String'): LsiDtoType {
  return { qualifiedName, arguments: [], nullable: false }
}

export function kotlinTypeSummary(type: LsiDtoType): string {
  const argumentsSource = type.arguments?.length
    ? `<${type.arguments.map(kotlinTypeSummary).join(', ')}>`
    : ''
  return `${type.qualifiedName}${argumentsSource}${type.nullable ? '?' : ''}`
}
