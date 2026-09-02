import { useState } from 'react'
import type {
  ApiBodyCommand,
  ApiParameterCommand,
  ApiParameterCommandLocation,
  ApiSchema,
  AgentExposureCommandOperations,
  CustomOperationCommand,
  CustomOperationCommandImplementation,
  CustomOperationCommandMethod,
  CustomOperationCommandTransport,
  FunctionDefinitionView,
  RouteCommand,
} from '@generated/openapi/models'
import {
  ApiParameterCommandLocation as ParameterLocations,
  CustomOperationCommandImplementation as Implementations,
  CustomOperationCommandMethod as Methods,
  CustomOperationCommandTransport as Transports,
} from '@generated/openapi/models'

import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { Disclosure } from '@/components/composed/disclosure/disclosure'
import { CheckboxField } from '@/components/composed/checkbox-field/checkbox-field'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Textarea } from '@platform/ui/components/generated/shadcn/textarea'

type Route = NonNullable<RouteCommand>
type Operation = NonNullable<Route['customOperations']>[number]
type Parameter = NonNullable<Operation['parameters']>[number]
type Body = NonNullable<ApiBodyCommand>
type Schema = NonNullable<ApiSchema>

const METHOD_VALUES = Object.values(Methods) as CustomOperationCommandMethod[]
const TRANSPORT_VALUES = Object.values(Transports) as CustomOperationCommandTransport[]
const IMPLEMENTATION_VALUES = Object.values(Implementations) as CustomOperationCommandImplementation[]
const LOCATION_VALUES = Object.values(ParameterLocations) as ApiParameterCommandLocation[]

export function CustomOperationEditor({ editable, operations, agentExposure, onChange, basePath, functions = [] }: Readonly<{
  editable: boolean
  operations: CustomOperationCommand[]
  agentExposure: AgentExposureCommandOperations
  onChange: (operations: CustomOperationCommand[], agentExposure: AgentExposureCommandOperations) => void
  basePath: string
  functions?: Array<NonNullable<FunctionDefinitionView>>
}>) {
  const add = () => onChange([...operations, createOperation(operations.length, basePath)], agentExposure)
  const update = (index: number, changes: Partial<Operation>, exposure = agentExposure) => {
    const current = operations[index]
    const nextOperations = operations.map((item, itemIndex) => itemIndex === index ? { ...item, ...changes } : item)
    const nextExposure = { ...exposure }
    const currentExposure = current ? nextExposure[current.operationCode] : undefined
    if (current && changes.operationCode && changes.operationCode !== current.operationCode && currentExposure) {
      nextExposure[changes.operationCode] = currentExposure
      delete nextExposure[current.operationCode]
    }
    onChange(nextOperations, nextExposure)
  }
  const patch = (index: number, changes: Partial<Operation>) => update(index, changes)
  const remove = (index: number) => {
    const operation = operations[index]
    const nextExposure = { ...agentExposure }
    if (operation) delete nextExposure[operation.operationCode]
    onChange(operations.filter((_, itemIndex) => itemIndex !== index), nextExposure)
  }

  return (
    <section className="custom-operation-editor">
      <header className="resource-section-heading"><div><strong>自定义操作</strong><span>{operations.length} 个</span></div>{editable && <CatalogIconAction elementKey="studio.library.model.operation.create" onClick={add} />}</header>
      {operations.map((operation, index) => <OperationEditor agentExposure={agentExposure} editable={editable} functions={functions} index={index} key={`${operation.operationCode}:${index}`} onChange={(changes, nextExposure) => update(index, changes, nextExposure)} onDelete={() => remove(index)} operation={operation} />)}
      {!operations.length && <p className="feature-index-empty">未配置自定义操作</p>}
    </section>
  )
}

function OperationEditor({ editable, index, operation, agentExposure, onChange, onDelete, functions }: Readonly<{
  editable: boolean
  index: number
  operation: Operation
  agentExposure: AgentExposureCommandOperations
  onChange: (changes: Partial<Operation>, agentExposure: AgentExposureCommandOperations) => void
  onDelete: () => void
  functions: Array<NonNullable<FunctionDefinitionView>>
}>) {
  const patchParameter = (parameterIndex: number, changes: Partial<Parameter>) => onChange({ parameters: (operation.parameters ?? []).map((item, itemIndex) => itemIndex === parameterIndex ? { ...item, ...changes } : item) }, agentExposure)
  const removeParameter = (parameterIndex: number) => onChange({ parameters: (operation.parameters ?? []).filter((_, itemIndex) => itemIndex !== parameterIndex) }, agentExposure)
  const addParameter = () => onChange({ parameters: [...(operation.parameters ?? []), createParameter()] }, agentExposure)
  const setBody = (key: 'requestBody' | 'responseBody', body: Body | null) => onChange({ [key]: body } as Partial<Operation>, agentExposure)
  const change = (changes: Partial<Operation>) => {
    if (changes.transport) {
      const transport = changes.transport
      const nextExposure = { ...agentExposure }
      if (transport !== Transports.HTTP || operation.implementation !== Implementations.GENERATED) delete nextExposure[operation.operationCode]
      onChange({
        transport,
        method: transport === Transports.HTTP ? operation.method : Methods.GET,
        requestBody: transport === Transports.HTTP ? operation.requestBody : null,
        responseBody: operation.responseBody ? { ...operation.responseBody, contentType: transport === Transports.SSE ? 'text/event-stream' : 'application/json' } : operation.responseBody,
        responseEnvelope: transport === Transports.HTTP ? operation.responseEnvelope : false,
        storedFunctionCode: transport === Transports.HTTP ? operation.storedFunctionCode : null,
      }, nextExposure)
      return
    }
    if (changes.implementation && (changes.implementation !== Implementations.GENERATED || operation.transport !== Transports.HTTP)) {
      const nextExposure = { ...agentExposure }
      delete nextExposure[operation.operationCode]
      onChange({
        ...changes,
        ...(changes.implementation === Implementations.EXISTING_REST ? {
          transport: Transports.HTTP,
          method: operation.method,
          responseEnvelope: true,
          storedFunctionCode: null,
        } : {}),
      }, nextExposure)
      return
    }
    onChange(changes, agentExposure)
  }
  const canExpose = operation.implementation === Implementations.GENERATED && operation.transport === Transports.HTTP
  const exposure = agentExposure[operation.operationCode]
  const setExposure = (enabled: boolean) => {
    const next = { ...agentExposure }
    if (enabled) next[operation.operationCode] = next[operation.operationCode] ?? 'AUTO'
    else delete next[operation.operationCode]
    onChange({}, next)
  }

  return (
    <section className="custom-operation-item">
      <div className="custom-operation-heading"><Disclosure defaultOpen label={<><span>{index + 1}. {operation.name || '未命名操作'}</span><small>{operation.transport} · {operation.method} · {operation.path || '/'}</small></>}><div className="custom-operation-fields">
        <div className="metadata-form-grid">
          <label>操作名称<Input disabled={!editable} onChange={(event) => change({ name: event.target.value })} required value={operation.name} /></label>
          <label>内部标识<Input disabled={!editable} onChange={(event) => change({ operationCode: event.target.value })} required value={operation.operationCode} /></label>
          <label>路由路径<Input disabled={!editable} onChange={(event) => change({ path: event.target.value })} required value={operation.path} /></label>
          <label>HTTP 方法<SelectField ariaLabel="HTTP 方法" disabled={!editable || operation.transport !== Transports.HTTP} onChange={(value) => change({ method: value as CustomOperationCommandMethod })} options={METHOD_VALUES.map((value) => ({ value, label: value }))} value={operation.method} /></label>
          <label>传输类型<SelectField ariaLabel="传输类型" disabled={!editable} onChange={(value) => change({ transport: value as CustomOperationCommandTransport })} options={TRANSPORT_VALUES.map((value) => ({ value, label: value }))} value={operation.transport ?? Transports.HTTP} /></label>
          <label>实现来源<SelectField ariaLabel="实现来源" disabled={!editable} onChange={(value) => change({ implementation: value as CustomOperationCommandImplementation })} options={IMPLEMENTATION_VALUES.map((value) => ({ value, label: value }))} value={operation.implementation ?? Implementations.GENERATED} /></label>
          <label className="field-advanced-wide">说明<Input disabled={!editable} onChange={(event) => change({ description: event.target.value || null })} value={operation.description ?? ''} /></label>
          <label className="field-advanced-wide">Studio 函数<SelectField ariaLabel="Studio 函数" disabled={!editable || operation.implementation !== Implementations.GENERATED} onChange={(value) => change({ storedFunctionCode: value || null })} options={[{ value: '', label: '不绑定函数' }, ...functions.map((item) => ({ value: item.functionCode, label: `${item.functionCode} · ${item.name}` }))]} value={operation.storedFunctionCode ?? ''} /></label>
        </div>
        <CheckboxField checked={operation.authenticated ?? false} disabled={!editable} label="需要认证" onChange={(checked) => change({ authenticated: checked, callContext: checked ? operation.callContext : false })} />
        {operation.authenticated && <div className="metadata-form-grid"><label>权限标识<Input disabled={!editable} onChange={(event) => change({ permission: event.target.value || null })} value={operation.permission ?? ''} /></label><CheckboxField checked={operation.callContext ?? false} disabled={!editable} label="传递调用上下文" onChange={(checked) => change({ callContext: checked })} /></div>}
        <ParameterEditor editable={editable} onAdd={addParameter} onChange={patchParameter} onDelete={removeParameter} parameters={operation.parameters ?? []} />
        <BodyEditor body={operation.requestBody} editable={editable} label="请求体" onChange={(body) => setBody('requestBody', body)} />
        <BodyEditor body={operation.responseBody} editable={editable} label="响应体" onChange={(body) => setBody('responseBody', body)} />
        <div className="custom-operation-agent"><CheckboxField checked={Boolean(exposure)} disabled={!editable || !canExpose} label="暴露给 Agent" onChange={setExposure} />{exposure && <SelectField ariaLabel="自定义操作 Agent 确认策略" disabled={!editable} onChange={(value) => onChange({}, { ...agentExposure, [operation.operationCode]: value as 'AUTO' | 'REQUIRED' })} options={[{ value: 'AUTO', label: '自动执行' }, { value: 'REQUIRED', label: '执行前确认' }]} value={exposure} />}</div>
      </div></Disclosure>{editable && <CatalogIconAction elementKey="studio.library.model.operation.delete" onClick={onDelete} variant="destructive" />}</div>
    </section>
  )
}

function ParameterEditor({ editable, parameters, onAdd, onChange, onDelete }: Readonly<{
  editable: boolean
  parameters: ApiParameterCommand[]
  onAdd: () => void
  onChange: (index: number, changes: Partial<ApiParameterCommand>) => void
  onDelete: (index: number) => void
}>) {
  return <section className="custom-operation-subsection"><header className="resource-section-heading"><strong>参数</strong>{editable && <CatalogIconAction elementKey="studio.library.model.operation.parameter.create" onClick={onAdd} />}</header>{parameters.map((parameter, index) => <div className="custom-operation-parameter" key={`${parameter.name}:${index}`}><Input aria-label="操作参数名" disabled={!editable} onChange={(event) => onChange(index, { name: event.target.value })} value={parameter.name} /><SelectField ariaLabel="操作参数位置" disabled={!editable} onChange={(value) => onChange(index, { location: value as ApiParameterCommandLocation })} options={LOCATION_VALUES.map((value) => ({ value, label: value }))} value={parameter.location} /><Input aria-label="操作参数描述" disabled={!editable} onChange={(event) => onChange(index, { description: event.target.value || null })} value={parameter.description ?? ''} /><SchemaInput disabled={!editable} label="参数 Schema" onChange={(schema) => onChange(index, { schema })} value={parameter.schema ?? { type: 'string' }} />{editable && <CatalogIconAction elementKey="studio.library.model.operation.parameter.delete" onClick={() => onDelete(index)} variant="destructive" />}</div>)}{!parameters.length && <p className="feature-index-empty">无参数</p>}</section>
}

function BodyEditor({ editable, body, label, onChange }: Readonly<{ editable: boolean; body: ApiBodyCommand | undefined; label: string; onChange: (body: Body | null) => void }>) {
  return <section className="custom-operation-subsection"><header className="resource-section-heading"><strong>{label}</strong><CheckboxField checked={Boolean(body)} disabled={!editable} label="启用" onChange={(checked) => onChange(checked ? createBody() : null)} /></header>{body && <div className="metadata-form-grid"><label>Content-Type<Input disabled={!editable} onChange={(event) => onChange({ ...body, contentType: event.target.value })} value={body.contentType ?? ''} /></label><CheckboxField checked={body.required ?? false} disabled={!editable} label="必填" onChange={(checked) => onChange({ ...body, required: checked })} /><SchemaInput className="field-advanced-wide" disabled={!editable} label={`${label} Schema`} onChange={(schema) => onChange({ ...body, schema })} value={body.schema ?? { type: 'object' }} /></div>}</section>
}

function SchemaInput({ className, disabled, label, value, onChange }: Readonly<{ className?: string; disabled: boolean; label: string; value: ApiSchema; onChange: (schema: ApiSchema) => void }>) {
  const [text, setText] = useState(() => JSON.stringify(value ?? { type: 'object' }, null, 2))
  return <label className={className}>{label}<Textarea disabled={disabled} onChange={(event) => { setText(event.target.value); try { onChange(JSON.parse(event.target.value) as Schema) } catch { /* wait for valid JSON */ } }} value={text} /></label>
}

function createOperation(index: number, basePath: string): CustomOperationCommand {
  const code = `operation${index + 1}`
  return { operationCode: code, name: `新操作 ${index + 1}`, description: null, path: `${basePath || ''}/${code}`, method: Methods.GET, transport: Transports.HTTP, implementation: Implementations.GENERATED, authenticated: true, permission: null, callContext: false, parameters: [], requestBody: null, responseBody: createBody(), responseEnvelope: true }
}

function createParameter(): ApiParameterCommand {
  return { name: 'value', location: ParameterLocations.QUERY, required: false, description: null, schema: { type: 'string' } }
}

function createBody(): Body {
  return { contentType: 'application/json', required: false, description: null, schema: { type: 'object' } }
}
