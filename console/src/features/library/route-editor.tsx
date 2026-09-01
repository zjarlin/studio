import type {
  ModelCommand,
  RouteCommand,
  RouteExcelCommand,
  RouteOrderCommand,
  RouteTreeCommand,
} from '@generated/openapi/models'

import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { Input } from '@platform/ui/components/generated/shadcn/input'

import { CustomOperationEditor } from './custom-operation-editor'

type Route = NonNullable<RouteCommand>

const OPERATIONS = [
  ['PAGE', '分页'],
  ['LIST_BY_CONDITION', '条件列表'],
  ['SIMPLE_LIST', '精简列表'],
  ['GET', '详情'],
  ['CREATE', '新增'],
  ['UPDATE', '更新'],
  ['UPSERT', '保存或更新'],
  ['DELETE', '删除'],
  ['DELETE_LIST', '批量删除'],
] as const
const AGENT_OPERATIONS = new Set(['GET', 'PAGE', 'SIMPLE_LIST', 'TREE', 'DELETE', 'DELETE_LIST'])

export function RouteEditor({ editable, model, route, onChange }: Readonly<{
  editable: boolean
  model: ModelCommand
  route?: RouteCommand
  onChange: (route: Route) => void
}>) {
  const value = route ?? createRoute(model)
  const patch = (changes: Partial<Route>) => onChange({ ...value, ...changes })
  const toggleOperation = (operation: string, enabled: boolean) => {
    const operations = new Set(value.enabledOperations ?? [])
    if (enabled) operations.add(operation)
    else operations.delete(operation)
    const exposures = { ...(value.agentExposure?.operations ?? {}) }
    if (!enabled) delete exposures[operation]
    patch({ enabledOperations: [...operations], agentExposure: { operations: exposures } })
  }
  const toggleAgent = (operation: string, enabled: boolean) => {
    const operations = { ...(value.agentExposure?.operations ?? {}) }
    if (enabled) operations[operation] = operations[operation] ?? (operation === 'GET' || operation === 'PAGE' || operation === 'SIMPLE_LIST' ? 'AUTO' : 'REQUIRED')
    else delete operations[operation]
    patch({ agentExposure: { operations } })
  }

  return (
    <section className="route-editor">
      <header className="resource-section-heading"><div><strong>Controller 路由</strong><span>{(value.enabledOperations ?? []).length} 个方法</span></div></header>
      <div className="metadata-form-grid">
        <label>主路径<Input aria-label="Controller 主路径" disabled={!editable} onChange={(event) => patch({ path: event.target.value })} required value={value.path} /></label>
        <label>Controller 类<Input aria-label="Controller 类名" disabled value={value.className ?? model.className} /></label>
        <label className="field-advanced-wide">别名路径<Input aria-label="Controller 别名路径" disabled={!editable} onChange={(event) => patch({ aliasPaths: splitLines(event.target.value) })} value={(value.aliasPaths ?? []).join('\n')} /></label>
      </div>
      <div className="resource-table route-operation-table" role="table" aria-label="Controller 操作">
        <div className="resource-row resource-row-head route-operation-row" role="row"><span>操作</span><span>启用</span><span>Agent</span><span>确认</span></div>
        {OPERATIONS.map(([operation, label]) => <div className="resource-row route-operation-row" key={operation} role="row"><strong>{label}</strong><input aria-label={`${label}启用`} checked={(value.enabledOperations ?? []).includes(operation)} disabled={!editable} onChange={(event) => toggleOperation(operation, event.target.checked)} type="checkbox" /><input aria-label={`${label} Agent暴露`} checked={Boolean(value.agentExposure?.operations?.[operation])} disabled={!editable || !(value.enabledOperations ?? []).includes(operation)} onChange={(event) => toggleAgent(operation, event.target.checked)} type="checkbox" /><select aria-label={`${label} Agent确认策略`} disabled={!editable || !value.agentExposure?.operations?.[operation]} onChange={(event) => patch({ agentExposure: { operations: { ...(value.agentExposure?.operations ?? {}), [operation]: event.target.value as 'AUTO' | 'REQUIRED' } } })} value={value.agentExposure?.operations?.[operation] ?? 'REQUIRED'}><option value="AUTO">自动</option><option value="REQUIRED">确认</option></select></div>)}
      </div>
      <details className="route-advanced" open>
        <summary>扩展配置</summary>
        <DefaultOrders editable={editable} orders={value.defaultOrders ?? []} properties={model.fields?.map((field) => field.fieldCode) ?? []} onChange={(defaultOrders) => patch({ defaultOrders })} />
        <TreeEditor editable={editable} route={value} onChange={patch} />
        <ExcelEditor editable={editable} route={value} onChange={patch} />
        <CustomOperationEditor agentExposure={value.agentExposure?.operations ?? {}} basePath={value.path} editable={editable} onChange={(customOperations, agentExposure) => patch({ customOperations, agentExposure: { operations: agentExposure } })} operations={value.customOperations ?? []} />
      </details>
    </section>
  )
}

function DefaultOrders({ editable, orders, properties, onChange }: Readonly<{ editable: boolean; orders: RouteOrderCommand[]; properties: string[]; onChange: (orders: RouteOrderCommand[]) => void }>) {
  return <section className="route-subsection"><header className="resource-section-heading"><strong>分页默认排序</strong>{editable && <CatalogIconAction elementKey="studio.library.model.route.order.create" onClick={() => onChange([...orders, { propertyName: properties[0] ?? '', direction: 'ASC' }])} />}</header>{orders.map((order, index) => <div className="route-order-row" key={`${order.propertyName}:${index}`}><span>{index + 1}</span><select aria-label="排序字段" disabled={!editable} onChange={(event) => onChange(orders.map((item, itemIndex) => itemIndex === index ? { ...item, propertyName: event.target.value } : item))} value={order.propertyName}>{properties.map((property) => <option key={property} value={property}>{property}</option>)}</select><select aria-label="排序方向" disabled={!editable} onChange={(event) => onChange(orders.map((item, itemIndex) => itemIndex === index ? { ...item, direction: event.target.value as RouteOrderCommand['direction'] } : item))} value={order.direction ?? 'ASC'}><option value="ASC">升序</option><option value="DESC">降序</option></select>{editable && <CatalogIconAction elementKey="studio.library.model.route.order.delete" onClick={() => onChange(orders.filter((_, itemIndex) => itemIndex !== index))} variant="destructive" />}</div>)}{!orders.length && <p className="feature-index-empty">未配置时使用默认主键排序</p>}</section>
}

function TreeEditor({ editable, route, onChange }: Readonly<{ editable: boolean; route: Route; onChange: (patch: Partial<Route>) => void }>) {
  const tree = route.tree
  return <section className="route-subsection"><header className="resource-section-heading"><strong>树结构</strong>{editable && <label className="checkbox-field"><input checked={Boolean(tree)} onChange={(event) => onChange({ tree: event.target.checked ? createTree() : null })} type="checkbox" />启用</label>}</header>{tree && <div className="metadata-form-grid"><label>父节点字段<Input aria-label="树父节点字段" disabled={!editable} onChange={(event) => onChange({ tree: { ...tree, parentIdProperty: event.target.value } })} value={tree.parentIdProperty} /></label><label>子节点字段<Input aria-label="树子节点字段" disabled={!editable} onChange={(event) => onChange({ tree: { ...tree, childrenProperty: event.target.value } })} value={tree.childrenProperty} /></label><label>关键词字段<Input aria-label="树关键词字段" disabled={!editable} onChange={(event) => onChange({ tree: { ...tree, keywordProperty: event.target.value } })} value={tree.keywordProperty} /></label><label>排序字段<Input aria-label="树排序字段" disabled={!editable} onChange={(event) => onChange({ tree: { ...tree, sortProperty: event.target.value || null } })} value={tree.sortProperty ?? ''} /></label></div>}</section>
}

function ExcelEditor({ editable, route, onChange }: Readonly<{ editable: boolean; route: Route; onChange: (patch: Partial<Route>) => void }>) {
  const excel = route.excel
  return <section className="route-subsection"><header className="resource-section-heading"><strong>Excel</strong>{editable && <label className="checkbox-field"><input checked={Boolean(excel)} onChange={(event) => onChange({ excel: event.target.checked ? createExcel() : null })} type="checkbox" />启用</label>}</header>{excel && <div className="metadata-form-grid"><label>导出文件名<Input aria-label="Excel 导出文件名" disabled={!editable} onChange={(event) => onChange({ excel: { ...excel, fileName: event.target.value } })} value={excel.fileName} /></label><label>模板文件名<Input aria-label="Excel 模板文件名" disabled={!editable} onChange={(event) => onChange({ excel: { ...excel, templateFileName: event.target.value } })} value={excel.templateFileName} /></label><label>数据 Sheet<Input aria-label="Excel 数据 Sheet" disabled={!editable} onChange={(event) => onChange({ excel: { ...excel, sheetName: event.target.value } })} value={excel.sheetName} /></label><label>模板 Sheet<Input aria-label="Excel 模板 Sheet" disabled={!editable} onChange={(event) => onChange({ excel: { ...excel, templateSheetName: event.target.value } })} value={excel.templateSheetName ?? ''} /></label><label className="checkbox-field"><input checked={excel.importEnabled ?? false} disabled={!editable} onChange={(event) => onChange({ excel: { ...excel, importEnabled: event.target.checked } })} type="checkbox" />导入</label><label className="checkbox-field"><input checked={excel.exportEnabled ?? false} disabled={!editable} onChange={(event) => onChange({ excel: { ...excel, exportEnabled: event.target.checked } })} type="checkbox" />导出</label><label className="checkbox-field"><input checked={excel.customImport ?? false} disabled={!editable} onChange={(event) => onChange({ excel: { ...excel, customImport: event.target.checked } })} type="checkbox" />自定义导入</label><label className="checkbox-field"><input checked={excel.customExport ?? false} disabled={!editable} onChange={(event) => onChange({ excel: { ...excel, customExport: event.target.checked } })} type="checkbox" />自定义导出</label></div>}</section>
}

function createRoute(model: ModelCommand): Route {
  const packageName = model.packageName ?? 'com.example.application'
  return { packageName, qualifiedName: `${packageName}.generated.${model.className}`, className: `${model.className}Controller`, modelCode: model.modelCode, description: null, path: `/${model.modelCode}`, aliasPaths: [], fetchPaths: [], excludePaths: [], enabledOperations: ['PAGE', 'GET', 'CREATE', 'UPDATE', 'DELETE'], tree: null, excel: null, properties: [], queryFields: [], defaultOrders: [], customOperations: [], dtoSchemas: [], agentExposure: { operations: {} } }
}

function createTree(): NonNullable<RouteTreeCommand> { return { parentIdProperty: 'parentId', childrenProperty: 'children', keywordProperty: 'name', sortProperty: null } }
function createExcel(): NonNullable<RouteExcelCommand> { return { importEnabled: true, exportEnabled: true, customImport: false, customExport: false, fileName: '数据.xls', templateFileName: '导入模板.xls', sheetName: '数据', templateSheetName: '数据', importColumns: [], exportColumns: [] } }
function splitLines(value: string): string[] { return value.split(/[\n,]/).map((item) => item.trim()).filter(Boolean) }
