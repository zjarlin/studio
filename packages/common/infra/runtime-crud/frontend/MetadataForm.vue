<!--
  契约元数据驱动的**独立表单**（不渲染表格）。

  与 `RuntimeCrud.vue` 的分工：那个是「资源页」——列表 + 搜索 + 抽屉 + 权限位全部
  由 `runtime_resource` 的登记驱动；本组件只回答「把这份 option 画成一张表单」，
  数据提交仍由调用方自己的 Service 完成。手写业务页（如告警接收人）因此可以只借
  「字段从契约来」，把跨字段规则与提交语义留在页面里。

  ## 关联选项从哪来

  契约的 `properties` 只描述「本表的列」，写不出「这个 id 该选哪一条记录」——
  `tenantPackageId` 要的是套餐下拉、`deptIds` 要的是部门树、`roleIds` 要的是角色多选。
  这些选项来自**别的接口**，所以由调用方用 `columnPatch` 按列 `prop` 注入
  `{ dicData, multiple, type, … }`，叠加在契约投影之上（不改入参 option）。
  跨字段规则同理：页面自己追加 validator，组件不替它猜。

  ## 两件与 Avue 装配有关的事

  1. **Avue 可能还没装。** `avue-form` 由 `installRuntimeCrud(app)` 注册，而那个
     安装挂在 `RuntimeCrud.vue` 的懒加载路径上。用户从菜单直接打开一个手写页面时，
     `<avue-crud>` 从未渲染过，`app.component('avue-form')` 就不存在。所以这里在
     setup 里检查并补装一次（用 `avue-crud` 判重，幂等）。
  2. **`option` 必须是稳定引用。** Avue 对 `option` 是 deep watch，每次 re-init
     都会重算列、重置默认值。`computed` 缓存的 `tableOption` 因此只在 `option` /
     `mode` 真的变化时才重建。
-->
<template>
  <avue-form
    ref="formRef"
    :option="tableOption"
    :model-value="modelValue"
    :disabled="loading"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <!--
      列级插槽：Avue 判断「这一列要不要整列替换」读的是 `$slots[column.prop]`
      （`element-plus/form/index3.js` 里 `_ctx.$slots[column.prop]` 那个三目），
      `-type` 那一档只是**传给内置控件**的默认插槽，数字列走的是
      `el-input-number`，它的插槽里没人声明 `-type`，所以写了也不会生效。
      关联树 / 富文本这类「契约只说了它是个数组 / 字符串、没说该画成什么」的列，
      由调用方写 `<template #menuIds>` 接管。
    -->
    <template v-for="(_, name) in columnSlots" :key="name" #[name]="scope">
      <slot :name="name" v-bind="scope ?? {}" />
    </template>
  </avue-form>
</template>

<script setup lang="ts">
import { computed, getCurrentInstance, ref, useSlots } from 'vue'
import { columnSlotNamesOf, formTableOptionOf } from './form-option.mjs'
import { installRuntimeCrud } from './install.ts'

const props = withDefaults(defineProps<{
  /** 后端契约投影出来的 option（`/system/contract/form-option` 的 `option`）。 */
  option: Record<string, unknown>
  modelValue: Record<string, unknown>
  mode: 'create' | 'update'
  loading?: boolean
  /**
   * 按列 `prop` 叠加的 Avue 列配置（可选）。
   *
   * 只给契约表达不了的那几位：关联下拉的 `dicData`、多选的 `multiple`、
   * 富文本的 `type`、只读位的 `disabled`。契约投影是基线，这里做增量覆盖 ——
   * 与 `form-option.mjs` 的 `withColumnPatch()` 同一语义，只是发生在组件内部。
   */
  columnPatch?: Record<string, Record<string, unknown>>
  /**
   * 按 `prop` 的**显隐覆盖**（可选）：值为 `false` 时该列整列隐藏。
   *
   * 用于「仅新增可见」这类契约表达不了的列（用户账号 / 密码）：契约里它们是
   * 普通可写列，但编辑时不该出现 —— 改账号名是另一条端点的事。
   * `columnPatch` 虽然也能写 `display: false`，但 Avue 的 `display` 只控制
   * 渲染，校验与默认值仍会参与；这里在**投影层**把列删掉，语义更干净。
   */
  hiddenColumns?: readonly string[]
}>(), {
  loading: false,
  columnPatch: () => ({}),
  hiddenColumns: () => [],
})

const emit = defineEmits<{
  'update:modelValue': [value: Record<string, unknown>]
}>()

/**
 * 调用方传进来的**列级插槽名**（`#menuIds` / `#content` …）。
 *
 * 判据只有一条：名字等于契约投影里的某个列 `prop` —— Avue 正是按
 * `$slots[column.prop]` 决定整列替换（`element-plus/form/index3.js`）。
 *
 * 为什么不再按 `-type` 后缀挑：`<prop>-type` 在 Avue 里是**内置控件的默认插槽**
 * （`getSlotName(item, 'T')`），只有 `select` / `tree` 这些自己声明了插槽的控件才消费；
 * 数字列走 `el-input-number`，把树塞进它的 `-type` 插槽会被直接丢弃 ——
 * 症状是「树没出现，渲染成了一个数字框」。按 `prop` 精确匹配是 Avue 自己认的那一条。
 *
 * `form-temp`（表单底部按钮等）由本组件关闭，所以这里不必转发其它插槽。
 */
const slots = useSlots()
const columnSlots = computed(() => {
  const out: Record<string, true> = {}
  for (const name of columnSlotNamesOf(props.option, Object.keys(slots))) {
    out[name] = true
  }
  return out
})

/**
 * Avue 的 `Form` 在类型声明里是 `Component`（不是类），`InstanceType` 展不开。
 * 这里只声明本组件真正调用的两个方法：它们由 Avue 的 `initFormMethods` 在
 * `mounted` 时从内部 `el-form` 转发上来。
 */
interface AvueFormInstance {
  validate(callback?: (valid: boolean, fields: unknown) => void): Promise<boolean>
  clearValidate(): void
}

const formRef = ref<AvueFormInstance>()

/**
 * Avue 安装的幂等兜底。
 *
 * 判据用 `avue-crud`（安装时会注册全部组件），而不是模块级布尔：宿主可能已经
 * 通过别的路径装过，模块级布尔在这种情况下会把「已装」误判成「没装」。
 */
const app = getCurrentInstance()?.appContext.app
if (app !== undefined && app.component('avue-crud') === undefined) {
  installRuntimeCrud(app)
}

/**
 * 契约投影 + 调用方的列级叠加。
 *
 * 叠加必须发生在 `formTableOptionOf()` **之后**（它已经做完深拷贝与排序），
 * 这样调用方拿到的是一份可以直接改的列数组，而传入的 option 一个字节都不会变。
 */
const tableOption = computed(() => {
  const table = formTableOptionOf(props.option, props.mode) as {
    column?: Record<string, unknown>[]
  }
  const hidden = new Set(props.hiddenColumns)
  if (hidden.size > 0 && Array.isArray(table.column)) {
    table.column = table.column.filter((item) => !hidden.has(item['prop'] as string))
  }
  const patch = props.columnPatch
  if (patch === undefined || Object.keys(patch).length === 0) return table
  if (!Array.isArray(table.column)) return table
  for (const item of table.column) {
    const extra = patch[item['prop'] as string]
    if (extra !== undefined) Object.assign(item, extra)
  }
  return table
})

/**
 * `validate()` 收窄成同步可读的布尔。
 *
 * Avue 的 `validate(callback?)` 是 async：不传 callback 时返回 boolean，传了就
 * 走 callback 且返回 undefined。这里只允许前者，调用方的 `await` 永远拿到布尔，
 * 不会出现「`undefined` 被当成校验失败」的静默分支。
 */
async function validate(): Promise<boolean> {
  const ok = await formRef.value?.validate()
  return ok === true
}

/** 只清错误提示，不重置字段值（重置会回到组件挂载那一刻的快照，跨次打开会带旧值）。 */
function clearValidate(): void {
  formRef.value?.clearValidate()
}

defineExpose({ validate, clearValidate })
</script>

<style scoped>
:deep(.avue-form) {
  width: 100%;
}
</style>
