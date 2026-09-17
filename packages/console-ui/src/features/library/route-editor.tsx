import type {
  ModelCommand,
  RouteCommand,
  RouteExcelCommand,
  RouteOrderCommand,
  RouteTreeCommand,
  RouteTreeTableCommand,
  FunctionDefinitionView,
} from '@generated/openapi/models'

import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { CheckboxField } from '@/components/composed/checkbox-field/checkbox-field'
import { DataTable } from '@/components/composed/data-table/data-table'
import { Disclosure } from '@/components/composed/disclosure/disclosure'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Field, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

import { WorkspaceLayoutEditor } from './workspace-layout-editor'
import { CustomOperationEditor } from './custom-operation-editor'
import { modelProperties, modelPropertyNames, type ModelProperty } from './entity-property-names'
import { modelEntityQualifiedName, modelRoutePath } from './model-identity'
import type { ApiSchemaTypeOption } from './api-schema'

type Route = NonNullable<RouteCommand>

const OPERATIONS = [
  { operation: 'PAGE', label: '分页', method: 'GET', input: '分页参数', output: 'PageResult<Entity>' },
  { operation: 'LIST_BY_CONDITION', label: '条件列表', method: 'POST', input: 'Entity', output: 'List<Entity>' },
  { operation: 'SIMPLE_LIST', label: '精简列表', method: 'GET', input: '查询参数', output: 'List<Entity>' },
  { operation: 'GET', label: '详情', method: 'GET', input: 'Long', output: 'Entity' },
  { operation: 'CREATE', label: '新增', method: 'POST', input: 'Entity', output: 'Entity' },
  { operation: 'UPDATE', label: '更新', method: 'PUT', input: 'Entity', output: 'Int' },
  { operation: 'UPSERT', label: '保存或更新', method: 'PUT', input: 'Entity', output: 'Entity' },
  { operation: 'DELETE', label: '删除', method: 'DELETE', input: 'Long', output: 'Boolean' },
  { operation: 'DELETE_LIST', label: '批量删除', method: 'DELETE', input: 'List<Long>', output: 'Int' },
] as const
const AGENT_OPERATIONS = new Set(['GET', 'PAGE', 'SIMPLE_LIST', 'TREE', 'DELETE', 'DELETE_LIST'])

export function RouteEditor({ editable, model, models, route, onChange, functions, schemaTypes = [] }: Readonly<{
  editable: boolean
  model: ModelCommand
  models: ModelCommand[]
  route?: RouteCommand
  onChange: (route: Route) => void
  functions?: Array<NonNullable<FunctionDefinitionView>>
  schemaTypes?: ApiSchemaTypeOption[]
}>) {
  const value = route ?? createRoute(model)
  const patch = (changes: Partial<Route>) => onChange({ ...value, ...changes })
  const entityType = value.className ?? model.className ?? model.modelCode ?? 'Entity'
  const toggleOperation = (operation: string, enabled: boolean) => {
    const operations = new Set(value.enabledOperations ?? [])
    if (enabled) operations.add(operation)
    else operations.delete(operation)
    const exposures = { ...(value.agentExposure?.operations ?? {}) }
    if (!enabled) delete exposures[operation]
    patch({ enabledOperations: [...operations], agentExposure: { operations: exposures } })
  }
  const toggleAgent = (operation: string, enabled: boolean) => {
    if (!AGENT_OPERATIONS.has(operation)) return
    const operations = { ...(value.agentExposure?.operations ?? {}) }
    if (enabled) operations[operation] = operations[operation] ?? (operation === 'GET' || operation === 'PAGE' || operation === 'SIMPLE_LIST' ? 'AUTO' : 'REQUIRED')
    else delete operations[operation]
    patch({ agentExposure: { operations } })
  }

  return (
    <section className="route-editor">
      <header className="resource-section-heading"><div><strong>Controller 路由</strong><span>{(value.enabledOperations ?? []).length + (value.customOperations ?? []).length} 个方法</span></div></header>
      <FieldGroup className="metadata-form-grid">
        <Field data-disabled={!editable}>
          <FieldLabel>显示名称</FieldLabel>
          <Input aria-label="页面与菜单显示名称" disabled={!editable} placeholder={model.name} onChange={(event) => patch({ displayName: event.target.value || null })} value={value.displayName ?? ''} />
          <p>用于生成菜单、列表、分类树和表单标题；留空使用模型名称。</p>
        </Field>
        <Field data-disabled={!editable}><FieldLabel>主路径</FieldLabel><Input aria-label="Controller 主路径" disabled={!editable} onChange={(event) => patch({ path: event.target.value })} required value={value.path} /></Field>
        <Field data-disabled><FieldLabel>路由实体</FieldLabel><Input aria-label="路由实体类名" disabled value={value.className ?? model.className} /></Field>
        <Field className="field-advanced-wide" data-disabled={!editable}><FieldLabel>别名路径</FieldLabel><Input aria-label="Controller 别名路径" disabled={!editable} onChange={(event) => patch({ aliasPaths: splitLines(event.target.value) })} value={(value.aliasPaths ?? []).join('\n')} /></Field>
      </FieldGroup>
      <DataTable ariaLabel="Controller 操作" columns={[{ key: 'label', header: '操作' }, { key: 'method', header: 'HTTP' }, { key: 'input', header: '入参' }, { key: 'output', header: '出参' }, { key: 'enabled', header: '启用', cell: (_, row) => <CheckboxField ariaLabel={`${row.label} 启用`} checked={row.enabled} disabled={!editable} label="" onChange={(checked) => toggleOperation(row.operation, checked)} /> }, { key: 'exposed', header: 'Agent', cell: (_, row) => <CheckboxField ariaLabel={`${row.label} 暴露给 Agent`} checked={row.exposed} disabled={!editable || !row.enabled || !row.agentAvailable} label="" onChange={(checked) => toggleAgent(row.operation, checked)} /> }, { key: 'strategy', header: '确认', cell: (_, row) => <SelectField ariaLabel={`${row.label} Agent确认策略`} disabled={!editable || !row.exposed} onChange={(strategy) => patch({ agentExposure: { operations: { ...(value.agentExposure?.operations ?? {}), [row.operation]: strategy as 'AUTO' | 'REQUIRED' } } })} options={[{ value: 'AUTO', label: '自动' }, { value: 'REQUIRED', label: '确认' }]} value={row.strategy} /> }]} data={OPERATIONS.map((operation) => ({ ...operation, input: operation.input.replaceAll('Entity', entityType), output: operation.output.replaceAll('Entity', entityType), enabled: (value.enabledOperations ?? []).includes(operation.operation), exposed: Boolean(value.agentExposure?.operations?.[operation.operation]), agentAvailable: AGENT_OPERATIONS.has(operation.operation), strategy: value.agentExposure?.operations?.[operation.operation] ?? 'REQUIRED' }))} emptyText="没有可用操作" getRowId={(row) => row.operation} />
      <Disclosure defaultOpen label="扩展配置">
        <FormStyleEditor editable={editable} route={value} onChange={patch} />
        <WorkspaceLayoutEditor editable={editable} model={model} value={value.detailWorkspace} onChange={(detailWorkspace) => patch({ detailWorkspace })} />
        <DefaultOrders editable={editable} orders={value.defaultOrders ?? []} properties={modelPropertyNames(model)} onChange={(defaultOrders) => patch({ defaultOrders })} />
        <FormRequiredFieldsEditor editable={editable} fields={formProperties(model, models, value)} onChange={(formRequiredFields) => patch({ formRequiredFields })} value={value.formRequiredFields ?? []} />
        <TreeEditor editable={editable} route={value} onChange={patch} />
        <TreeTableEditor editable={editable} model={model} models={models} route={value} onChange={patch} />
        <MenuEditor editable={editable} route={value} onChange={patch} />
        <ExcelEditor editable={editable} route={value} onChange={patch} />
        <CustomOperationEditor agentExposure={value.agentExposure?.operations ?? {}} basePath={value.path} editable={editable} functions={functions} onChange={(customOperations, agentExposure) => patch({ customOperations, agentExposure: { operations: agentExposure } })} operations={value.customOperations ?? []} schemaTypes={schemaTypes} />
      </Disclosure>
    </section>
  )
}

function FormStyleEditor({ editable, route, onChange }: Readonly<{
  editable: boolean
  route: Route
  onChange: (patch: Partial<Route>) => void
}>) {
  const automaticStyle = route.detailWorkspace ? '聚合工作台' : '普通表单'
  return <section className="route-subsection">
    <header className="resource-section-heading"><strong>编辑界面</strong></header>
    <Field data-disabled={!editable}>
      <FieldLabel>表单风格</FieldLabel>
      <SelectField
        ariaLabel="表单风格"
        disabled={!editable}
        onChange={(formStyle) => onChange({ formStyle: formStyle as Route['formStyle'] })}
        options={[
          { value: 'AUTO', label: `自动（${automaticStyle}）` },
          { value: 'FORM', label: '普通表单' },
          { value: 'WORKSPACE', label: '聚合工作台' },
        ]}
        value={route.formStyle ?? 'AUTO'}
      />
    </Field>
    <p>配置子对象工作台时，自动模式使用全屏聚合编辑；没有工作台配置时使用普通表单。</p>
  </section>
}

function FormRequiredFieldsEditor({ editable, fields, onChange, value }: Readonly<{
  editable: boolean
  fields: ModelProperty[]
  onChange: (value: string[]) => void
  value: string[]
}>) {
  const required = new Set(value)
  const toggle = (fieldCode: string, checked: boolean) => {
    const next = new Set(value)
    if (checked) next.add(fieldCode)
    else next.delete(fieldCode)
    onChange(fields.map((field) => field.code).filter((fieldCode) => next.has(fieldCode)))
  }
  return <section className="route-subsection">
    <header className="resource-section-heading"><strong>表单必填字段</strong><span>{required.size} 项</span></header>
    <DataTable ariaLabel="表单必填字段" columns={[
      { key: 'label', header: '字段', cell: (_, field) => `${field.label} (${field.code})` },
      { key: 'required', header: '必填', width: '64px', cell: (_, field) => <CheckboxField ariaLabel={`${field.label} 表单必填`} checked={required.has(field.code)} disabled={!editable} label="" onChange={(checked) => toggle(field.code, checked)} /> },
    ]} data={fields} emptyText="没有可编辑的表单字段" getRowId={(field) => field.code} />
  </section>
}

function formProperties(model: ModelCommand, models: ModelCommand[], route: Route): ModelProperty[] {
  const explicitFields = new Map((model.fields ?? []).map((field) => [field.fieldCode, field]))
  const computedFields = new Set([
    ...(model.entityConfig?.formulaProperties ?? []).map((field) => field.propertyCode),
    ...(model.entityConfig?.transientProperties ?? []).map((field) => field.propertyCode),
  ])
  const formRelations = (model.relations ?? []).filter((relation) => {
    if (relation.formVisible === false || (relation.createWritable === false && relation.updateWritable === false)) return false
    if (relation.relationType === 'ONE_TO_MANY') return false
    const target = models.find((candidate) => candidate.modelCode === relation.targetModelCode
      || (relation.targetModelId != null && candidate.id === relation.targetModelId))
    return target?.routeConfig?.enabledOperations?.includes('SIMPLE_LIST') === true
  })
  const relationProperties = new Map(formRelations.map((relation) => [relationInputProperty(relation.relationCode, relation.relationType), relation]))
  const allRelationProperties = new Set((model.relations ?? []).map((relation) => relationInputProperty(relation.relationCode, relation.relationType)))
  const fields = modelProperties(model, models).filter((field) => {
    if (INTERNAL_FORM_PROPERTIES.has(field.code) || computedFields.has(field.code)) return false
    const explicit = explicitFields.get(field.code)
    if (explicit) return explicit.formVisible !== false && (explicit.createWritable !== false || explicit.updateWritable !== false)
    if (allRelationProperties.has(field.code)) return relationProperties.has(field.code)
    return true
  })
  formRelations.forEach((relation) => {
    const code = relationInputProperty(relation.relationCode, relation.relationType)
    if (!fields.some((field) => field.code === code)) {
      fields.push({ code, label: relation.label, kotlinType: 'Long', required: relation.required ?? false })
    }
  })
  const parentIdProperty = route.tree?.parentIdProperty
  if (parentIdProperty && !fields.some((field) => field.code === parentIdProperty)) {
    fields.push({ code: parentIdProperty, label: `上级${model.name}`, kotlinType: 'Long?', required: false })
  }
  return fields
}

function relationInputProperty(code: string, relationType: string): string {
  if (relationType === 'MANY_TO_ONE' || relationType === 'ONE_TO_ONE') return `${code}Id`
  if (code.endsWith('ies')) return `${code.slice(0, -3)}yIds`
  if (code.endsWith('s')) return `${code.slice(0, -1)}Ids`
  return `${code}Ids`
}

const INTERNAL_FORM_PROPERTIES = new Set([
  'id', 'createTime', 'updateTime', 'creator', 'updater', 'tenantId', 'namespace', 'nodeType', 'deleted', 'deletedTime', 'treeLevel', 'version',
])

function MenuEditor({ editable, route, onChange }: Readonly<{
  editable: boolean
  route: Route
  onChange: (patch: Partial<Route>) => void
}>) {
  const enabled = route.menu?.enabled === true
  return <section className="route-subsection">
    <header className="resource-section-heading">
      <strong>菜单</strong>
      <CheckboxField checked={enabled} disabled={!editable} label="生成独立菜单" onChange={(checked) => onChange({ menu: checked ? { enabled: true } : null })} />
    </header>
    <p>默认不生成独立菜单；需要在侧边栏单独维护时显式开启。</p>
  </section>
}

function TreeTableEditor({ editable, model, models, route, onChange }: Readonly<{
  editable: boolean
  model: ModelCommand
  models: ModelCommand[]
  route: Route
  onChange: (patch: Partial<Route>) => void
}>) {
  const treeTable = route.treeTable
  const toggleTreeTable = (enabled: boolean) => {
    onChange({ treeTable: enabled ? createTreeTable(model, models) : null })
  }
  return <section className="route-subsection">
    <header className="resource-section-heading">
      <strong>左树右表</strong>
      <CheckboxField ariaLabel="启用左树右表" checked={Boolean(treeTable)} disabled={!editable} label="启用" onChange={toggleTreeTable} />
    </header>
    {treeTable && <>
      <FieldGroup className="metadata-form-grid">
        <Field data-disabled={!editable}><FieldLabel>树源模型</FieldLabel><SelectField ariaLabel="左树来源模型" disabled={!editable} onChange={(treeModelCode) => onChange({ treeTable: { ...treeTable, treeModelCode } })} options={models.filter((candidate) => candidate.routeConfig).map((candidate) => ({ value: candidate.modelCode, label: candidate.name }))} value={treeTable.treeModelCode} /></Field>
        <Field data-disabled={!editable}><FieldLabel>默认列表筛选字段</FieldLabel><Input aria-label="左树默认列表筛选字段" disabled={!editable} onChange={(event) => onChange({ treeTable: { ...treeTable, queryParameter: event.target.value } })} value={treeTable.queryParameter} /></Field>
        <Field data-disabled={!editable}><FieldLabel>节点 Key 字段</FieldLabel><Input aria-label="左树节点 Key 字段" disabled={!editable} onChange={(event) => onChange({ treeTable: { ...treeTable, nodeKeyProperty: event.target.value } })} value={treeTable.nodeKeyProperty ?? 'id'} /></Field>
        <Field data-disabled={!editable}><FieldLabel>筛选值字段</FieldLabel><Input aria-label="左树筛选值字段" disabled={!editable} onChange={(event) => onChange({ treeTable: { ...treeTable, queryValueProperty: event.target.value } })} value={treeTable.queryValueProperty ?? 'id'} /></Field>
        <Field data-disabled={!editable}><FieldLabel>节点类型字段</FieldLabel><Input aria-label="左树节点类型字段" disabled={!editable} onChange={(event) => onChange({ treeTable: { ...treeTable, nodeTypeProperty: event.target.value || null } })} value={treeTable.nodeTypeProperty ?? ''} /></Field>
        <Field data-disabled={!editable}><FieldLabel>显示类型标签的节点类型</FieldLabel><Input aria-label="左树显示类型标签的节点类型" disabled={!editable} placeholder="留空显示全部" onChange={(event) => onChange({ treeTable: { ...treeTable, nodeTypeDisplayValues: splitLines(event.target.value) } })} value={(treeTable.nodeTypeDisplayValues ?? []).join(', ')} /></Field>
        <CheckboxField checked={treeTable.draggable ?? true} disabled={!editable} label="支持拖拽" onChange={(draggable) => onChange({ treeTable: { ...treeTable, draggable } })} />
      </FieldGroup>
      <TreeTableNodeMappings editable={editable} onChange={(queryParameterByNodeType) => onChange({ treeTable: { ...treeTable, queryParameterByNodeType } })} value={treeTable.queryParameterByNodeType ?? {}} />
    </>}
  </section>
}

function TreeTableNodeMappings({ editable, onChange, value }: Readonly<{
  editable: boolean
  onChange: (value: Record<string, string>) => void
  value: Record<string, string>
}>) {
  const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
  const replaceEntry = (oldType: string, nodeType: string, queryParameter: string) => {
    const next = { ...value }
    delete next[oldType]
    next[nodeType] = queryParameter
    onChange(next)
  }
  const addEntry = () => {
    let index = entries.length + 1
    while (`nodeType${index}` in value) index += 1
    onChange({ ...value, [`nodeType${index}`]: 'parentId' })
  }
  return <section className="route-subsection">
    <header className="resource-section-heading"><strong>节点类型筛选映射</strong>{editable && <CatalogIconAction elementKey="studio.library.model.route.tree-table.mapping.create" onClick={addEntry} />}</header>
    <DataTable ariaLabel="节点类型筛选映射" columns={[
      { key: 'nodeType', header: '节点类型', cell: (_, row) => <Input aria-label="左树映射节点类型" disabled={!editable} onChange={(event) => replaceEntry(row.nodeType, event.target.value, row.queryParameter)} value={row.nodeType} /> },
      { key: 'queryParameter', header: '列表筛选字段', cell: (_, row) => <Input aria-label="左树映射列表筛选字段" disabled={!editable} onChange={(event) => replaceEntry(row.nodeType, row.nodeType, event.target.value)} value={row.queryParameter} /> },
      { key: 'id', header: '操作', cell: (_, row) => editable ? <CatalogIconAction elementKey="studio.library.model.route.tree-table.mapping.delete" onClick={() => onChange(Object.fromEntries(entries.filter(([nodeType]) => nodeType !== row.nodeType)))} variant="destructive" /> : null },
    ]} data={entries.map(([nodeType, queryParameter]) => ({ id: nodeType, nodeType, queryParameter }))} emptyText="未配置时所有节点使用默认筛选字段" getRowId={(row) => row.id} />
  </section>
}

function DefaultOrders({ editable, orders, properties, onChange }: Readonly<{ editable: boolean; orders: RouteOrderCommand[]; properties: string[]; onChange: (orders: RouteOrderCommand[]) => void }>) {
  return <section className="route-subsection"><header className="resource-section-heading"><strong>分页默认排序</strong>{editable && <CatalogIconAction elementKey="studio.library.model.route.order.create" onClick={() => onChange([...orders, { propertyName: properties[0] ?? '', direction: 'ASC' }])} />}</header><DataTable ariaLabel="分页默认排序" columns={[{ key: 'propertyName', header: '字段', cell: (_, row) => <SelectField ariaLabel="排序字段" disabled={!editable} onChange={(propertyName) => onChange(orders.map((item, index) => index === row.__index ? { ...item, propertyName } : item))} options={properties.map((property) => ({ value: property, label: property }))} value={row.propertyName} /> }, { key: 'direction', header: '方向', cell: (_, row) => <SelectField ariaLabel="排序方向" disabled={!editable} onChange={(direction) => onChange(orders.map((item, index) => index === row.__index ? { ...item, direction: direction as RouteOrderCommand['direction'] } : item))} options={[{ value: 'ASC', label: '升序' }, { value: 'DESC', label: '降序' }]} value={row.direction ?? 'ASC'} /> }, { key: 'id', header: '操作', cell: (_, row) => editable ? <CatalogIconAction elementKey="studio.library.model.route.order.delete" onClick={() => onChange(orders.filter((_, index) => index !== row.__index))} variant="destructive" /> : null }]} data={orders.map((order, __index) => ({ ...order, id: `${order.propertyName}:${__index}`, __index }))} emptyText="未配置时使用默认主键排序" getRowId={(row) => row.id} /></section>
}

function TreeEditor({ editable, route, onChange }: Readonly<{ editable: boolean; route: Route; onChange: (patch: Partial<Route>) => void }>) {
  const tree = route.tree
  const treeExposure = route.agentExposure?.operations?.TREE
  const toggleTree = (enabled: boolean) => {
    const operations = { ...(route.agentExposure?.operations ?? {}) }
    if (enabled) {
      onChange({ tree: createTree(), agentExposure: { operations } })
    } else {
      delete operations.TREE
      onChange({ tree: null, agentExposure: { operations } })
    }
  }
  const toggleTreeAgent = (enabled: boolean) => {
    const operations = { ...(route.agentExposure?.operations ?? {}) }
    if (enabled) operations.TREE = 'AUTO'
    else delete operations.TREE
    onChange({ agentExposure: { operations } })
  }
  return <section className="route-subsection">
    <header className="resource-section-heading"><strong>树结构</strong><div className="inline-actions"><CheckboxField checked={Boolean(tree)} disabled={!editable} label="启用" onChange={toggleTree} />{tree && <CheckboxField checked={Boolean(treeExposure)} disabled={!editable} label="Agent" onChange={toggleTreeAgent} />}{treeExposure && <SelectField ariaLabel="树查询 Agent 确认策略" disabled={!editable} onChange={(value) => onChange({ agentExposure: { operations: { ...(route.agentExposure?.operations ?? {}), TREE: value as 'AUTO' | 'REQUIRED' } } })} options={[{ value: 'AUTO', label: '自动' }, { value: 'REQUIRED', label: '确认' }]} value={treeExposure} />}</div></header>
    {tree && <FieldGroup className="metadata-form-grid">
      <Field data-disabled={!editable}><FieldLabel>父节点字段</FieldLabel><Input aria-label="树父节点字段" disabled={!editable} onChange={(event) => onChange({ tree: { ...tree, parentIdProperty: event.target.value } })} value={tree.parentIdProperty} /></Field>
      <Field data-disabled={!editable}><FieldLabel>子节点字段</FieldLabel><Input aria-label="树子节点字段" disabled={!editable} onChange={(event) => onChange({ tree: { ...tree, childrenProperty: event.target.value } })} value={tree.childrenProperty} /></Field>
      <Field data-disabled={!editable}><FieldLabel>关键词字段</FieldLabel><Input aria-label="树关键词字段" disabled={!editable} onChange={(event) => onChange({ tree: { ...tree, keywordProperty: event.target.value } })} value={tree.keywordProperty} /></Field>
      <Field data-disabled={!editable}><FieldLabel>排序字段</FieldLabel><Input aria-label="树排序字段" disabled={!editable} onChange={(event) => onChange({ tree: { ...tree, sortProperty: event.target.value || null } })} value={tree.sortProperty ?? ''} /></Field>
    </FieldGroup>}
  </section>
}

function ExcelEditor({ editable, route, onChange }: Readonly<{ editable: boolean; route: Route; onChange: (patch: Partial<Route>) => void }>) {
  const excel = route.excel
  return <section className="route-subsection">
    <header className="resource-section-heading"><strong>Excel</strong><CheckboxField checked={Boolean(excel)} disabled={!editable} label="启用" onChange={(checked) => onChange({ excel: checked ? createExcel() : null })} /></header>
    {excel && <FieldGroup className="metadata-form-grid">
      <Field data-disabled={!editable}><FieldLabel>导出文件名</FieldLabel><Input aria-label="Excel 导出文件名" disabled={!editable} onChange={(event) => onChange({ excel: { ...excel, fileName: event.target.value } })} value={excel.fileName} /></Field>
      <Field data-disabled={!editable}><FieldLabel>模板文件名</FieldLabel><Input aria-label="Excel 模板文件名" disabled={!editable} onChange={(event) => onChange({ excel: { ...excel, templateFileName: event.target.value } })} value={excel.templateFileName} /></Field>
      <Field data-disabled={!editable}><FieldLabel>数据 Sheet</FieldLabel><Input aria-label="Excel 数据 Sheet" disabled={!editable} onChange={(event) => onChange({ excel: { ...excel, sheetName: event.target.value } })} value={excel.sheetName} /></Field>
      <Field data-disabled={!editable}><FieldLabel>模板 Sheet</FieldLabel><Input aria-label="Excel 模板 Sheet" disabled={!editable} onChange={(event) => onChange({ excel: { ...excel, templateSheetName: event.target.value } })} value={excel.templateSheetName ?? ''} /></Field>
      <CheckboxField checked={excel.importEnabled ?? false} disabled={!editable} label="导入" onChange={(importEnabled) => onChange({ excel: { ...excel, importEnabled } })} />
      <CheckboxField checked={excel.exportEnabled ?? false} disabled={!editable} label="导出" onChange={(exportEnabled) => onChange({ excel: { ...excel, exportEnabled } })} />
      <CheckboxField checked={excel.customImport ?? false} disabled={!editable} label="自定义导入" onChange={(customImport) => onChange({ excel: { ...excel, customImport } })} />
      <CheckboxField checked={excel.customExport ?? false} disabled={!editable} label="自定义导出" onChange={(customExport) => onChange({ excel: { ...excel, customExport } })} />
    </FieldGroup>}
  </section>
}

function createRoute(model: ModelCommand): Route {
  const packageName = model.packageName ?? 'com.example.application'
  return { packageName, qualifiedName: modelEntityQualifiedName({ ...model, packageName }), className: model.className, modelCode: model.modelCode, description: null, path: modelRoutePath(model.modelCode), aliasPaths: [], fetchPaths: [], excludePaths: [], enabledOperations: ['PAGE', 'GET', 'CREATE', 'UPDATE', 'DELETE'], tree: null, treeTable: null, formStyle: 'AUTO', formRequiredFields: [], menu: null, excel: null, properties: [], queryFields: [], defaultOrders: [], customOperations: [], dtoSchemas: [], agentExposure: { operations: {} } }
}

function createTree(): NonNullable<RouteTreeCommand> { return { parentIdProperty: 'parentId', childrenProperty: 'children', keywordProperty: 'name', sortProperty: null } }
function createTreeTable(model: ModelCommand, models: ModelCommand[]): NonNullable<RouteTreeTableCommand> {
  const source = models.find((candidate) => candidate.modelCode !== model.modelCode && candidate.routeConfig) ?? model
  return { treeModelCode: source.modelCode, queryParameter: 'parentId', nodeKeyProperty: 'id', queryValueProperty: 'id', nodeTypeProperty: null, queryParameterByNodeType: {}, nodeTypeDisplayValues: [], draggable: true }
}
function createExcel(): NonNullable<RouteExcelCommand> { return { importEnabled: true, exportEnabled: true, customImport: false, customExport: false, fileName: '数据.xls', templateFileName: '导入模板.xls', sheetName: '数据', templateSheetName: '数据', importColumns: [], exportColumns: [] } }
function splitLines(value: string): string[] { return value.split(/[\n,]/).map((item) => item.trim()).filter(Boolean) }
