<template>
  <ContentWrap
    v-meta:id="'infra-metadata-api-docs'"
    v-meta="{ page: true, name: 'API 文档', path: '/infra/metadata/api-docs', parent: '/infra', group: '基础设施', componentName: 'InfraMetadataApiDocs' }" :body-style="{ padding: '0px' }" class="!mb-0">
    <div class="api-docs-toolbar">
      <div class="api-docs-toolbar-left">
        <el-input
          v-model="filter"
          class="!w-280px"
          clearable
          placeholder="按路径、方法或说明过滤"
          size="small"
        />
        <span class="api-docs-tip">
          点击接口行展开详情；关联模型默认收起，点行首箭头展开；多形态请求体按变体分组，点标题切换
        </span>
      </div>
      <div class="api-docs-actions">
        <span class="api-docs-count">{{ visibleOperations.length }} 个接口</span>
        <el-button size="small" @click="loadDocument">
          <Icon class="mr-5px" icon="ep:refresh" />刷新
        </el-button>
        <el-button :disabled="!apiDocument" size="small" @click="openRaw">
          <Icon class="mr-5px" icon="ep:document" />查看原始 JSON
        </el-button>
      </div>
    </div>

    <div v-loading="loading" class="api-docs-body">
      <el-empty v-if="!loading && error" :description="error" />
      <el-empty v-else-if="!loading && !visibleOperations.length" description="没有匹配的接口" />
      <el-collapse v-else v-model="activeTags">
        <el-collapse-item
          v-for="group in groupedOperations"
          :key="group.tag"
          :name="group.tag"
          :title="`${group.tag}（${group.operations.length}）`"
        >
          <div
            v-for="operation in group.operations"
            :key="operation.key"
            v-memo="[
              expanded[operation.key],
              details[operation.key],
              rawOpen[operation.key],
              fieldExpanded[operation.key]
            ]"
            class="api-docs-operation"
          >
            <div class="api-docs-operation-head" @click="toggleOperation(operation)">
              <span class="api-docs-caret">{{
                expanded[operation.key] ? '▾' : '▸'
              }}</span>
              <span :class="['api-docs-method', `is-${operation.method.toLowerCase()}`]">
                {{ operation.method }}
              </span>
              <code class="api-docs-path">{{ operation.path }}</code>
              <span class="api-docs-summary">{{ operation.summary }}</span>
              <span v-for="badge in operation.badges" :key="badge" class="api-docs-badge">
                {{ badge }}
              </span>
            </div>
            <div v-if="operation.description" class="api-docs-description">
              {{ operation.description }}
            </div>
            <el-tag v-if="operation.permission" class="mt-5px" size="small" type="info">
              {{ operation.permission }}
            </el-tag>

            <div v-if="expanded[operation.key] && details[operation.key]" class="api-docs-detail">
              <section v-if="details[operation.key].parameters.length" class="api-docs-section">
                <div class="api-docs-section-title">
                  请求参数
                  <span class="api-docs-section-meta">
                    {{ details[operation.key].parameters.length }} 项
                  </span>
                </div>
                <div class="api-docs-table">
                  <div class="api-docs-tr api-docs-tr--head api-docs-tr--param">
                    <span>参数名</span><span>位置</span><span>类型</span><span>必填</span><span>说明</span>
                  </div>
                  <div
                    v-for="parameter in details[operation.key].parameters"
                    :key="parameter.key"
                    class="api-docs-tr api-docs-tr--param"
                  >
                    <span><code>{{ parameter.name }}</code></span>
                    <span>{{ parameter.location }}</span>
                    <span class="api-docs-type">{{ parameter.type }}</span>
                    <span :class="{ 'is-required': parameter.required }">
                      {{ parameter.required ? '是' : '否' }}
                    </span>
                    <span class="api-docs-field-desc">
                      {{ parameter.description }}
                      <em v-if="parameter.enumText">可选值：{{ parameter.enumText }}</em>
                    </span>
                  </div>
                </div>
              </section>

              <section
                v-for="section in details[operation.key].sections"
                :key="section.key"
                class="api-docs-section"
              >
                <div
                  :class="['api-docs-section-title', { 'is-clickable': section.collapsible }]"
                  @click="
                    section.collapsible &&
                      toggleSection(details[operation.key].operationKey, section.key)
                  "
                >
                  <span v-if="section.collapsible" class="api-docs-caret">{{
                    isSectionExpanded(details[operation.key].operationKey, section.key)
                      ? '▾'
                      : '▸'
                  }}</span>
                  {{ section.title }}
                  <span v-if="section.variant" class="api-docs-variant">{{ section.variant }}</span>
                  <span class="api-docs-section-meta">{{ section.meta }}</span>
                  <span v-for="badge in section.badges" :key="badge" class="api-docs-badge">
                    {{ badge }}
                  </span>
                </div>
                <template
                  v-if="
                    !section.collapsible ||
                    isSectionExpanded(details[operation.key].operationKey, section.key)
                  "
                >
                  <div v-if="section.description" class="api-docs-section-desc">
                    {{ section.description }}
                  </div>
                  <div v-if="section.binary" class="api-docs-hint">
                    二进制 / 流式内容，没有结构化字段，请按 Content-Type 处理。
                  </div>
                  <div v-else-if="section.fields.length" class="api-docs-table">
                    <div class="api-docs-tr api-docs-tr--head api-docs-tr--field">
                      <span>字段</span><span>类型</span><span>必填</span><span>说明</span>
                    </div>
                    <div
                      v-for="field in visibleFields(details[operation.key].operationKey, section.fields)"
                      :key="field.key"
                      class="api-docs-tr api-docs-tr--field"
                    >
                      <span :style="{ paddingLeft: `${8 + field.depth * 16}px` }">
                        <span v-if="field.depth" class="api-docs-field-branch">└</span>
                        <button
                          v-if="field.expandable"
                          type="button"
                          class="api-docs-expand"
                          :class="{
                            'is-open': isFieldExpanded(
                              details[operation.key].operationKey,
                              field.key
                            )
                          }"
                          :title="`${field.childCount} 个字段，点击展开或收起`"
                          @click.stop="
                            toggleField(details[operation.key].operationKey, field.key)
                          "
                        >
                          {{
                            isFieldExpanded(details[operation.key].operationKey, field.key)
                              ? '▾'
                              : '▸'
                          }}
                          {{ field.childCount }}
                        </button>
                        <code>{{ field.name }}</code>
                        <span v-if="field.cyclic" class="api-docs-cyclic">递归</span>
                      </span>
                      <span class="api-docs-type">{{ field.type }}</span>
                      <span :class="{ 'is-required': field.required }">
                        {{ field.required ? '是' : '否' }}
                      </span>
                      <span class="api-docs-field-desc">
                        {{ field.description }}
                        <em v-if="field.enumText">可选值：{{ field.enumText }}</em>
                        <em v-if="field.note" class="api-docs-note">{{ field.note }}</em>
                        <em v-if="field.hint" class="api-docs-hint-inline">{{ field.hint }}</em>
                      </span>
                    </div>
                  </div>
                  <div v-else class="api-docs-hint">该结构未声明具体字段。</div>
                  <div v-if="section.truncated" class="api-docs-hint">
                    结构过大或层级过深，已省略部分字段，完整内容请查看接口定义。
                  </div>
                </template>
                <div v-else class="api-docs-hint api-docs-hint--toggle">
                  {{ section.variantHint }}
                </div>
              </section>

              <div
                v-if="
                  !details[operation.key].parameters.length &&
                  !details[operation.key].sections.length
                "
                class="api-docs-hint"
              >
                该接口未声明参数、请求体或响应结构。
              </div>
              <div class="api-docs-detail-foot">
                <el-button link size="small" @click.stop="toggleRaw(operation.key)">
                  {{ rawOpen[operation.key] ? '收起接口定义' : '查看接口定义' }}
                </el-button>
              </div>
              <pre v-if="rawOpen[operation.key]" class="api-docs-raw">{{
                details[operation.key].raw
              }}</pre>
            </div>
          </div>
        </el-collapse-item>
      </el-collapse>
    </div>
  </ContentWrap>
</template>
<script lang="ts" setup>
import { computed, onMounted, ref, shallowRef } from 'vue'
import { STUDIO_OPENAPI_PATH } from '../../../../api/studioMetadata'
import { getAccessToken } from '@/utils/auth'

defineOptions({ name: 'InfraMetadataApiDocs' })

const message = useMessage()

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete']
const MAX_FIELDS = 400
const MAX_DEPTH = 8
const MAX_REF_DEPTH = 12
const GENERATED_MARKER = '_generated_entity_'

interface LowcodeReference {
  targetModelCode?: string
  propertyName?: string
}

interface SchemaNode {
  $ref?: string
  type?: string | string[]
  format?: string
  title?: string
  description?: string
  enum?: unknown[]
  items?: SchemaNode
  properties?: Record<string, SchemaNode>
  required?: string[]
  additionalProperties?: boolean | SchemaNode
  allOf?: SchemaNode[]
  oneOf?: SchemaNode[]
  anyOf?: SchemaNode[]
  'x-lowcode-reference'?: LowcodeReference
  /** 由前端依据 x-lowcode-reference 补出的目标模型编码，仅用于界面溯源提示。 */
  'x-reference-inferred'?: string
  /** oneOf [X, null] 折叠成可空引用后打上的标记，用于让关联子树默认收起。 */
  'x-nullable-union'?: boolean
}

interface OpenApiParameter {
  name: string
  in: string
  required?: boolean
  description?: string
  schema?: SchemaNode
}

interface OpenApiMediaType {
  schema?: SchemaNode
}

interface OpenApiOperation {
  summary?: string
  description?: string
  tags?: string[]
  'x-permission'?: string
  parameters?: OpenApiParameter[]
  requestBody?: {
    description?: string
    required?: boolean
    content?: Record<string, OpenApiMediaType>
  }
  responses?: Record<
    string,
    { description?: string; content?: Record<string, OpenApiMediaType> }
  >
}

interface OpenApiDocument {
  paths?: Record<
    string,
    Record<string, OpenApiOperation> & { parameters?: OpenApiParameter[] }
  >
  components?: { schemas?: Record<string, SchemaNode> }
}

interface OperationRow {
  key: string
  method: string
  path: string
  summary: string
  description: string
  permission: string
  tags: string[]
  badges: string[]
  operation: OpenApiOperation
  pathParameters: OpenApiParameter[]
}

interface ParameterRow {
  key: string
  name: string
  location: string
  type: string
  required: boolean
  description: string
  enumText: string
}

interface FieldRow {
  key: string
  name: string
  depth: number
  type: string
  required: boolean
  description: string
  enumText: string
  cyclic: boolean
  note: string
  hint: string
  /** 关联推断的子树默认收起，点击行首按钮才展开。 */
  expandable: boolean
  childCount: number
  children: FieldRow[]
}

interface SchemaSection {
  key: string
  title: string
  meta: string
  badges: string[]
  description: string
  binary: boolean
  fields: FieldRow[]
  truncated: boolean
  /** oneOf 多变体时的变体名，如「新增 · SystemDeptCreateRequest（1/2）」。 */
  variant: string
  /** 首个变体直接展开，其余默认收起，点标题切换。 */
  collapsible: boolean
  variantHint: string
}

interface OperationDetail {
  operationKey: string
  parameters: ParameterRow[]
  sections: SchemaSection[]
  raw: string
}

interface FieldBudget {
  count: number
  truncated: boolean
}

const loading = ref(false)
const error = ref('')
const filter = ref('')
// 文档有上千个接口、1MB+，只需整体替换，不能让 Vue 递归代理整棵 schema 树。
const apiDocument = shallowRef<OpenApiDocument>()
const activeTags = ref<string[]>([])
const expanded = ref<Record<string, boolean>>({})
const rawOpen = ref<Record<string, boolean>>({})
const details = shallowRef<Record<string, OperationDetail>>({})
// 按接口分组，切换某个字段只让该接口行失效 v-memo，不影响上千行列表。
const fieldExpanded = ref<Record<string, Record<string, boolean>>>({})

const rawSchemas = computed<Record<string, SchemaNode>>(
  () => apiDocument.value?.components?.schemas ?? {}
)

const refNameOf = (reference: string): string => reference.split('/').pop() ?? reference

/** 生成实体 schema 名很长，只保留类名部分，表格里才读得下。 */
const schemaShortName = (name: string): string => {
  const index = name.lastIndexOf(GENERATED_MARKER)
  return index >= 0 ? name.slice(index + GENERATED_MARKER.length) : name
}

const enumTextOf = (values?: unknown[]): string =>
  values?.length
    ? values.map((value) => (value === null ? 'null' : String(value))).join(' / ')
    : ''

const isArrayType = (node: SchemaNode): boolean =>
  node.type === 'array' || (Array.isArray(node.type) && node.type.includes('array'))

/** modelCode（iotSceneRule）→ components.schemas 里的实体名；短名与生成实体重名时取后者。 */
const modelSchemaIndex = computed<Record<string, string>>(() => {
  const schemas = rawSchemas.value
  const index: Record<string, string> = {}
  for (const [name, schema] of Object.entries(schemas)) {
    const properties = schema.properties
    if (!properties || !Object.keys(properties).length) {
      continue
    }
    const shortName = schemaShortName(name)
    if (!shortName) {
      continue
    }
    const code = shortName.charAt(0).toLowerCase() + shortName.slice(1)
    const current = index[code]
    if (!current) {
      index[code] = name
      continue
    }
    const generated = name.includes(GENERATED_MARKER)
    const currentGenerated = current.includes(GENERATED_MARKER)
    if (
      (generated && !currentGenerated) ||
      (generated === currentGenerated &&
        Object.keys(properties).length >
          Object.keys(schemas[current]?.properties ?? {}).length)
    ) {
      index[code] = name
    }
  }
  return index
})

/**
 * 平台把关联属性导成 array<object> / object，元素结构只留在 companion Ids 字段的
 * x-lowcode-reference 里（如 sceneRuleIds → targetModelCode=iotSceneRule,
 * propertyName=sceneRules）。这里按标注补出 $ref，使字段树能继续下钻到目标实体。
 * 只复制被改动的 schema，"查看接口定义" 仍展示服务端原始 JSON。
 */
const schemaMap = computed<Record<string, SchemaNode>>(() => {
  const schemas = rawSchemas.value
  const modelIndex = modelSchemaIndex.value
  const enhanced: Record<string, SchemaNode> = {}
  for (const [name, schema] of Object.entries(schemas)) {
    const properties = schema.properties
    if (!properties) {
      enhanced[name] = schema
      continue
    }
    const targets = new Map<string, { schemaName: string; modelCode: string }>()
    for (const field of Object.values(properties)) {
      const reference = field['x-lowcode-reference']
      const modelCode = reference?.targetModelCode
      const propertyName = reference?.propertyName
      if (!modelCode || !propertyName || !properties[propertyName]) {
        continue
      }
      const schemaName = modelIndex[modelCode]
      if (schemaName) {
        targets.set(propertyName, { schemaName, modelCode })
      }
    }
    if (!targets.size) {
      enhanced[name] = schema
      continue
    }
    const nextProperties = { ...properties }
    for (const [fieldName, target] of targets) {
      const field = nextProperties[fieldName]
      if (!field || field.$ref) {
        continue
      }
      const reference = `#/components/schemas/${target.schemaName}`
      if (isArrayType(field)) {
        const items = field.items
        if (!items || items.$ref || items.properties || items.additionalProperties) {
          continue
        }
        const itemType = Array.isArray(items.type)
          ? items.type.find((value) => value !== 'null')
          : items.type
        if (itemType !== 'object') {
          continue
        }
        nextProperties[fieldName] = {
          ...field,
          items: { ...items, $ref: reference },
          'x-reference-inferred': target.modelCode
        }
      } else {
        const type = Array.isArray(field.type)
          ? field.type.find((value) => value !== 'null')
          : field.type
        if (type !== 'object' || field.properties || field.additionalProperties) {
          continue
        }
        nextProperties[fieldName] = {
          ...field,
          $ref: reference,
          'x-reference-inferred': target.modelCode
        }
      }
    }
    enhanced[name] = { ...schema, properties: nextProperties }
  }
  return enhanced
})

const isNullSchema = (node: SchemaNode): boolean =>
  node.type === 'null' ||
  (Array.isArray(node.type) && node.type.length === 1 && node.type[0] === 'null')

/** 取出 oneOf / anyOf 的结构变体，并把纯 null 分支单独记为可空标记。 */
const unionVariants = (node: SchemaNode): { variants: SchemaNode[]; nullable: boolean } => {
  const source = node.oneOf?.length ? node.oneOf : node.anyOf?.length ? node.anyOf : []
  if (!source.length) {
    return { variants: [], nullable: false }
  }
  return {
    variants: source.filter((variant) => !isNullSchema(variant)),
    nullable: source.some(isNullSchema)
  }
}

const withNullable = (node: SchemaNode): SchemaNode => {
  const types = Array.isArray(node.type) ? node.type : node.type ? [node.type] : []
  return { ...node, type: types.includes('null') ? types : [...types, 'null'] }
}

/**
 * OpenAPI 3.1 把可空引用写成 oneOf: [{$ref}, {type:'null'}]。折叠成单个带可空
 * 标记的 $ref，既能正确显示「X | null」，也能继续下钻到 X 的字段。
 * 真正的多变体联合（如 upsert 的 Create/Update）保持原样，交由 buildDetail 拆分组。
 */
const normalizeNullable = (node: SchemaNode): SchemaNode => {
  const { variants, nullable } = unionVariants(node)
  if (!variants.length || variants.length > 1) {
    return node
  }
  const base = withNullable(variants[0])
  return {
    ...base,
    description: node.description || base.description,
    'x-nullable-union': nullable
  }
}

const typeTextOf = (node?: SchemaNode): string => {
  if (!node) {
    return 'any'
  }
  if (node.$ref) {
    const name = schemaShortName(refNameOf(node.$ref))
    const nullable = Array.isArray(node.type) && node.type.includes('null')
    return nullable ? `${name} | null` : name
  }
  const variants = node.oneOf?.length ? node.oneOf : node.anyOf?.length ? node.anyOf : []
  if (variants.length) {
    return variants.map((variant) => typeTextOf(variant)).join(' | ')
  }
  if (node.allOf?.length) {
    return 'object'
  }
  const rawTypes = Array.isArray(node.type)
    ? node.type
    : node.type
      ? [node.type]
      : []
  const nullable = rawTypes.includes('null')
  const primary =
    rawTypes.find((value) => value !== 'null') ??
    (node.properties ? 'object' : node.enum?.length ? 'enum' : 'any')
  if (primary === 'any' && nullable) {
    return 'null'
  }
  let text = primary
  if (primary === 'array') {
    text = `array<${typeTextOf(node.items)}>`
  } else if (
    primary === 'object' &&
    node.additionalProperties &&
    typeof node.additionalProperties === 'object'
  ) {
    text = `map<string, ${typeTextOf(node.additionalProperties)}>`
  } else if (node.format) {
    text = `${text}(${node.format})`
  }
  return nullable ? `${text} | null` : text
}

interface ResolvedSchema {
  schema: SchemaNode
  refName: string
  cyclic: boolean
}

/** 解析 $ref，并合并 allOf（平台把 CommonResult 与具体 data 类型拼成 allOf）。 */
const resolve = (
  node: SchemaNode | undefined,
  seen: ReadonlySet<string>,
  depth = 0
): ResolvedSchema => {
  const empty: ResolvedSchema = { schema: {}, refName: '', cyclic: false }
  if (!node || depth > MAX_REF_DEPTH) {
    return empty
  }
  const source = normalizeNullable(node)
  if (!source.$ref) {
    return { schema: mergeAllOf(source, seen, depth), refName: '', cyclic: false }
  }
  const refName = refNameOf(source.$ref)
  const target = schemaMap.value[refName]
  if (!target) {
    return { schema: { type: 'any' }, refName, cyclic: false }
  }
  if (seen.has(refName)) {
    return {
      schema: { type: refName, description: source.description || target.description },
      refName,
      cyclic: true
    }
  }
  const nextSeen = new Set(seen)
  nextSeen.add(refName)
  const merged = mergeAllOf(target, nextSeen, depth + 1)
  return {
    schema: { ...merged, description: source.description || merged.description },
    refName,
    cyclic: false
  }
}

const mergeAllOf = (node: SchemaNode, seen: ReadonlySet<string>, depth: number): SchemaNode => {
  if (!node.allOf?.length) {
    return node
  }
  const properties: Record<string, SchemaNode> = {}
  const required = new Set<string>()
  let description = node.description || ''
  let type = node.type
  for (const part of node.allOf) {
    const resolved = resolve(part, seen, depth + 1).schema
    Object.assign(properties, resolved.properties ?? {})
    for (const name of resolved.required ?? []) {
      required.add(name)
    }
    if (!description) {
      description = resolved.description || ''
    }
    if (!type) {
      type = resolved.type
    }
  }
  // 后出现的 allOf 分支覆盖同名属性，这正是 data 被替换成具体实体/数组的方式。
  Object.assign(properties, node.properties ?? {})
  for (const name of node.required ?? []) {
    required.add(name)
  }
  const merged: SchemaNode = {
    ...node,
    type: type || 'object',
    properties,
    required: [...required],
    description
  }
  delete merged.allOf
  return merged
}

const mapValueProperties = (node: SchemaNode): Record<string, SchemaNode> | undefined =>
  node.additionalProperties && typeof node.additionalProperties === 'object'
    ? { '{key}': node.additionalProperties }
    : undefined

const visitProperties = (
  properties: Record<string, SchemaNode>,
  required: string[],
  depth: number,
  seen: ReadonlySet<string>,
  path: string,
  rows: FieldRow[],
  budget: FieldBudget
): void => {
  if (depth > MAX_DEPTH) {
    budget.truncated = true
    return
  }
  for (const [name, rawField] of Object.entries(properties)) {
    if (budget.count >= MAX_FIELDS) {
      budget.truncated = true
      return
    }
    const raw = normalizeNullable(rawField)
    const resolved = resolve(raw, seen)
    const schema = resolved.schema
    const isArray = isArrayType(schema)
    const nextSeen = new Set(seen)
    if (resolved.refName) {
      nextSeen.add(resolved.refName)
    }
    // 树形模型（菜单/部门等）的 children[].items 会指回自身，先判递归再决定是否下钻。
    const item = isArray ? resolve(schema.items, nextSeen) : undefined
    const cyclic = resolved.cyclic || Boolean(item?.cyclic)
    const typeText = typeTextOf(raw.$ref ? raw : schema)
    const inferred = raw['x-reference-inferred'] ?? ''
    const nullableUnion = raw['x-nullable-union'] === true
    const itemType = isArray
      ? Array.isArray(schema.items?.type)
        ? schema.items.type.find((value) => value !== 'null')
        : schema.items?.type
      : undefined
    const primaryType = Array.isArray(schema.type)
      ? schema.type.find((value) => value !== 'null')
      : schema.type
    // 平台对自由 JSON（triggers / actions / config 等）只导出了 object，没有 DTO 可引用。
    const opaqueArray =
      isArray &&
      itemType === 'object' &&
      !schema.items?.$ref &&
      !schema.items?.properties &&
      !schema.items?.additionalProperties
    const opaqueObject =
      !isArray && primaryType === 'object' && !schema.properties && !mapValueProperties(schema)
    const row: FieldRow = {
      key: `${path}/${name}`,
      name: isArray ? `${name}[]` : name,
      depth,
      type: cyclic ? `${typeText}（递归引用，已省略）` : typeText,
      required: required.includes(name),
      description: raw.description || schema.description || '',
      enumText: enumTextOf(schema.enum),
      cyclic,
      note: inferred
        ? `关联推断：内部结构取自 ${inferred}，OpenAPI 原文为 ${
            isArray ? 'array<object>' : 'object'
          }`
        : '',
      hint: inferred
        ? ''
        : opaqueArray
          ? '文档未声明数组元素结构（自由 JSON / 未导出 DTO），需参考业务 DTO 或实际响应'
          : opaqueObject
            ? '文档未声明对象内部结构'
            : '',
      expandable: false,
      childCount: 0,
      children: []
    }
    rows.push(row)
    budget.count++
    if (cyclic) {
      continue
    }
    let childProperties: Record<string, SchemaNode> | undefined
    let childRequired: string[] = []
    if (item) {
      if (item.refName) {
        nextSeen.add(item.refName)
      }
      childProperties = item.schema.properties ?? mapValueProperties(item.schema)
      childRequired = item.schema.required ?? []
    } else {
      childProperties = schema.properties ?? mapValueProperties(schema)
      childRequired = schema.required ?? []
    }
    if (!childProperties || !Object.keys(childProperties).length) {
      continue
    }
    if (inferred || nullableUnion) {
      // 关联对象默认收起：子树预计算后挂在行上，用独立预算，不占主表字段额度。
      const childBudget: FieldBudget = { count: 0, truncated: false }
      visitProperties(
        childProperties,
        childRequired,
        depth + 1,
        nextSeen,
        `${path}/${name}`,
        row.children,
        childBudget
      )
      row.expandable = row.children.length > 0
      row.childCount = row.children.length
      if (row.expandable) {
        if (inferred) {
          row.note = `关联推断：内部结构取自 ${inferred}（${row.childCount} 个字段），点击行首箭头展开`
        } else {
          row.hint = `可空关联对象（${row.childCount} 个字段），点击行首箭头展开`
        }
        if (childBudget.truncated) {
          row.hint = '子结构过大或层级过深，已省略部分字段'
        }
      }
    } else {
      visitProperties(
        childProperties,
        childRequired,
        depth + 1,
        nextSeen,
        `${path}/${name}`,
        rows,
        budget
      )
    }
  }
}

/** 把 schema 摊平成带层级的字段行；$ref / allOf / array / map / 递归都在这里收敛。 */
const collectFields = (root: SchemaNode | undefined, budget: FieldBudget): FieldRow[] => {
  const rows: FieldRow[] = []
  if (!root) {
    return rows
  }
  const source = normalizeNullable(root)
  const resolvedRoot = resolve(source, new Set<string>())
  const schema = resolvedRoot.schema
  const initialSeen = new Set<string>()
  if (source.$ref) {
    initialSeen.add(refNameOf(source.$ref))
  }
  if (isArrayType(schema)) {
    const item = resolve(schema.items, initialSeen)
    if (item.schema.properties || mapValueProperties(item.schema)) {
      if (item.refName) {
        initialSeen.add(item.refName)
      }
      visitProperties(
        item.schema.properties ?? mapValueProperties(item.schema)!,
        item.schema.required ?? [],
        0,
        initialSeen,
        'items',
        rows,
        budget
      )
    } else {
      rows.push({
        key: 'items',
        name: '[]',
        depth: 0,
        type: item.cyclic
          ? `${typeTextOf(schema.items ?? {})}（递归引用，已省略）`
          : typeTextOf(schema.items ?? {}),
        required: false,
        description: item.schema.description || '',
        enumText: enumTextOf(item.schema.enum),
        cyclic: item.cyclic,
        note: '',
        hint:
          !item.schema.properties &&
          !mapValueProperties(item.schema) &&
          typeTextOf(schema.items ?? {}).startsWith('object')
            ? '文档未声明数组元素结构（自由 JSON / 未导出 DTO）'
            : '',
        expandable: false,
        childCount: 0,
        children: []
      })
    }
    return rows
  }
  if (schema.properties || mapValueProperties(schema)) {
    visitProperties(
      schema.properties ?? mapValueProperties(schema)!,
      schema.required ?? [],
      0,
      initialSeen,
      'root',
      rows,
      budget
    )
    return rows
  }
  rows.push({
    key: 'value',
    name: '(返回值)',
    depth: 0,
    type: typeTextOf(source.$ref ? source : schema),
    required: false,
    description: source.description || schema.description || '',
    enumText: enumTextOf(schema.enum),
    cyclic: false,
    note: '',
    hint: '',
    expandable: false,
    childCount: 0,
    children: []
  })
  return rows
}

const isBinaryMedia = (contentType: string, schema?: SchemaNode): boolean => {
  if (contentType === 'multipart/form-data') {
    return false
  }
  return !contentType.includes('json') || schema?.format === 'binary'
}

/** 给字段 key 加上 section 前缀，避免请求体与响应体的同名路径共用展开状态。 */
const qualifyFieldKeys = (rows: FieldRow[], prefix: string): void => {
  for (const row of rows) {
    row.key = `${prefix}#${row.key}`
    qualifyFieldKeys(row.children, prefix)
  }
}

/**
 * 顶层 oneOf 多变体（典型是 upsert 的 CreateRequest / UpdateRequest 二选一）不能
 * 合并成一张表，否则字段归属会失真；拆成独立 section，由界面按变体分组展示。
 */
const splitUnionVariants = (node?: SchemaNode): SchemaNode[] | null => {
  if (!node) {
    return null
  }
  const { variants } = unionVariants(resolve(node, new Set<string>()).schema)
  return variants.length > 1 ? variants : null
}

const variantLabel = (variant: SchemaNode, index: number, total: number): string => {
  const name = variant.$ref
    ? schemaShortName(refNameOf(variant.$ref))
    : variant.title || ''
  const scene = /create|insert|add/i.test(name)
    ? '新增'
    : /update|modify|edit/i.test(name)
      ? '更新'
      : ''
  const ordinal = `（${index + 1}/${total}）`
  return name ? `${scene ? `${scene} · ` : ''}${name}${ordinal}` : `变体 ${ordinal}`
}

const buildSchemaSections = (
  baseKey: string,
  title: string,
  meta: string,
  badges: string[],
  description: string,
  contentType: string,
  schema: SchemaNode | undefined
): SchemaSection[] => {
  const variants = splitUnionVariants(schema)
  const targets = variants ?? [schema]
  return targets.map((target, index) => {
    const key = variants ? `${baseKey}#v${index}` : baseKey
    const budget: FieldBudget = { count: 0, truncated: false }
    const fields = collectFields(target, budget)
    qualifyFieldKeys(fields, key)
    const variant = variants && target ? variantLabel(target, index, targets.length) : ''
    return {
      key,
      title,
      meta,
      badges,
      description: variants
        ? [description, `该结构声明了 ${targets.length} 种可选形态（oneOf），按业务场景择一提交。`]
            .filter(Boolean)
            .join(' ')
        : description,
      binary: isBinaryMedia(contentType, target),
      fields,
      truncated: budget.truncated,
      variant,
      collapsible: Boolean(variants) && index > 0,
      variantHint: `点击标题展开 ${variant} 的 ${fields.length} 个字段`
    }
  })
}

const buildDetail = (row: OperationRow): OperationDetail => {
  const operation = row.operation
  const parameters: ParameterRow[] = [
    ...row.pathParameters,
    ...(operation.parameters ?? [])
  ].map((parameter, index) => ({
    key: `${parameter.in}-${parameter.name}-${index}`,
    name: parameter.name || '-',
    location: parameter.in || 'query',
    type: typeTextOf(parameter.schema),
    required: Boolean(parameter.required),
    description: parameter.description || '',
    enumText: enumTextOf(parameter.schema?.enum)
  }))

  const sections: SchemaSection[] = []
  for (const [contentType, media] of Object.entries(operation.requestBody?.content ?? {})) {
    sections.push(
      ...buildSchemaSections(
        `body-${contentType}`,
        '请求体',
        contentType,
        operation.requestBody?.required ? ['必填'] : [],
        operation.requestBody?.description || '',
        contentType,
        media.schema
      )
    )
  }
  for (const [status, response] of Object.entries(operation.responses ?? {})) {
    const contents = Object.entries(response.content ?? {})
    if (!contents.length) {
      sections.push({
        key: `response-${status}`,
        title: '响应结构',
        meta: `HTTP ${status}`,
        badges: [],
        description: response.description || '',
        binary: false,
        fields: [],
        truncated: false,
        variant: '',
        collapsible: false,
        variantHint: ''
      })
      continue
    }
    for (const [contentType, media] of contents) {
      sections.push(
        ...buildSchemaSections(
          `response-${status}-${contentType}`,
          '响应结构',
          `HTTP ${status} · ${contentType}`,
          [],
          response.description || '',
          contentType,
          media.schema
        )
      )
    }
  }

  return {
    operationKey: row.key,
    parameters,
    sections,
    raw: JSON.stringify(operation, null, 2)
  }
}

const operations = computed<OperationRow[]>(() => {
  const paths = apiDocument.value?.paths ?? {}
  const rows: OperationRow[] = []
  for (const [path, pathItem] of Object.entries(paths)) {
    const pathParameters = pathItem.parameters ?? []
    for (const [method, operation] of Object.entries(pathItem) as Array<[string, OpenApiOperation]>) {
      if (!HTTP_METHODS.includes(method.toLowerCase())) {
        continue
      }
      const parameterCount = pathParameters.length + (operation.parameters?.length ?? 0)
      const badges: string[] = []
      if (parameterCount) {
        badges.push(`${parameterCount} 参数`)
      }
      if (operation.requestBody?.content) {
        badges.push('请求体')
      }
      if (operation.responses) {
        badges.push('响应')
      }
      rows.push({
        key: `${method.toUpperCase()} ${path}`,
        method: method.toUpperCase(),
        path,
        summary: operation.summary || '',
        description: operation.description || '',
        permission: operation['x-permission'] || '',
        tags: operation.tags?.length ? operation.tags : ['未分组'],
        badges,
        operation,
        pathParameters
      })
    }
  }
  return rows.sort(
    (left, right) => left.path.localeCompare(right.path) || left.method.localeCompare(right.method)
  )
})

const visibleOperations = computed(() => {
  const keyword = filter.value.trim().toLowerCase()
  if (!keyword) {
    return operations.value
  }
  return operations.value.filter((row) =>
    `${row.method} ${row.path} ${row.summary} ${row.description}`.toLowerCase().includes(keyword)
  )
})

/** 按 OpenAPI tag 分组，便于按业务模块浏览接口。 */
const groupedOperations = computed(() => {
  const groups = new Map<string, OperationRow[]>()
  for (const row of visibleOperations.value) {
    const tag = row.tags[0] ?? '未分组'
    const rows = groups.get(tag) ?? []
    rows.push(row)
    groups.set(tag, rows)
  }
  return [...groups.entries()]
    .map(([tag, rows]) => ({ tag, operations: rows }))
    .sort((left, right) => left.tag.localeCompare(right.tag))
})

/** 详情只在首次展开时计算，避免上千个接口一次性解析整棵 schema 树。 */
const toggleOperation = (row: OperationRow) => {
  const key = row.key
  const willExpand = !expanded.value[key]
  expanded.value = { ...expanded.value, [key]: willExpand }
  if (willExpand && !details.value[key]) {
    details.value = { ...details.value, [key]: buildDetail(row) }
  }
  if (!willExpand) {
    rawOpen.value = { ...rawOpen.value, [key]: false }
  }
}

const toggleRaw = (key: string) => {
  rawOpen.value = { ...rawOpen.value, [key]: !rawOpen.value[key] }
}

/** 字段展开态按接口分组，切换某个字段只让该接口行失效 v-memo。 */
const isFieldExpanded = (operationKey: string, fieldKey: string): boolean =>
  Boolean(fieldExpanded.value[operationKey]?.[fieldKey])

const toggleField = (operationKey: string, fieldKey: string) => {
  const current = fieldExpanded.value[operationKey] ?? {}
  fieldExpanded.value = {
    ...fieldExpanded.value,
    [operationKey]: { ...current, [fieldKey]: !current[fieldKey] }
  }
}

/** oneOf 的非首个变体复用同一份按接口分组的展开态，key 用 section.key。 */
const isSectionExpanded = isFieldExpanded
const toggleSection = toggleField

/** 关联子树默认折叠，只把已点开的那几层摊平成当前可见行。 */
const visibleFields = (operationKey: string, fields: FieldRow[]): FieldRow[] => {
  const state = fieldExpanded.value[operationKey] ?? {}
  const rows: FieldRow[] = []
  const walk = (list: FieldRow[]) => {
    for (const row of list) {
      rows.push(row)
      if (row.expandable && state[row.key]) {
        walk(row.children)
      }
    }
  }
  walk(fields)
  return rows
}

const documentUrl = () => STUDIO_OPENAPI_PATH

/**
 * 文档端点在 Studio 协议边界内：开发环境放行全部请求，生产按宿主登录态校验，
 * 因此必须带上与其它 Studio 调用一致的 Bearer 令牌，否则生产只会拿到 403。
 */
const documentHeaders = (): Headers => {
  const headers = new Headers()
  const token = getAccessToken()
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  return headers
}

const loadDocument = async () => {
  loading.value = true
  error.value = ''
  try {
    const response = await fetch(documentUrl(), { headers: documentHeaders() })
    if (!response.ok) {
      throw new Error(`接口文档读取失败：HTTP ${response.status}`)
    }
    apiDocument.value = (await response.json()) as OpenApiDocument
    expanded.value = {}
    rawOpen.value = {}
    fieldExpanded.value = {}
    details.value = {}
    activeTags.value = groupedOperations.value.map((group) => group.tag)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '接口文档读取失败'
  } finally {
    loading.value = false
  }
}

/**
 * 直接打开文档地址不会携带 Authorization，生产会被 Studio 访问策略拒绝；
 * 先同步开窗口（避免弹窗拦截），再用带令牌的请求取回原文写入该窗口。
 */
const openRaw = async () => {
  const preview = window.open('', '_blank')
  if (!preview) {
    message.error('浏览器拦截了新窗口，请允许弹窗后重试')
    return
  }
  try {
    const response = await fetch(documentUrl(), { headers: documentHeaders() })
    if (!response.ok) {
      throw new Error(`接口文档读取失败：HTTP ${response.status}`)
    }
    const text = await response.text()
    preview.opener = null
    preview.document.title = 'OpenAPI 文档'
    const content = preview.document.createElement('pre')
    content.textContent = text
    const container = preview.document.body ?? preview.document.documentElement
    container.replaceChildren(content)
  } catch (cause) {
    preview.close()
    message.error(cause instanceof Error ? cause.message : '接口文档读取失败')
  }
}

onMounted(loadDocument)
</script>

<style scoped>
.api-docs-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.api-docs-toolbar-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.api-docs-tip {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.api-docs-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.api-docs-count {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.api-docs-body {
  min-height: 320px;
  padding: 8px 16px 16px;
}

.api-docs-operation {
  padding: 10px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.api-docs-operation:last-child {
  border-bottom: none;
}

.api-docs-operation-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  cursor: pointer;
}

.api-docs-operation-head:hover .api-docs-path {
  color: var(--el-color-primary);
}

.api-docs-caret {
  width: 14px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.api-docs-method {
  min-width: 56px;
  padding: 2px 6px;
  font-size: 11px;
  font-weight: 600;
  text-align: center;
  color: #fff;
  border-radius: 3px;
  background-color: var(--el-color-info);
}

.api-docs-method.is-get {
  background-color: var(--el-color-primary);
}

.api-docs-method.is-post {
  background-color: var(--el-color-success);
}

.api-docs-method.is-put,
.api-docs-method.is-patch {
  background-color: var(--el-color-warning);
}

.api-docs-method.is-delete {
  background-color: var(--el-color-danger);
}

.api-docs-path {
  font-family: var(--el-font-family-monospace, monospace);
  font-size: 12px;
  word-break: break-all;
}

.api-docs-summary {
  font-size: 12px;
  color: var(--el-text-color-regular);
}

.api-docs-badge {
  padding: 1px 6px;
  font-size: 11px;
  color: var(--el-color-primary);
  border: 1px solid var(--el-color-primary-light-7);
  border-radius: 3px;
  background-color: var(--el-color-primary-light-9);
}

.api-docs-description {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.api-docs-detail {
  margin-top: 10px;
  padding: 4px 12px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  background-color: var(--el-fill-color-blank);
}

.api-docs-section {
  margin-top: 12px;
}

.api-docs-section-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.api-docs-section-title.is-clickable {
  cursor: pointer;
}

.api-docs-section-title.is-clickable:hover .api-docs-variant {
  border-color: var(--el-color-primary);
}

.api-docs-variant {
  padding: 1px 6px;
  font-size: 11px;
  font-weight: 400;
  color: var(--el-color-warning);
  border: 1px solid var(--el-color-warning-light-7);
  border-radius: 3px;
  background-color: var(--el-color-warning-light-9);
}

.api-docs-hint--toggle {
  padding: 6px 10px;
  border: 1px dashed var(--el-border-color);
  border-radius: 4px;
}

.api-docs-section-meta {
  font-size: 11px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

.api-docs-section-desc,
.api-docs-hint {
  margin: 4px 0 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.api-docs-table {
  overflow-x: auto;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.api-docs-tr {
  display: grid;
  align-items: start;
  gap: 8px;
  min-width: 560px;
  padding: 6px 8px;
  font-size: 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.api-docs-tr:last-child {
  border-bottom: none;
}

.api-docs-tr--field {
  grid-template-columns: minmax(160px, 1.1fr) minmax(150px, 1fr) 44px minmax(180px, 1.6fr);
}

.api-docs-tr--param {
  grid-template-columns: minmax(120px, 0.9fr) 68px minmax(130px, 1fr) 44px minmax(180px, 1.6fr);
}

.api-docs-tr--head {
  font-weight: 600;
  color: var(--el-text-color-regular);
  background-color: var(--el-fill-color-light);
}

.api-docs-type {
  font-family: var(--el-font-family-monospace, monospace);
  font-size: 11px;
  color: var(--el-color-primary);
  word-break: break-all;
}

.api-docs-field-desc {
  color: var(--el-text-color-regular);
  word-break: break-word;
}

.api-docs-field-desc em {
  display: block;
  margin-top: 2px;
  font-style: normal;
  color: var(--el-text-color-secondary);
}

.api-docs-field-desc em.api-docs-note {
  color: var(--el-color-warning);
}

.api-docs-field-desc em.api-docs-hint-inline {
  color: var(--el-text-color-placeholder);
}

.is-required {
  color: var(--el-color-danger);
}

.api-docs-field-branch {
  margin-right: 4px;
  color: var(--el-text-color-placeholder);
}

.api-docs-cyclic {
  margin-left: 6px;
  font-size: 11px;
  color: var(--el-color-warning);
}

.api-docs-expand {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-right: 6px;
  padding: 0 5px;
  font-family: inherit;
  font-size: 11px;
  line-height: 18px;
  color: var(--el-color-primary);
  cursor: pointer;
  border: 1px solid var(--el-color-primary-light-7);
  border-radius: 3px;
  background-color: var(--el-color-primary-light-9);
}

.api-docs-expand:hover {
  background-color: var(--el-color-primary-light-8);
}

.api-docs-expand.is-open {
  color: var(--el-color-warning);
  border-color: var(--el-color-warning-light-7);
  background-color: var(--el-color-warning-light-9);
}

.api-docs-detail-foot {
  margin-top: 10px;
}

.api-docs-raw {
  max-height: 320px;
  margin: 0;
  padding: 10px;
  overflow: auto;
  font-family: var(--el-font-family-monospace, monospace);
  font-size: 11px;
  line-height: 1.5;
  border-radius: 4px;
  background-color: var(--el-fill-color-light);
}
</style>
