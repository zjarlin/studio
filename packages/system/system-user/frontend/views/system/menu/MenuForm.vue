<template>
    <Dialog v-model="dialogVisible" :title="dialogTitle">
        <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" label-width="100px">
            <el-form-item label="上级视图">
                <el-tree-select v-model="parentValue" :data="menuTree" :default-expanded-keys="defaultExpandedKeys"
                    :props="defaultTreeProps" check-strictly node-key="id" />
            </el-form-item>
            <el-form-item v-if="resourceCode" label="视图名称">
                <el-input :model-value="resourceLabel" readonly />
            </el-form-item>
            <template v-else>
                <el-form-item label="视图名称" prop="name">
                    <el-input v-model="formData.name" clearable placeholder="请输入视图名称" />
                </el-form-item>
                <el-form-item label="视图类型" prop="type">
                    <el-radio-group v-model="formData.type">
                        <el-radio-button v-for="dict in getIntDictOptions(DICT_TYPE.SYSTEM_MENU_TYPE)" :key="dict.label"
                            :value="dict.value">
                            {{ dict.label }}
                        </el-radio-button>
                    </el-radio-group>
                </el-form-item>
                <el-form-item v-if="formData.type !== 3" label="视图图标">
                    <IconSelect v-model="formData.icon" clearable />
                </el-form-item>
                <el-form-item v-if="formData.type !== 3" label="路由地址" prop="path">
                    <template #label>
                        <Tooltip message="访问的路由地址，如：`user`。如需外网地址时，则以 `http(s)://` 开头" title="路由地址" />
                    </template>
                    <el-input v-model="formData.path" clearable placeholder="请输入路由地址" />
                </el-form-item>
                <el-form-item v-if="formData.type === 2" label="组件地址" prop="component">
                    <el-input v-model="formData.component" :disabled="hasSourceDefaults" clearable
                        placeholder="例如说：system/user/index" />
                </el-form-item>
                <el-form-item v-if="formData.type === 2" label="组件名字" prop="componentName">
                    <el-input v-model="formData.componentName" :disabled="hasSourceDefaults" clearable
                        placeholder="例如说：SystemUser" />
                </el-form-item>
                <el-form-item v-if="formData.type !== 1" label="权限标识" prop="permission">
                    <template #label>
                        <Tooltip message="Controller 方法上的权限字符，如：@PreAuthorize(`@ss.hasPermission('system:user:list')`)"
                            title="权限标识" />
                    </template>
                    <el-input v-model="formData.permission" clearable placeholder="请输入权限标识" />
                </el-form-item>
                <el-form-item label="显示排序" prop="sort">
                    <el-input-number v-model="formData.sort" :min="0" clearable controls-position="right" />
                </el-form-item>
                <el-form-item v-if="formData.type !== 3" label="导航栏显示">
                    <el-switch v-model="formData.visible" active-text="显示" inactive-text="隐藏" />
                    <span class="ml-8px text-[var(--el-text-color-secondary)]">
                        与列表里「导航栏显示」是同一列 `visible`：隐藏只影响侧栏与移动导航条，
                        路由、直链与角色授权都保留。源码 `v-meta` 的 `hidden` 只是建菜单时的默认值。
                    </span>
                </el-form-item>
                <el-form-item v-if="formData.type === 2" label="缓存状态" prop="keepAlive">
                    <template #label>
                        <Tooltip message="选择缓存时，则会被 `keep-alive` 缓存，必须填写「组件名称」字段" title="缓存状态" />
                    </template>
                    <el-radio-group v-model="formData.keepAlive">
                        <el-radio key="true" :value="true" border>缓存</el-radio>
                        <el-radio key="false" :value="false" border>不缓存</el-radio>
                    </el-radio-group>
                </el-form-item>
            </template>
        </el-form>
        <template #footer>
            <ResetMenuDefaults v-if="formType === 'update' && formData.id && hasSourceDefaults" :menu-id="formData.id"
                @restored="handleRestored" />
            <el-button :disabled="formLoading || Boolean(resourceCode && !resourceReady)" type="primary" @click="submitForm">确 定</el-button>
            <el-button @click="dialogVisible = false">取 消</el-button>
        </template>
    </Dialog>
</template>
<script lang="ts" setup>


import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { RuntimeCrudService } from '@zjarlin/runtime-crud-ui/shared'
import { applyGroupToDefinition, directoryTreeOf, type MenuGroupNode } from '../../../components/sidebar-menu-host/menu-group.mjs'
import ResetMenuDefaults from './ResetMenuDefaults.vue'
import { CACHE_KEY, useCache } from '@ui-kit/host'
import { DICT_TYPE, getIntDictOptions } from '@zjarlin/system-dict-ui/dict'
import { SystemMenuTypeEnum } from '@zjarlin/ui-foundation/enum/constants'
import { defaultTreeProps, listToTree, withoutSubtree, type TreeNode } from '@zjarlin/tree-kit/shared'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import type { MenuVO } from '@ui-kit/system-services/system/menu'
import type { MenuFormModel } from '../../../../shared/index.ts'
import { ROOT_PARENT_ID, menuPathError, parentTreeOf, resolveParentId } from './menu-parent.mjs'
import { menuVisibleOf } from './menu-visible.mjs'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
// 模板只引用本文件的常量，不直接引用 import 绑定：导入的常量交给渲染函数时
// 依赖编译器的绑定提升，本地常量在任何构建模式下都成立。
const defaultExpandedKeys = [ROOT_PARENT_ID]
const { menu } = resolveSystemServices()
const runtimeCrud = useService(RuntimeCrudService, { optional: true })
const resourceCode = ref('')
const resourceLabel = ref('')
const resourceParent = ref('/')
const resourceReady = ref(false)

defineOptions({ name: 'SystemMenuForm' })

const { wsCache } = useCache()
const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗

const hasSourceDefaults = ref(false)
const dialogVisible = ref(false) // 弹窗的是否展示
const dialogTitle = ref('') // 弹窗的标题
const formLoading = ref(false) // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formType = ref('') // 表单的类型：create - 新增；update - 修改
const formData = ref<MenuFormModel>({
    id: undefined,
    name: '',
    permission: '',
    type: SystemMenuTypeEnum.DIR,
    sort: Number(undefined),
    // 字符串 `'0'`：与树根节点 / `el-tree-select` 的 `node-key` 同形（严格比较）。
    parentId: ROOT_PARENT_ID,
    path: '',
    icon: '',
    component: '',
    componentName: '',
    // 源码 `v-meta` 的 `hidden` 是**建菜单时的默认值**；建成之后 `visible` 就是它自己，
    // 与列表开关同列。新建时默认可见（与目录同步 `fields.hidden !== 'true'` 同口径）。
    visible: true,
    keepAlive: true
})
// 选择器键一律是字符串：`system_menu.id` 是 19 位 `bigint`，读接口与 `el-tree-select`
// 的 `node-key` 都按字符串比对；这里若只收 `number`，点节点时值会被静默丢弃，
// 选择器退回原值 —— 症状是「上级视图点了没反应，还是主类目」。
const parentValue = computed<string>({
    get: () => resourceCode.value ? resourceParent.value : resolveParentId(formData.value.parentId),
    set: (value) => {
        if (resourceCode.value) resourceParent.value = String(value)
        else formData.value.parentId = resolveParentId(value)
    }
})
const formRules = reactive({
    name: [{ required: true, message: '视图名称不能为空', trigger: 'blur' }],
    type: [{ required: true, message: '视图类型不能为空', trigger: 'blur' }],
    sort: [{ required: true, message: '视图排序不能为空', trigger: 'blur' }],
    path: [{ required: true, message: '路由地址不能为空', trigger: 'blur' }]
})
const formRef = ref() // 表单 Ref

/** 打开弹窗 */
const open = async (type: string, id?: number | string, parentId?: number | string) => {
    resourceCode.value = ''
    dialogVisible.value = true
    dialogTitle.value = t('action.' + type)
    formType.value = type
    resetForm()
    hasSourceDefaults.value = false
    if (parentId !== undefined && parentId !== null) {
        formData.value.parentId = resolveParentId(parentId)
    }
    // 修改时，设置数据
    if (id) {
        formLoading.value = true
        try {
            // `visible` 照常回填：它是与列表开关同一个字段，表单保存时原样提交。
            // 读接口对 `visible IS NULL` 的行**不返回这个键**（`optionalBool`），直接展开会
            // 让开关渲染成「隐藏」，而侧栏/列表把 NULL 当可见 —— 两处又对不上。所以回填
            // 走与列表同一份判据（`menuVisibleOf`），把「键缺失」归一成可见。
            const detail: Omit<Partial<MenuVO>, 'createTime'> = await menu.getMenu(id)
            // 种子与恢复库里根节点的 parent_id 是 NULL，表单用 `'0'` 表示「主类目」：
            // 不回填 0 时树选择器是空白，且提交前的根节点路径校验会把 null 当成子节点，
            // 根视图（path 以 / 开头）永远报「路径不能以 / 开头」而存不下来。
            formData.value = {
                ...detail,
                visible: menuVisibleOf(detail),
                parentId: resolveParentId(detail.parentId)
            }
            hasSourceDefaults.value = await menu.hasMenuDefaults(id)
        } finally {
            formLoading.value = false
        }
    }
    // 上级候选依赖当前编辑的节点，必须在回填 id 之后再取。
    await getTree()
}
// 资源页复用上级视图选择器，选项值使用目录绝对路径。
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
    dialogTitle.value = t('action.update')
    dialogVisible.value = true
    formLoading.value = true
    try {
        const [row, rows] = await Promise.all([runtimeCrud.definition(code), menu.getMenuList({})])
        const definition = JSON.parse(String(row.definition)) as { menu?: { parentPath?: string } }
        resourceParent.value = definition.menu?.parentPath || '/'
        menuTree.value = [{ id: '/', name: '主类目', children: resourceDirectoryOptions(directoryTreeOf(rows)) }]
        resourceReady.value = true
    } catch (error) {
        message.error(error instanceof Error ? error.message : String(error))
    } finally {
        formLoading.value = false
    }
}
defineExpose({ open, openResource })

const handleRestored = async () => {
    wsCache.delete(CACHE_KEY.ROLE_ROUTERS)
    emit('success')
    await open('update', formData.value.id)
}

/** 提交表单 */
const emit = defineEmits(['success']) // 定义 success 事件，用于操作成功后的回调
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
    // 校验表单
    if (!formRef.value) return
    const valid = await formRef.value.validate()
    if (!valid) return
    // 提交请求
    formLoading.value = true
    try {
        // 根节点统一按 0 处理：读接口把 0 归一成 parentId=null，两套根标记在导航、
        // 目录同步里等价；提交 0 才能把子视图移回「主类目」（提交 null 会被当成未修改）。
        const parentId = resolveParentId(formData.value.parentId)
        formData.value.parentId = parentId
        const pathError = menuPathError({
            type: formData.value.type,
            path: formData.value.path,
            parentId
        })
        if (pathError) {
            message.error(pathError)
            return
        }
        // 按钮（type=3）没有自己的导航位置：列表那一列对它显示「—」，表单也隐藏这一项。
        // 提交前去掉 `visible`，免得把整行默认值写成一个与源码无关的人工覆盖。
        const data = { ...formData.value } as unknown as MenuVO
        if (data.type === 3) delete (data as Partial<MenuVO>).visible
        if (formType.value === 'create') {
            await menu.createMenu(data)
            message.success(t('common.createSuccess'))
        } else {
            await menu.updateMenu(data)
            message.success(t('common.updateSuccess'))
        }
        dialogVisible.value = false
        // 发送操作成功的事件
        emit('success')
    } finally {
        formLoading.value = false
        // 清空，从而触发刷新
        wsCache.delete(CACHE_KEY.ROLE_ROUTERS)
    }
}

/** 获取下拉框[上级视图]的数据  */
const menuTree = ref<TreeNode[]>([]) // 树形结构
const getTree = async () => {
    menuTree.value = []
    const res = await menu.getSimpleMenusList()
    // 编辑时把自己及整棵子树从候选里去掉：否则只能靠提交后的后端报错发现「挂到自己下面」。
    const candidates = withoutSubtree(listToTree(res), formData.value.id)
    // 变量名不要用 `menu`：会遮蔽上面注入的 menu service，触发 TDZ。
    // 根节点键与 `parentValue` 同形（字符串 `'0'`）：`node-key` 是严格比较，
    // 数字 0 与字符串 '0' 匹配不上，回填「主类目」时选择器会显示空白。
    // 根节点的构造在 `parentTreeOf` 里，与 setter 的字符串归一是一对，两边都由
    // `tests/menu-parent.test.mjs` 守着（只改一半，症状仍是「点了没反应」）。
    menuTree.value.push(...parentTreeOf(candidates))
}

/** 重置表单 */
const resetForm = () => {
    formData.value = {
        id: undefined,
        name: '',
        permission: '',
        type: SystemMenuTypeEnum.DIR,
        sort: Number(undefined),
        parentId: ROOT_PARENT_ID,
        path: '',
        icon: '',
        component: '',
        componentName: '',
        visible: true,
        keepAlive: true
    }
    formRef.value?.resetFields()
}
</script>
