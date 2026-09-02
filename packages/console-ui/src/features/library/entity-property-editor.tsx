import type {
  EntityConfigCommand,
  FormulaPropertyCommand,
  InheritedPropertyCommand,
  TransientPropertyCommand,
} from '@generated/openapi/models'
import {
  FormulaPropertyCommandKind as FormulaKinds,
  TransientPropertyCommandKind as TransientKinds,
} from '@generated/openapi/models'

import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { CheckboxField } from '@/components/composed/checkbox-field/checkbox-field'
import { DataTable } from '@/components/composed/data-table/data-table'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Field, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Textarea } from '@platform/ui/components/generated/shadcn/textarea'

export function EntityPropertyEditor({ config, editable, onChange }: Readonly<{
  config: EntityConfigCommand
  editable: boolean
  onChange: (changes: Partial<EntityConfigCommand>) => void
}>) {
  return (
    <div className="entity-properties">
      {config.baseMode === 'INHERITED' ? (
        <InheritedPropertyEditor
          editable={editable}
          onChange={(inheritedProperties) => onChange({ inheritedProperties })}
          properties={config.inheritedProperties ?? []}
        />
      ) : null}
      <FormulaPropertyEditor
        editable={editable}
        onChange={(formulaProperties) => onChange({ formulaProperties })}
        properties={config.formulaProperties ?? []}
      />
      <TransientPropertyEditor
        editable={editable}
        onChange={(transientProperties) => onChange({ transientProperties })}
        properties={config.transientProperties ?? []}
      />
    </div>
  )
}

function InheritedPropertyEditor({ editable, onChange, properties }: Readonly<{
  editable: boolean
  onChange: (properties: InheritedPropertyCommand[]) => void
  properties: InheritedPropertyCommand[]
}>) {
  function update(index: number, patch: Partial<InheritedPropertyCommand>): void {
    onChange(properties.map((property, propertyIndex) => propertyIndex === index
      ? { ...property, ...patch }
      : property))
  }

  return (
    <section className="entity-property-table">
      <header className="resource-section-heading">
        <strong>继承属性</strong>
        {editable ? (
          <CatalogIconAction
            elementKey="studio.library.model.inherited-property.create"
            onClick={() => onChange([...properties, createInheritedProperty(properties.length)])}
          />
        ) : null}
      </header>
      <DataTable
        ariaLabel="实体继承属性"
        columns={[
          { key: 'name', header: '属性名', width: '140px', cell: (_, property) => <Input aria-label="继承属性名" disabled={!editable} onChange={(event) => update(property.__index, { name: event.target.value })} value={property.name} /> },
          { key: 'kotlinType', header: 'Kotlin 类型', width: '140px', cell: (_, property) => <Input aria-label="继承属性 Kotlin 类型" disabled={!editable} onChange={(event) => update(property.__index, { kotlinType: event.target.value })} value={property.kotlinType} /> },
          { key: 'dbColumn', header: '数据库列', width: '140px', cell: (_, property) => <Input aria-label="继承属性数据库列" disabled={!editable} onChange={(event) => update(property.__index, { dbColumn: event.target.value })} value={property.dbColumn} /> },
          { key: 'required', header: '非空', width: '56px', cell: (_, property) => <CheckboxField ariaLabel={`${property.name} 非空`} checked={property.required ?? false} disabled={!editable} label="" onChange={(required) => update(property.__index, { required })} /> },
          { key: 'id', header: '主键', width: '56px', cell: (_, property) => <CheckboxField ariaLabel={`${property.name} 主键`} checked={property.id ?? false} disabled={!editable} label="" onChange={(id) => update(property.__index, { id })} /> },
          { key: 'defaultValue', header: '默认值', width: '130px', cell: (_, property) => <Input aria-label="继承属性默认值" disabled={!editable} onChange={(event) => update(property.__index, { defaultValue: event.target.value || null })} value={property.defaultValue ?? ''} /> },
          { key: 'description', header: '说明', width: '180px', cell: (_, property) => <Input aria-label="继承属性说明" disabled={!editable} onChange={(event) => update(property.__index, { description: event.target.value || null })} value={property.description ?? ''} /> },
          { key: '__index', header: '操作', width: '48px', cell: (_, property) => editable ? <CatalogIconAction elementKey="studio.library.model.inherited-property.delete" onClick={() => onChange(properties.filter((_, index) => index !== property.__index))} variant="destructive" /> : null },
        ]}
        data={properties.map((property, __index) => ({ ...property, __index }))}
        emptyText="尚未配置自定义继承属性"
        getRowId={(property) => String(property.__index)}
      />
    </section>
  )
}

function FormulaPropertyEditor({ editable, onChange, properties }: Readonly<{
  editable: boolean
  onChange: (properties: FormulaPropertyCommand[]) => void
  properties: FormulaPropertyCommand[]
}>) {
  function update(index: number, patch: Partial<FormulaPropertyCommand>): void {
    onChange(properties.map((property, propertyIndex) => propertyIndex === index
      ? { ...property, ...patch }
      : property))
  }

  return (
    <section className="entity-property-table">
      <header className="resource-section-heading">
        <strong>计算属性</strong>
        {editable ? (
          <CatalogIconAction
            elementKey="studio.library.model.formula.create"
            onClick={() => onChange([...properties, createFormulaProperty(properties.length)])}
          />
        ) : null}
      </header>
      <DataTable
        ariaLabel="实体计算属性"
        columns={[
          { key: 'label', header: '名称', width: '150px', cell: (_, property) => <Input aria-label="公式属性显示名" disabled={!editable} onChange={(event) => update(property.__index, { label: event.target.value })} value={property.label} /> },
          { key: 'propertyCode', header: '属性名', width: '150px', cell: (_, property) => <Input aria-label="公式属性名" disabled={!editable} onChange={(event) => update(property.__index, { propertyCode: event.target.value })} value={property.propertyCode} /> },
          { key: 'kotlinType', header: 'Kotlin 类型', width: '140px', cell: (_, property) => <Input aria-label="公式属性类型" disabled={!editable} onChange={(event) => update(property.__index, { kotlinType: event.target.value })} value={property.kotlinType} /> },
          { key: 'kind', header: '计算方式', width: '120px', cell: (_, property) => <SelectField ariaLabel="公式计算方式" disabled={!editable} onChange={(kind) => update(property.__index, { kind: kind as FormulaPropertyCommand['kind'], dependencies: kind === FormulaKinds.SQL ? [] : property.dependencies })} options={[{ value: FormulaKinds.KOTLIN, label: 'Kotlin' }, { value: FormulaKinds.SQL, label: 'SQL' }]} value={property.kind} /> },
          { key: 'expression', header: '表达式', width: '260px', cell: (_, property) => <Textarea aria-label="公式表达式" disabled={!editable} onChange={(event) => update(property.__index, { expression: event.target.value })} rows={2} value={property.expression} /> },
          { key: 'description', header: '配置', width: '220px', cell: (_, property) => <FieldGroup className="table-cell-fields"><Field data-disabled={!editable}><FieldLabel>依赖属性</FieldLabel><Input aria-label="公式依赖属性" disabled={!editable || property.kind === FormulaKinds.SQL} onChange={(event) => update(property.__index, { dependencies: splitCodes(event.target.value) })} placeholder="逗号分隔" value={(property.dependencies ?? []).join(', ')} /></Field><CheckboxField checked={property.nullable ?? false} disabled={!editable} label="可空" onChange={(nullable) => update(property.__index, { nullable })} /><Field data-disabled={!editable}><FieldLabel>说明</FieldLabel><Input aria-label="公式属性说明" disabled={!editable} onChange={(event) => update(property.__index, { description: event.target.value || null })} value={property.description ?? ''} /></Field></FieldGroup> },
          { key: '__index', header: '操作', width: '48px', cell: (_, property) => editable ? <CatalogIconAction elementKey="studio.library.model.formula.delete" onClick={() => onChange(properties.filter((_, index) => index !== property.__index))} variant="destructive" /> : null },
        ]}
        data={properties.map((property, __index) => ({ ...property, __index }))}
        emptyText="尚未配置 Formula 属性"
        getRowId={(property) => String(property.__index)}
      />
    </section>
  )
}

function TransientPropertyEditor({ editable, onChange, properties }: Readonly<{
  editable: boolean
  onChange: (properties: TransientPropertyCommand[]) => void
  properties: TransientPropertyCommand[]
}>) {
  function update(index: number, patch: Partial<TransientPropertyCommand>): void {
    onChange(properties.map((property, propertyIndex) => propertyIndex === index
      ? { ...property, ...patch }
      : property))
  }

  return (
    <section className="entity-property-table">
      <header className="resource-section-heading">
        <strong>Transient 属性</strong>
        {editable ? (
          <CatalogIconAction
            elementKey="studio.library.model.transient.create"
            onClick={() => onChange([...properties, createTransientProperty(properties.length)])}
          />
        ) : null}
      </header>
      <DataTable
        ariaLabel="实体 Transient 属性"
        columns={[
          { key: 'label', header: '名称', width: '150px', cell: (_, property) => <Input aria-label="Transient 显示名" disabled={!editable} onChange={(event) => update(property.__index, { label: event.target.value })} value={property.label} /> },
          { key: 'propertyCode', header: '属性名', width: '150px', cell: (_, property) => <Input aria-label="Transient 属性名" disabled={!editable} onChange={(event) => update(property.__index, { propertyCode: event.target.value })} value={property.propertyCode} /> },
          { key: 'kotlinType', header: 'Kotlin 类型', width: '140px', cell: (_, property) => <Input aria-label="Transient 属性类型" disabled={!editable} onChange={(event) => update(property.__index, { kotlinType: event.target.value })} value={property.kotlinType} /> },
          { key: 'kind', header: '取值方式', width: '120px', cell: (_, property) => <SelectField ariaLabel="Transient 取值方式" disabled={!editable} onChange={(kind) => update(property.__index, { kind: kind as TransientPropertyCommand['kind'], resolverValueType: kind === TransientKinds.DRAFT ? null : property.resolverValueType })} options={[{ value: TransientKinds.RESOLVER, label: 'Resolver' }, { value: TransientKinds.DRAFT, label: 'Draft' }]} value={property.kind ?? TransientKinds.RESOLVER} /> },
          { key: 'resolverValueType', header: 'Resolver 值类型', width: '160px', cell: (_, property) => <Input aria-label="Transient Resolver 值类型" disabled={!editable || property.kind === TransientKinds.DRAFT} onChange={(event) => update(property.__index, { resolverValueType: event.target.value || null })} value={property.resolverValueType ?? ''} /> },
          { key: 'dictionaryCode', header: '字典标识', width: '140px', cell: (_, property) => <Input aria-label="Transient 字典编码" disabled={!editable} onChange={(event) => update(property.__index, { dictionaryCode: event.target.value || null })} value={property.dictionaryCode ?? ''} /> },
          { key: 'description', header: '配置', width: '220px', cell: (_, property) => <FieldGroup className="table-cell-fields"><CheckboxField checked={property.nullable ?? false} disabled={!editable} label="可空" onChange={(nullable) => update(property.__index, { nullable })} /><Field data-disabled={!editable}><FieldLabel>说明</FieldLabel><Input aria-label="Transient 属性说明" disabled={!editable} onChange={(event) => update(property.__index, { description: event.target.value || null })} value={property.description ?? ''} /></Field></FieldGroup> },
          { key: '__index', header: '操作', width: '48px', cell: (_, property) => editable ? <CatalogIconAction elementKey="studio.library.model.transient.delete" onClick={() => onChange(properties.filter((_, index) => index !== property.__index))} variant="destructive" /> : null },
        ]}
        data={properties.map((property, __index) => ({ ...property, __index }))}
        emptyText="尚未配置 Transient 属性"
        getRowId={(property) => String(property.__index)}
      />
    </section>
  )
}

function createInheritedProperty(index: number): InheritedPropertyCommand {
  const suffix = index + 1
  return {
    name: `inheritedProperty${suffix}`,
    kotlinType: 'String',
    dbColumn: `inherited_property_${suffix}`,
    required: false,
    id: false,
    description: null,
    defaultValue: null,
  }
}

function createFormulaProperty(index: number): FormulaPropertyCommand {
  const suffix = index + 1
  return {
    propertyCode: `computed${suffix}`,
    label: `计算属性 ${suffix}`,
    kotlinType: 'String',
    kind: FormulaKinds.KOTLIN,
    expression: '',
    dependencies: [],
    nullable: false,
    description: null,
  }
}

function createTransientProperty(index: number): TransientPropertyCommand {
  const suffix = index + 1
  return {
    propertyCode: `transient${suffix}`,
    label: `临时属性 ${suffix}`,
    kotlinType: 'String',
    kind: TransientKinds.RESOLVER,
    resolverValueType: null,
    nullable: false,
    description: null,
    dictionaryCode: null,
  }
}

function splitCodes(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean)
}
