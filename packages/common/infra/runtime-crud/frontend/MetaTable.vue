<!--
  元数据表格的**二次封装**：把 `runtime_resource` 的登记直接当成一页标准 CRUD。

  与 `RuntimeCrud.vue` 的分工：
    · `RuntimeCrud` 是「解释器」——拉 `/runtime-crud/<code>/metadata` 与 `/page`，
      用无头组件（`CrudPanel.vue`）渲染搜索栏 / 表格 / 新增编辑弹窗，并处理分页、排序、权限；
    · `MetaTable` 是「标准页」——补上系统管理这批标准页的展示口径（隐藏主键/更新时间、
      状态列渲染成标签），页面文件因此只剩一行 `<MetaTable code="system_post" />`。

  写路径：登记里声明了 `option.writePath` 的动作由控制器转给业务端点（用户/部门的
  不变量在那边），没有声明才回落到 runtime-crud 的通用写入。这一条在
  `controller.mjs` + `write-path.mjs` 里，组件不重复判断。

  仍然允许页面覆盖：
    · `columnPatch` 按列 `prop` 叠加 `hide` / `tag` / `addDisplay` 等；
    · `hiddenColumns` 整列摘掉；
    · 默认插槽透传给 `RuntimeCrud`（目前用于 `#menu-before` 追加行内动作）。
-->
<template>
  <RuntimeCrud ref="runtimeRef" :resource="code" :tree="tree" :tree-parent-key="treeParentKey" :default-expand-all="defaultExpandAll" :page-size="pageSize" :hidden-columns="hiddenColumns" :column-patch="mergedPatch" :metadata-editable="metadataEditable" :selection="selection" :filter="filter" :actions="actions">
    <!-- 命名插槽原样透传（如 `#menu-before` 追加行内动作）；RuntimeCrud 不渲染 default。 -->
    <template v-for="(_, name) in $slots" :key="name" #[name]="scope">
      <slot :name="name" v-bind="scope ?? {}" />
    </template>
  </RuntimeCrud>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import RuntimeCrud from './RuntimeCrud.vue'

defineOptions({ name: 'MetaTable' })

const runtimeRef = ref<InstanceType<typeof RuntimeCrud>>()

const props = withDefaults(defineProps<{
  /** `runtime_resource.code`（例如 `system_post`），不是契约 modelCode。 */
  code: string
  metadataEditable?: boolean
  /** 打开勾选列；配合 `#toolbar` 的 `selected` 作用域做批量动作。 */
  selection?: boolean
  /** 树表：按 `treeParentKey` 把一页扁平行折成 children。 */
  tree?: boolean
  treeParentKey?: string
  defaultExpandAll?: boolean
  /** 一次取多少行；树表通常传 100。 */
  pageSize?: number
  hiddenColumns?: readonly string[]
  columnPatch?: Record<string, Record<string, unknown>>
  /** 页面级动态条件（例如用户页部门树选中的 `{ deptId }`）；只影响列表查询。 */
  filter?: Record<string, unknown>
  /** 覆盖元数据 `option.actions`（页面自带表单时关掉内建按钮）。 */
  actions?: Record<string, boolean>
}>(), {
  metadataEditable: false,
  hiddenColumns: () => [],
  columnPatch: () => ({}),
  tree: false,
  treeParentKey: 'parentId',
  defaultExpandAll: true,
  filter: () => ({}),
})

/**
 * 标准页的默认展示口径。
 *
 * - `id` / `updateTime` 不进表格，也不进新增/编辑表单；它们仍在行数据里
 *   （`hide`/`editDisplay` 只影响渲染），所以更新与删除的主键不会丢。
 * - `status` 是这批表的统一状态列：渲染成 `el-tag`，颜色由数据字典决定。
 */
const DEFAULT_PATCH: Record<string, Record<string, unknown>> = {
  id: { hide: true, addDisplay: false, editDisplay: false, viewDisplay: false },
  updateTime: { hide: true, addDisplay: false, editDisplay: false, viewDisplay: false },
  // 创建时间留在表格，但不进新增/编辑表单（由服务端维护）。
  createTime: { addDisplay: false, editDisplay: false, viewDisplay: false },
  status: {
    // 与旧手写页的 `<dict-tag>` 同口径：开启绿、关闭红；新建默认开启。
    tag: { typeMap: { 开启: 'success', 启用: 'success', 关闭: 'danger', 停用: 'danger' } },
    value: '1',
  },
}

defineExpose({ reload: () => runtimeRef.value?.reload() })

const mergedPatch = computed(() => {
  const result: Record<string, Record<string, unknown>> = {}
  for (const [prop, patch] of Object.entries(DEFAULT_PATCH)) {
    result[prop] = { ...patch }
  }
  for (const [prop, patch] of Object.entries(props.columnPatch)) {
    result[prop] = { ...(result[prop] ?? {}), ...patch }
  }
  return result
})
</script>
