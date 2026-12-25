<template>
    <!-- 搜索工作栏 -->
    <ContentWrap>
        <UiForm ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px" label-width="68px">
            <UiFormItem label="视图名称" prop="name">
                <UiInput v-model="queryParams.name" class="!w-240px" clearable placeholder="请输入视图名称"
                    @keyup.enter="handleQuery" />
            </UiFormItem>
            <UiFormItem>
                <UiButton @click="handleQuery">
                    <Icon class="mr-5px" icon="ep:search" />
                    搜索
                </UiButton>
                <UiButton @click="resetQuery">
                    <Icon class="mr-5px" icon="ep:refresh" />
                    重置
                </UiButton>
                <UiButton v-if="$hasPermi(['system:menu:create'])" plain type="primary" @click="openForm('create')">
                    <Icon class="mr-5px" icon="ep:plus" />
                    新增
                </UiButton>
                <UiButton plain type="danger" @click="toggleExpandAll">
                    <Icon class="mr-5px" icon="ep:sort" />
                    展开/折叠
                </UiButton>
                <UiButton plain @click="refreshMenu">
                    <Icon class="mr-5px" icon="ep:refresh" />
                    刷新视图缓存
                </UiButton>
            </UiFormItem>
        </UiForm>
    </ContentWrap>
    <!-- 列表 -->
    <ContentWrap>
        <UiAutoResizer>
            <template #default="{ width }">
                <UiTableV2 v-model:expanded-row-keys="expandedRowKeys" :columns="columns" :data="list"
                    :expand-column-key="columns[0].key" :height="1000" :width="width" fixed row-key="id" />
            </template>
        </UiAutoResizer>
    </ContentWrap>
    <!-- 表单弹窗：添加/修改 -->
    <MenuForm ref="formRef" @success="getList" />
</template>
<script lang="tsx" setup>
import { UiForm, UiFormItem, UiInput, UiButton, UiTag, UiSwitch, UiAutoResizer, UiTableV2 } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { UiTag, UiSwitch, UiButton } from '@zjarlin/ui-overlay'
import { UiButton } from '@zjarlin/ui-overlay'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { MenuService } from '@zjarlin/system-user-ui/shared'
import { listToTree } from '@zjarlin/tree-kit/shared'
import { Icon } from '@zjarlin/ui-icon/icon'
import { CACHE_KEY, checkPermi, useCache } from '@zjarlin/ui-ports/host'
import type { MenuVO } from '@zjarlin/system-user-ui/shared'
import type { VNode } from 'vue'
import MenuForm from './MenuForm.vue'
import { menuVisibleOf, menuVisiblePatch } from './menu-visible.mjs'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const menuService = useService(MenuService)
defineOptions({ name: 'SystemMenu' })
// 虚拟列表表格
const columns = [
    {
        key: 'name',
        title: '视图名称',
        dataKey: 'name',
        width: 250,
        fixed: TableV2FixedDir.LEFT
    },
    {
        key: 'icon',
        title: '图标',
        dataKey: 'icon',
        width: 100,
        align: 'center',
        cellRenderer: ({ cellData: icon }) => <Icon icon={icon} />
    },
    {
        key: 'sort',
        title: '排序',
        dataKey: 'sort',
        width: 60
    },
    {
        key: 'permission',
        title: '权限标识',
        dataKey: 'permission',
        width: 300
    },
    {
        key: 'component',
        title: '组件路径',
        dataKey: 'component',
        width: 500
    },
    {
        key: 'componentName',
        title: '组件名称',
        dataKey: 'componentName',
        width: 200
    },
    {
        // 视图 ⊃ 导航入口：详情页等 hidden 视图也要授权，必须能在这里直接看见。
        key: 'visible',
        title: '导航栏显示',
        dataKey: 'visible',
        width: 90,
        align: 'center',
        cellRenderer: ({ rowData }) => {
            // 按钮没有自己的导航位置，显示在父视图下面，这里不重复表态。
            if (rowData.type === 3) {
                return <span class="text-[var(--el-text-color-placeholder)]">—</span>
            }
            // `visible` 是**唯一**的显隐判据（`system_menu.status` 已由迁移
            // `20261124.120000` 删除）。判据与写入补丁都走 `menu-visible.mjs`，
            // 与视图表单的「导航栏显示」是同一份实现 —— 两边曾经各写一份，
            // 结果是「列表能改、表单改不了」。没有改权限的人只能看标签。
            const shown = menuVisibleOf(rowData)
            if (!checkPermi(['system:menu:update'])) {
                return shown ? (
                    <UiTag size="small" type="success">
                        显示
                    </UiTag>
                ) : (
                    <UiTag size="small" type="info">
                        隐藏
                    </UiTag>
                )
            }
            // 有权限的人直接在这里切 —— 这条写的是 `visible`，与导航读的是同一列。
            // 旧界面把开关挂在 `status` 上，于是「打开了却不出现」（2083 地区管理的原症状）。
            return (
                <UiSwitch
                    model-value={shown}
                    loading={menuVisibleUpdating[rowData.id]}
                    class="ml-4px"
                    onChange={(val) => handleVisibleChanged(rowData, val)}
                />
            )
        }
    },
    {
        key: 'operations',
        title: '操作',
        align: 'center',
        width: 160,
        fixed: TableV2FixedDir.RIGHT,
        cellRenderer: ({ rowData }) => {
            // 定义按钮列表
            const buttons: VNode[] = []
            // 检查权限并添加按钮
            if (checkPermi(['system:menu:update'])) {
                buttons.push(
                    <UiButton key="edit" link type="primary" onClick={() => openForm('update', rowData.id)}>
                        修改
                    </UiButton>
                )
            }
            if (checkPermi(['system:menu:create'])) {
                buttons.push(
                    <UiButton
                        key="create"
                        link
                        type="primary"
                        onClick={() => openForm('create', undefined, rowData.id)}
                    >
                        新增
                    </UiButton>
                )
            }
            if (checkPermi(['system:menu:delete'])) {
                buttons.push(
                    <UiButton key="delete" link type="danger" onClick={() => handleDelete(rowData.id)}>
                        删除
                    </UiButton>
                )
            }
            // 如果没有权限，返回 null
            if (buttons.length === 0) {
                return null
            }
            // 渲染按钮列表
            return <>{buttons}</>
        }
    }
]
const { wsCache } = useCache()
const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗
const loading = ref(true) // 列表的加载中
const list = ref<any[]>([]) // 列表的数据
const queryParams = reactive({
    name: undefined
})
const queryFormRef = ref() // 搜索的表单
const isExpandAll = ref(false) // 是否展开，默认全部折叠
const refreshTable = ref(true) // 重新渲染表格状态
// 添加展开行控制
const expandedRowKeys = ref<Array<number | string>>([])
/** 查询列表 */
const getList = async () => {
    loading.value = true
    try {
        const data = await menuService.getMenuList(queryParams)
        list.value = listToTree(data)
    } finally {
        loading.value = false
    }
}
/** 搜索按钮操作 */
const handleQuery = () => {
    getList()
}
/** 重置按钮操作 */
const resetQuery = () => {
    queryFormRef.value.resetFields()
    handleQuery()
}
/** 添加/修改操作 */
const formRef = ref()
// 编号一律按字符串透传（`system_menu.id` 是 `BIGINT`，19 位编号过 `Number` 会丢位）。
const openForm = (type: string, id?: number | string, parentId?: number | string) => {
    formRef.value.open(type, id, parentId)
}
/** 展开/折叠操作 */
const toggleExpandAll = () => {
    if (!isExpandAll.value) {
        // 展开所有
        expandedRowKeys.value = list.value.map((item) => item.id)
    } else {
        // 折叠所有
        expandedRowKeys.value = []
    }
    isExpandAll.value = !isExpandAll.value
}
/** 刷新视图缓存按钮操作 */
const refreshMenu = async () => {
    try {
        await message.confirm('即将更新缓存刷新浏览器！', '刷新视图缓存')
        // 清空，从而触发刷新
        wsCache.delete(CACHE_KEY.USER)
        wsCache.delete(CACHE_KEY.ROLE_ROUTERS)
        // 刷新浏览器
        location.reload()
    } catch { }
}
/** 删除按钮操作 */
const handleDelete = async (id: number | string) => {
    try {
        // 删除的二次确认
        await message.delConfirm()
        // 发起删除
        await menuService.deleteMenu(id)
        message.success(t('common.delSuccess'))
        // 刷新列表
        await getList()
    } catch { }
}
/**
 * 切换「导航栏显示」（`visible`）。
 *
 * 这是**唯一**的显隐写入口：`visible = true` 进导航，`false` 是详情页
 * （路由与授权都还在，只是不进导航）。旧界面写的是 `status`，而导航只读 `visible`
 * —— 两列各写各的，于是「管理员打开了、侧栏还是不出现」。
 *
 * 后台侧栏与移动导航条读的是同一份菜单项（`useAppShell` 算一次的 `MENU_ITEMS`），
 * 所以这里改一次两端同时生效，不存在「PC 显示、手机隐藏」的第二套开关。
 */
const menuVisibleUpdating = ref<Record<string, boolean>>({}) // 显隐更新中的 menu 映射。key：视图编号，value：是否更新中
const handleVisibleChanged = async (row: MenuVO, value: unknown) => {
    // 0. 开关回调可能是 `'false'` / `0` 这类非布尔值：归一与读值同一份判据
    //    （`Boolean('false')` 是 `true`，直接透传会把「关」写成「开」）。
    const val = menuVisibleOf({ visible: value })
    // 1. 标记 menu.id 更新中
    menuVisibleUpdating.value[row.id] = true
    try {
        // 2. 发起更新显隐：补丁由 `menuVisiblePatch` 统一产出，
        //    视图表单保存时写的也是同一列（`updateMenu` 只提交可编辑字段）。
        await menuService.updateMenu(menuVisiblePatch(row.id, val))
        row.visible = val
        wsCache.delete(CACHE_KEY.ROLE_ROUTERS)
    } finally {
        // 3. 标记 menu.id 更新完成
        menuVisibleUpdating.value[row.id] = false
    }
}
/** 初始化 **/
onMounted(() => {
    getList()
})
</script>
