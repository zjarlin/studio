<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle">
    <!--
      字段表来自契约（`/system/contract/form-option?modelCode=systemMenu`）。
      页面只接管契约表达不了的三件事：
        · `parentId` —— 菜单树（`#parentId` 插槽）。资源分支复用同一个选择器，
          只是选项值是目录绝对路径；
        · `icon`    —— 图标选择器（`#icon` 插槽）；
        · 列显隐 —— 由 `type`（目录 1 / 菜单 2 / 按钮 3）决定，见 `columnPatch`；
          资源分支则整表只留一行只读的名称。
    -->
    <MetadataForm
      v-if="dialogVisible && option"
      ref="formRef"
      v-model="formData"
      :option="option"
      :column-patch="columnPatch"
      :hidden-columns="hiddenColumns"
      :mode="formType === 'create' ? 'create' : 'update'"
      :loading="formLoading"
    >
      <template #parentId>
        <UiTreeSelect v-model="parentValue" :data="menuTree" :default-expanded-keys="defaultExpandedKeys"
          :props="defaultTreeProps" check-strictly node-key="id" />
      </template>
      <template #icon>
        <IconSelect v-model="formData.icon" clearable />
      </template>
    </MetadataForm>
    <UiSkeleton v-else :rows="6" animated />
    <template #footer>
      <ResetMenuDefaults v-if="formType === 'update' && formData.id && hasSourceDefaults" :menu-id="formData.id"
        @restored="handleRestored" />
      <UiButton :disabled="formLoading || Boolean(resourceCode && !resourceReady)" type="primary"
        @click="submitForm">确 定</UiButton>
      <UiButton @click="dialogVisible = false">取 消</UiButton>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { UiTreeSelect, UiSkeleton, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { MenuService } from '@zjarlin/system-user-ui/shared'
import IconSelect from '@zjarlin/ui-icon/icon-select'
import MetadataForm from '@zjarlin/runtime-crud-ui/MetadataForm.vue'
import { ContractFormService, RuntimeCrudService, type ColumnPatch } from '@zjarlin/runtime-crud-ui/shared'
import { applyGroupToDefinition, directoryTreeOf, type MenuGroupNode } from '../../../components/sidebar-menu-admin-layer/menu-group.mjs'
import ResetMenuDefaults from './ResetMenuDefaults.vue'
import { CACHE_KEY, useCache } from '@zjarlin/ui-ports/host'
import { SystemMenuTypeEnum } from '@zjarlin/ui-foundation/enum/constants'
import { defaultTreeProps, listToTree, withoutSubtree, type TreeNode } from '@zjarlin/tree-kit/shared'
import type { MenuVO } from '@zjarlin/system-user-ui/shared'
import type { MenuFormModel } from '../../../../shared/index.ts'
import { ROOT_PARENT_ID, menuPathError, parentTreeOf, resolveParentId } from './menu-parent.mjs'
import { menuVisibleOf } from './menu-visible.mjs'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
// 模板只引用本文件的常量，不直接引用 import 绑定：导入的常量交给渲染函数时
// 依赖编译器的绑定提升，本地常量在任何构建模式下都成立。
const defaultExpandedKeys = [ROOT_PARENT_ID]
const menu = useService(MenuService)
const runtimeCrud = useService(RuntimeCrudService, { optional: true })
const contractForm = useService(ContractFormService)
const resourceCode = ref('')
const resourceLabel = ref('')
const resourceParent = ref('/')
const resourceReady = ref(false)
defineOptions({ name: 'SystemMenuForm' })
const { wsCache } = useCache()
const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗
const hasSourceDefaults = ref(false)
const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const formRef = ref<InstanceType<typeof MetadataForm>>()
const emptyForm = (): MenuFormModel => ({
  id: undefined,
  name: '',
  permission: '',
  type: SystemMenuTypeEnum.DIR,
  sort: undefined,
  // 字符串 `'0'`：与树根节点 / `el-tree-select` 的 `node-key` 同形（严格比较）。
  parentId: ROOT_PARENT_ID,
  path: '',
  icon: '',
  component: '',
  componentName: '',
  // 源码 `v-meta` 的 `hidden` 是**建菜单时的默认值**；建成之后 `visible` 就是它自己，
  // 与列表开关同列。新建时默认可见（与目录同步 `fields.hidden !== 'true'` 同口径）。
  visible: true,
  keepAlive: true,
})
const formData = ref<MenuFormModel>(emptyForm())
/**
 * 选择器键一律是字符串：`system_menu.id` 是 19 位 `bigint`，读接口与 `el-tree-select`
 * 的 `node-key` 都按字符串比对；这里若只收 `number`，点节点时值会被静默丢弃，
 * 选择器退回原值 —— 症状是「上级视图点了没反应，还是主类目」。
 */
const parentValue = computed<string>({
  get: () => resourceCode.value ? resourceParent.value : resolveParentId(formData.value.parentId),
  set: (value) => {
    if (resourceCode.value) resourceParent.value = String(value)
    else formData.value = { ...formData.value, parentId: resolveParentId(value) }
  },
})
/** 契约投影只取一次。 */
const option = ref<Record<string, unknown> | null>(null)
const ensureOption = async () => {
  if (option.value !== null) return
  const contract = await contractForm.formOption('systemMenu')
  option.value = contract.option as Record<string, unknown>
}
/** 资源分支：只留「上级」与只读的名称；常规分支按 `type` 决定列显隐。 */
const hiddenColumns = computed<readonly string[]>(() => {
  if (resourceCode.value) {
    // 资源分支的字段只有「上级 + 名称」，其余整列摘掉。
    return ['type', 'icon', 'path', 'component', 'componentName', 'permission', 'sort', 'visible', 'keepAlive']
  }
  const isButton = formData.value.type === SystemMenuTypeEnum.BUTTON
  const isMenu = formData.value.type === SystemMenuTypeEnum.MENU
  const hidden: string[] = []
  // 与旧表单的 `v-if` 逐条对应：
  //   目录(1)：icon / path / visible 有，component* / keepAlive 无，permission 无
  //   菜单(2)：全部有
  //   按钮(3)：只有 name / type / permission / sort
  if (isButton || !isMenu) hidden.push('component', 'componentName', 'keepAlive')
  if (isButton) hidden.push('icon', 'path', 'visible')
  // 权限标识是「菜单 / 按钮」才有的授权点；目录自身不承载权限（旧表单同判据）。
  if (!isButton && !isMenu) hidden.push('permission')
  return hidden
})
/** 契约管不到的两位：资源分支的名称只读；源码默认值存在时组件地址禁用。 */
const columnPatch = computed((): ColumnPatch => {
  const patch: ColumnPatch = {}
  if (resourceCode.value) {
    patch.name = { disabled: true }
  } else {
    // 契约里 `type` 是 `INPUT_NUMBER`（库列就是 int），但管理员要选的是
    // 「目录 / 菜单 / 按钮」而不是记 1/2/3。选项来自同一个枚举表，值仍是整数。
    patch.type = {
      type: 'select',
      dicData: [
        { label: '目录', value: SystemMenuTypeEnum.DIR },
        { label: '菜单', value: SystemMenuTypeEnum.MENU },
        { label: '按钮', value: SystemMenuTypeEnum.BUTTON },
      ],
    }
  }
  if (hasSourceDefaults.value) {
    patch.component = { disabled: true }
    patch.componentName = { disabled: true }
  }
  return patch
})
/** 打开弹窗（常规分支） */
const open = async (type: 'create' | 'update', id?: number | string, parentId?: number | string) => {
  resourceCode.value = ''
  dialogVisible.value = true
  dialogTitle.value = t('action.' + type)
  formType.value = type
  formData.value = emptyForm()
  hasSourceDefaults.value = false
  formLoading.value = true
  if (parentId !== undefined && parentId !== null) {
    formData.value = { ...formData.value, parentId: resolveParentId(parentId) }
  }
  try {
    await ensureOption()
    if (id) {
      // `visible` 照常回填：它是与列表开关同一个字段，表单保存时原样提交。
      // 读接口对 `visible IS NULL` 的行**不返回这个键**（`optionalBool`），直接展开会
      // 让开关渲染成「隐藏」，而侧栏/列表把 NULL 当可见 —— 两处又对不上。所以回填
      // 走与列表同一份判据（`menuVisibleOf`），把「键缺失」归一成可见。
      const detail: Omit<Partial<MenuVO>, 'createTime'> = await menu.getMenu(id)
      // 种子与恢复库里根节点的 parent_id 是 NULL，表单用 `'0'` 表示「主类目」：
      // 不回填 0 时树选择器是空白，且提交前的根节点路径校验会把 null 当成子节点，
      // 根视图（path 以 / 开头）永远报「路径不能以 / 开头」而存不下来。
      formData.value = {
        ...emptyForm(),
        ...(detail as unknown as MenuFormModel),
        visible: menuVisibleOf(detail),
        parentId: resolveParentId(detail.parentId),
      }
      hasSourceDefaults.value = await menu.hasMenuDefaults(id)
    }
    // 上级候选依赖当前编辑的节点，必须在回填 id 之后再取。
    await getTree()
  } catch (error) {
    message.error(error instanceof Error ? error.message : '加载表单元数据失败')
    dialogVisible.value = false
  } finally {
    formLoading.value = false
  }
  await nextTick()
  formRef.value?.clearValidate()
}
/** 资源页复用上级视图选择器，选项值使用目录绝对路径。 */
const resourceDirectoryOptions = (nodes: MenuGroupNode[]): TreeNode[] =>
  nodes.flatMap(({ path, name, children }) => {
    const descendants = resourceDirectoryOptions(children ?? [])
    return path ? [{ id: path, name, children: descendants }] : descendants
  })
const openResource = async (code: string, label: string) => {
  if (!runtimeCrud) return
  resourceCode.value = code
  resourceLabel.value = label
  resourceParent.value = '/'
  resourceReady.value = false
  hasSourceDefaults.value = false
  menuTree.value = []
  formType.value = 'update'
  dialogTitle.value = t('action.update')
  dialogVisible.value = true
  formLoading.value = true
  try {
    const [row, rows] = await Promise.all([runtimeCrud.definition(code), menu.getMenuList({})])
    const definition = JSON.parse(String(row.definition)) as { menu?: { parentPath?: string } }
    resourceParent.value = definition.menu?.parentPath || '/'
    menuTree.value = [{ id: '/', name: '主类目', children: resourceDirectoryOptions(directoryTreeOf(rows)) }]
    resourceReady.value = true
    // 名称列只读展示：把资源标签放进模型，配合 `columnPatch` 的 `disabled`。
    formData.value = { ...emptyForm(), name: label, parentId: resourceParent.value }
    await ensureOption()
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    formLoading.value = false
  }
  await nextTick()
  formRef.value?.clearValidate()
}
defineExpose({ open, openResource })
const handleRestored = async () => {
  wsCache.delete(CACHE_KEY.ROLE_ROUTERS)
  emit('success')
  await open('update', formData.value.id)
}
/** 提交表单 */
const emit = defineEmits(['success'])
const submitForm = async () => {
  if (resourceCode.value) {
    if (!runtimeCrud || !resourceReady.value) return
    const code = resourceCode.value
    formLoading.value = true
    try {
      const row = await runtimeCrud.definition(code)
      const parentPath = resourceParent.value === '/' ? '' : resourceParent.value
      const next = applyGroupToDefinition(String(row.definition ?? ''), parentPath)
      await runtimeCrud.saveDefinition(code, JSON.parse(next) as Record<string, unknown>)
      wsCache.delete(CACHE_KEY.ROLE_ROUTERS)
      message.success(t('common.updateSuccess'))
      dialogVisible.value = false
      emit('success')
    } finally {
      formLoading.value = false
    }
    return
  }
  const valid = await formRef.value?.validate()
  if (valid !== true) return
  formLoading.value = true
  try {
    // 根节点统一按 0 处理：读接口把 0 归一成 parentId=null，两套根标记在导航、
    // 目录同步里等价；提交 0 才能把子视图移回「主类目」（提交 null 会被当成未修改）。
    const parentId = resolveParentId(formData.value.parentId)
    const pathError = menuPathError({ type: formData.value.type, path: formData.value.path, parentId })
    if (pathError) {
      message.error(pathError)
      return
    }
    // 按钮（type=3）没有自己的导航位置：列表那一列对它显示「—」，表单也隐藏这一项。
    // 提交前去掉 `visible`，免得把整行默认值写成一个与源码无关的人工覆盖。
    const data = { ...formData.value, parentId } as unknown as MenuVO
    if (data.type === 3) delete (data as Partial<MenuVO>).visible
    if (formType.value === 'create') {
      await menu.createMenu(data)
      message.success(t('common.createSuccess'))
    } else {
      await menu.updateMenu(data)
      message.success(t('common.updateSuccess'))
    }
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
    // 清空，从而触发刷新
    wsCache.delete(CACHE_KEY.ROLE_ROUTERS)
  }
}
/** 获取下拉框[上级视图]的数据  */
const menuTree = ref<TreeNode[]>([])
const getTree = async () => {
  menuTree.value = []
  const res = await menu.getSimpleMenusList()
  // 编辑时把自己及整棵子树从候选里去掉：否则只能靠提交后的后端报错发现「挂到自己下面」。
  const candidates = withoutSubtree(listToTree(res), formData.value.id)
  // 变量名不要用 `menu`：会遮蔽上面注入的 menu service，触发 TDZ。
  // 根节点键与 `parentValue` 同形（字符串 `'0'`）：`node-key` 是严格比较，
  // 数字 0 与字符串 '0' 匹配不上，回填「主类目」时选择器会显示空白。
  // 根节点的构造在 `parentTreeOf` 里，与 setter 的字符串归一是一对，
  // 两边都由 `tests/menu-parent.test.mjs` 守着（只改一半，症状仍是「点了没反应」）。
  menuTree.value.push(...parentTreeOf(candidates))
}
</script>
