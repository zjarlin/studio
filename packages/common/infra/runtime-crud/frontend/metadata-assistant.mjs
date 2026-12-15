import { z } from 'zod'
import {
  RENDER_TYPES, RULE_TRIGGERS, SEARCH_OPERATORS, STORAGE_TYPES, addColumn, definitionProblems,
  normalizeDefinition, permissionEnabledOf, requiredRuleOf, setDefaultTrueFlag, setDocumentId,
  setFlag, setOptionalText, setRequired, setRequiredMessage, setRequiredTrigger
} from './metadata-editor.mjs'

export const PERMISSION_KEYS = ['read', 'create', 'update', 'delete']
const identifier = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
  .refine(value => !['__proto__', 'constructor', 'prototype'].includes(value))
const label = z.string().trim().min(1).max(256)
const menu = z.strictObject({
  name: label, path: z.string().max(128), parentPath: z.string().max(256).nullable(),
  icon: z.string().max(128), sort: z.int(), visible: z.boolean()
}).partial()
const field = z.strictObject({
  prop: identifier,
  label: label.optional(),
  type: z.enum(RENDER_TYPES).optional(),
  storage: z.strictObject({ column: identifier.optional(), type: z.enum(STORAGE_TYPES).optional() }).optional(),
  width: z.int().min(0).max(4096).optional(),
  span: z.int().min(1).max(24).optional(),
  search: z.boolean().optional(),
  searchOperator: z.enum(SEARCH_OPERATORS).optional(),
  visible: z.boolean().optional(),
  addDisplay: z.boolean().optional(),
  editDisplay: z.boolean().optional(),
  required: z.boolean().optional(),
  requiredMessage: label.optional(),
  requiredTrigger: z.enum(RULE_TRIGGERS).optional()
})

// 对话只接受表单字段，不允许提交任意 Avue 配置、脚本、请求路径或权限字符串。
const schema = z.strictObject({
  code: identifier,
  table: identifier.optional(),
  id: identifier.optional(),
  tenantColumn: identifier.nullable().optional(),
  title: label.optional(),
  menu: menu.optional(),
  permissions: z.strictObject(Object.fromEntries(PERMISSION_KEYS.map(key => [key, z.boolean().optional()]))).optional(),
  fields: z.array(field).min(1).max(512).optional()
})

export const metadataParameters = z.toJSONSchema(schema, { target: 'draft-7' })
export const metadataPrompt = [
  '你正在协助编辑当前资源的表单。用户要求填写或修改时，调用 fill_metadata 一次提交全部变更，不让用户复制 JSON。',
  'code 必须等于当前资源编码。fields 按 prop 合并，省略的字段和设置保留。默认只改显示名称 label，不根据中文名重命名 prop。',
  '新表单编码为空时填写用户指定的资源编码，需提供真实表名、主键和字段映射。新增字段需 label，物理列名不同需 storage.column。不知道映射时先询问，不能虚构。',
  '仅在明确要求时修改权限、租户列或存储映射。权限是操作开关，不授予角色。结果只写入未保存草稿，列出改动并提醒用户核对后保存。'
].join('\n')

// 高级 JSON 允许把自定义配置对象写进 label 等键；只取标量。
function scalars(source, keys) {
  return Object.fromEntries(keys.filter(key => ['string', 'number', 'boolean'].includes(typeof source?.[key]))
    .map(key => [key, source[key]]))
}

/** 只投影表单描述，不把业务行、字典内容、请求配置或高级 JSON 送入会话。 */
export function metadataContext(doc) {
  const fields = Array.isArray(doc.option?.column) ? doc.option.column : []
  const context = {
    ...scalars(doc, ['code', 'table', 'id', 'tenantColumn']), ...scalars(doc.option, ['title']),
    fields: fields.filter(Boolean).map(column => ({
      ...scalars(column, ['prop', 'label', 'type', 'width', 'span', 'searchOperator']),
      storage: scalars(column.storage, ['column', 'type']), search: column.search === true,
      visible: column.hide !== true, addDisplay: column.addDisplay !== false, editDisplay: column.editDisplay !== false,
      required: requiredRuleOf(column).enabled
    }))
  }
  if (doc.menu) {
    context.menu = scalars(doc.menu, Object.keys(menu.shape))
  }
  // 列表接口给的是当前用户授权布尔值，不能当成登记的权限点。
  if (doc.permissions && typeof doc.permissions.read !== 'boolean') {
    context.permissions = Object.fromEntries(PERMISSION_KEYS.map(key => [key, permissionEnabledOf(doc.permissions, key)]))
  }
  return context
}

function applyField(column, patch) {
  for (const key of ['label', 'type', 'width', 'span']) {
    if (patch[key] !== undefined) {
      column[key] = patch[key]
    }
  }
  Object.assign(column.storage, patch.storage)
  if (patch.visible !== undefined) {
    setFlag(column, 'hide', !patch.visible)
  }
  if (patch.search !== undefined) {
    setFlag(column, 'search', patch.search)
  }
  if (patch.searchOperator !== undefined) {
    setOptionalText(column, 'searchOperator', patch.searchOperator)
  }
  for (const key of ['addDisplay', 'editDisplay']) {
    if (patch[key] !== undefined) {
      setDefaultTrueFlag(column, key, patch[key])
    }
  }
  if (patch.required !== undefined || patch.requiredMessage || patch.requiredTrigger) {
    setRequired(column, patch.required ?? true)
    if (patch.requiredMessage) {
      setRequiredMessage(column, patch.requiredMessage)
    }
    if (patch.requiredTrigger) {
      setRequiredTrigger(column, patch.requiredTrigger)
    }
  }
}

/** 在独立副本上合并并校验，全部通过后再由编辑器一次性替换。 */
export function prepareMetadataDraft(text, args, creating = false) {
  const result = schema.safeParse(args)
  if (!result.success) {
    throw new Error(result.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('; '))
  }
  const patch = result.data
  const doc = normalizeDefinition(JSON.parse(text))
  if (creating && !doc.code) doc.code = patch.code
  if (doc.code !== patch.code) {
    throw new Error('资源编码不匹配')
  }
  if (patch.table !== undefined) {
    doc.table = patch.table
  }
  if (patch.id !== undefined && patch.id !== doc.id) {
    setDocumentId(doc, patch.id)
  }
  if (patch.tenantColumn !== undefined) {
    setOptionalText(doc, 'tenantColumn', patch.tenantColumn)
  }
  if (patch.title !== undefined) {
    doc.option.title = patch.title
  }
  Object.assign(doc.menu, patch.menu)
  const columns = doc.option.column
  const seen = new Set()
  for (const change of patch.fields ?? []) {
    if (seen.has(change.prop)) {
      throw new Error(`重复字段：${change.prop}`)
    }
    seen.add(change.prop)
    let column = columns.find(item => item.prop === change.prop)
    if (!column) {
      if (!change.label) {
        throw new Error(`新增字段缺少显示名称：${change.prop}`)
      }
      column = addColumn(doc)
      column.prop = change.prop
    }
    applyField(column, change)
  }
  const errors = definitionProblems(doc, patch.code).filter(problem => problem.severity === 'error')
  if (errors.length) {
    throw new Error(errors.map(problem => `${problem.code} ${problem.value ?? ''}`).join('; '))
  }
  return { doc, permissions: patch.permissions ?? {}, fields: seen.size }
}
