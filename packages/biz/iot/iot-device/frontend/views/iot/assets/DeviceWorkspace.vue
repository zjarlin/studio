<!--
  产品/设备一页化：左产品树、右设备列表。
  产品分类只是产品树的筛选字段，设备分类只是设备列表的筛选字段，两者都不是树层级。

  行内只常驻「编辑」「删除」两个基础动作；物模型、连接、点位、试读都在「编辑」工作台里，
  行上不再放第二份入口。产品树也一样：右键与「⋯」菜单已移除，同一个动作只在一个地方可点。

  组件是可复用的单协议定义，不属于任何产品，所以它在产品栏上方单独开一个入口；
  产品与设备只在「组件」页签里勾选它，不在产品行上再放一份组件管理入口。
-->

<template>
    <!--
      服务没装配时（市场里把「物联网产品与设备」卸掉）必须明说，不能画空态。
      空态说的是「你还没有数据」——那句话在这里是假的：数据在，只是取数的实现被卸了。
      用户看到「还没有产品」会去建产品，建完还是空的，只会以为数据丢了。
    -->
    <div v-if="!service" class="assets-unavailable">
        <el-empty description="「物联网产品与设备」未启用" :image-size="96">
            <span class="assets-pane__hint">
                这个页面的取数与保存由该功能包提供，它当前没有装配。
            </span>
            <span class="assets-pane__hint">请在右上角「插件市场」里装上它，再回到这一页。</span>
        </el-empty>
    </div>
    <div v-else class="assets-layout">
        <section class="assets-pane assets-pane--products">
            <header class="assets-pane__head">
                <div class="assets-pane__title">
                    <strong>产品</strong>
                    <span v-if="productCountText" class="assets-pane__count">{{ productCountText }}</span>
                </div>
                <div class="assets-pane__head-actions">
                    <!--
              工具按钮由别的功能包贡献（组件库属于「装配」包）：装上去就有，卸掉就消失，
              本包不需要 import 它，也就不再被它绑死。渲染顺序已由贡献点的 `order` 排好。
            -->
                    <component :is="tool.component" v-for="tool in workspaceTools" :key="tool.id" />
                    <el-button type="primary" plain size="small" @click="openProduct('create')">
                        <el-icon class="mr-5px">
                            <Plus />
                        </el-icon>新增产品
                    </el-button>
                </div>
            </header>
            <div class="assets-pane__filters">
                <!-- 产品与设备共用同一个分类级联器：分类有层级，控件只维护一份。 -->
                <TreeCascader v-model="productCategoryId" class="assets-pane__filter" :options="productCategoryTree"
                    aria-label="按产品分类筛选" />
                <el-input v-model="productKeyword" clearable placeholder="搜索产品名称" />
                <!-- 分类是产品的筛选字段，不是独立菜单：维护入口与筛选器同一行，不进第二行。 -->
                <el-button class="assets-pane__filter-link" text :icon="Setting" aria-label="管理产品分类"
                    @click="openCategory('product')" />
            </div>
            <el-scrollbar v-loading="productLoading" class="assets-pane__body">
                <!-- 与右栏一致：筛掉的和本来就没有是两件事，给的下一步也不同。 -->
                <el-empty v-if="!productRows.length && productFiltered" description="没有符合筛选的产品" :image-size="72">
                    <el-button size="small" @click="clearProductFilters">清空筛选条件</el-button>
                </el-empty>
                <!-- 头部已有「新增产品」，空态不再放第二个按钮。 -->
                <el-empty v-else-if="!productRows.length" description="还没有产品" :image-size="72">
                    <span class="assets-pane__hint">用右上角「新增产品」创建第一个</span>
                </el-empty>
                <el-tree v-else ref="productTreeRef" :data="productRows" :expand-on-click-node="false" highlight-current
                    node-key="id" :props="{ label: 'name', children: 'children' }" @node-click="selectProduct">
                    <template #default="{ data }">
                        <span class="product-node" :class="{ 'product-node--active': data.id === productId }">
                            <span class="product-node__name" :title="data.name">{{ data.name }}</span>
                            <span class="product-node__badge">{{ deviceCountOf(data) }}</span>
                            <!--
                产品行只有编辑与删除：物模型、连接、点位、试读都收在「编辑」工作台里，
                行上再给一份就是同一动作两处可点。按钮常驻并带可见轮廓与文字提示，
                不能依赖「悬停才显形」或纯图标：图标加载失败时隐形但可点的区域最难排查。
              -->
                            <span class="product-node__actions" @click.stop>
                                <button type="button" class="product-node__action" title="编辑"
                                    :aria-label="`编辑产品 ${data.name}`" @click.stop="editProductNode(data)">
                                    <el-icon :size="14">
                                        <Edit />
                                    </el-icon>
                                </button>
                                <button type="button" class="product-node__action product-node__action--danger"
                                    title="删除" :aria-label="`删除产品 ${data.name}`" @click.stop="removeProductNode(data)">
                                    <el-icon :size="14">
                                        <Delete />
                                    </el-icon>
                                </button>
                            </span>
                        </span>
                    </template>
                </el-tree>
            </el-scrollbar>
        </section>

        <section class="assets-pane assets-pane--devices">
            <header class="assets-pane__head">
                <div class="assets-pane__title">
                    <strong>设备</strong>
                    <span v-if="selectedProduct" class="assets-pane__subject">{{ selectedProduct.name }}</span>
                    <span v-else class="assets-pane__subject assets-pane__subject--muted">未选择产品</span>
                    <span v-if="deviceCountText" class="assets-pane__count">{{ deviceCountText }}</span>
                </div>
                <el-button type="primary" plain size="small" :disabled="!productId" @click="createDeviceUnderProduct()">
                    <el-icon class="mr-5px">
                        <Plus />
                    </el-icon>新增设备
                </el-button>
            </header>
            <div class="assets-pane__filters">
                <!-- 与产品栏同一个级联器：换的只是数据源与筛选归属，控件实现不复制。 -->
                <TreeCascader v-model="deviceCategoryId" class="assets-pane__filter" :options="deviceCategoryTree"
                    aria-label="按设备分类筛选" />
                <el-input v-model="deviceKeyword" clearable placeholder="搜索设备名称" @input="scheduleDeviceReload"
                    @keyup.enter="reloadDevices" @clear="reloadDevices" />
                <el-button class="assets-pane__filter-link" text :icon="Setting" aria-label="管理设备分类"
                    @click="openCategory('device')" />
            </div>
            <el-empty v-if="!productId" class="assets-pane__blank" description="先在左侧选择一个产品" :image-size="88">
                <span class="assets-pane__hint">选中产品后，这里显示它名下的设备</span>
            </el-empty>
            <!-- 筛选命中 0 与「真的没有设备」是两件事：前者要给清空筛选，后者才是新增。 -->
            <el-empty v-else-if="!deviceLoading && !deviceTotal && deviceFiltered" class="assets-pane__blank"
                description="没有符合条件的设备" :image-size="88">
                <el-button size="small" @click="clearDeviceFilters">清空筛选条件</el-button>
            </el-empty>
            <!--
        这里不再放「新增第一台设备」：头部「新增设备」常驻，空态重复一次就是两个入口。
        空态只负责说明「为什么是空的」，动作交给唯一入口。
      -->
            <el-empty v-else-if="!deviceLoading && !deviceTotal" class="assets-pane__blank" description="该产品下还没有设备"
                :image-size="88">
                <span class="assets-pane__hint">用右上角「新增设备」把它加到这个产品下</span>
            </el-empty>
            <el-table v-else v-loading="deviceLoading" :data="deviceRows" class="assets-pane__body" height="100%">
                <el-table-column label="设备名称" min-width="200" show-overflow-tooltip>
                    <template #default="{ row }">
                        <span class="device-name">{{ row.name }}</span>
                        <small v-if="row.serialNumber" class="device-name__serial">{{ row.serialNumber }}</small>
                    </template>
                </el-table-column>
                <el-table-column label="状态" width="90" align="center">
                    <template #default="{ row }">
                        <el-tag v-if="deviceStatusTag(row.status).text" size="small"
                            :type="deviceStatusTag(row.status).type">
                            {{ deviceStatusTag(row.status).text }}
                        </el-tag>
                    </template>
                </el-table-column>
                <el-table-column label="采集启用" width="90" align="center">
                    <template #default="{ row }">
                        <el-tag size="small" :type="overviewOf(row).enabled ? 'success' : 'info'">
                            {{ overviewOf(row).enabled ? '已启用' : '未启用' }}
                        </el-tag>
                    </template>
                </el-table-column>
                <el-table-column label="连接状态" width="100" align="center">
                    <template #default="{ row }">
                        <el-tag size="small" :type="collectionTag(overviewOf(row).connectionState).type">
                            {{ collectionTag(overviewOf(row).connectionState).text }}
                        </el-tag>
                    </template>
                </el-table-column>
                <el-table-column label="版本" width="80" align="center">
                    <template #default="{ row }">{{ overviewOf(row).revision ?? '-' }}</template>
                </el-table-column>
                <el-table-column label="最近采样" min-width="170" show-overflow-tooltip>
                    <template #default="{ row }">{{ formatSampledAt(overviewOf(row).lastSampledAt) }}</template>
                </el-table-column>
                <el-table-column label="点位/异常" width="110" align="center">
                    <template #default="{ row }">
                        {{ overviewOf(row).pointCount }} /
                        <span :class="{ 'device-point-abnormal': overviewOf(row).abnormalPointCount > 0 }">
                            {{ overviewOf(row).abnormalPointCount }}
                        </span>
                    </template>
                </el-table-column>
                <el-table-column label="告警" width="120" align="center">
                    <template #default="{ row }">
                        <el-tag v-if="overviewOf(row).activeAlarmCount > 0" size="small"
                            :type="alarmTag(overviewOf(row).alarmLevel).type">
                            {{ alarmTag(overviewOf(row).alarmLevel).text }} ×{{ overviewOf(row).activeAlarmCount }}
                        </el-tag>
                        <span v-else class="text-gray-400">-</span>
                    </template>
                </el-table-column>
                <!--
          行内只常驻「编辑」「删除」这两个基础动作。
          物模型、连接、点位、试读都已经在「编辑」工作台里：行上再放一份就是重复入口，
          两个地方都能点，用户还要判断哪个才是正路。
        -->
                <el-table-column label="操作" width="130" align="right">
                    <template #default="{ row }">
                        <el-button link type="primary" @click="run('edit', row)">编辑</el-button>
                        <el-button link type="danger" @click="run('delete', row)">删除</el-button>
                    </template>
                </el-table-column>
            </el-table>
            <!-- 空态下分页条没有信息量，只会让人以为还有下一页。 -->
            <Pagination v-if="deviceTotal > 0" v-model:page="deviceQuery.pageNo" v-model:limit="deviceQuery.pageSize"
                :total="deviceTotal" @pagination="loadDevices" />
        </section>


        <IotProductDetail ref="productDetailRef" @success="loadProducts" />
        <IotDeviceDetail ref="deviceDetailRef" @success="handleDeviceSaved" />

        <!--
      产品分类 / 设备分类是筛选维度，不是独立菜单：维护入口只在筛选器旁边这一处。
      抽屉直接复用生成页组件，分类维护与生成页保持同一份实现。
    -->
        <el-drawer v-model="category.visible" :title="category.title" size="720px" destroy-on-close append-to-body
            @closed="reloadCategories">
            <CategoryManager v-if="category.visible" :kind="category.kind" />
        </el-drawer>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import IotProductDetail from './product/ProductDetail.vue'
import CategoryManager from './category/CategoryManager.vue'

import IotDeviceDetail from './device/DeviceDetail.vue'
import TreeCascader from '@ui-kit/components/tree-cascader/TreeCascader.vue'
import { Delete, Edit, Plus, Setting } from '@element-plus/icons-vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { useWorkspaceTools } from '@ui-kit/components/high-level/detail-workspace-panel/registry'
import { IOT_DEVICE_SERVICE_TOKEN, type EntityId, type EntityRecord, type TreeNode } from '../../../../shared/index.ts'
import { IotAssemblyService, type AssemblyOverviewView } from '../../../../shared/assembly.ts'
import {
    categoryIdsOf,
    categoryTreeOptions,
    categoryScope,
    deviceCountLabel,
    deviceQuery as buildDeviceQuery,
    deviceStatusTag,
    nextProductSelection,
    productCountLabel,
    resolveTargetProduct,
    selectionWhenFiltered,
    toRows
} from './asset-tree.mjs'
// 产品树的一行就是产品本身（分类只是筛选字段）：行结构由 `asset-tree` 的规则声明，
// 页面不再自己拼一个同形的 `TreeRow` 类型 —— 那种「页面里另起一个没有来源的接口」
// 在宿主 tsconfig 把本包排除时不会报错，只有独立消费方编译才炸。
import type { ProductNode } from './asset-tree.mjs'

defineOptions({ name: 'IotAssets' })

const productLoading = ref(false)
const deviceLoading = ref(false)
const products = ref<EntityRecord[]>([])
const devices = ref<EntityRecord[]>([])
const productCategories = ref<TreeNode[]>([])
const deviceCategories = ref<TreeNode[]>([])
const productCategoryId = ref<string>('')
const deviceCategoryId = ref<string>('')
const productKeyword = ref('')
const deviceKeyword = ref('')
const productId = ref<string>('')
const deviceTotal = ref(0)
const deviceQuery = reactive({ pageNo: 1, pageSize: 10 })
const productTreeRef = ref()
const productDetailRef = ref()
const deviceDetailRef = ref()
// 服务是**可装卸**的：市场里装上/卸掉提供方时，容器里的绑定随之变化。
// 不带 `reactive` 的 `useService` 只在 setup 读一次，拿到的实现会在卸载后失效而页面察觉不到，
// 所以这里用 `{ reactive: true }` 的形态；每次生效变化都重新走一遍取数。
const service = useService(IOT_DEVICE_SERVICE_TOKEN, { reactive: true })
// 运行时总览是可装卸的：装配包没装时列表仍显示资产信息，采集列显示「未启用 / NONE」。
const assemblyService = useService(IotAssemblyService, { reactive: true })
const overviewRows = ref<Record<string, AssemblyOverviewView>>({})
// 工具栏由容器里的贡献点驱动：装配包装上去，组件库按钮立刻出现；卸掉立刻消失。
const workspaceTools = useWorkspaceTools()

// 级联器要带层级的选项：父分类也能选（筛整支），选完回显完整路径。
const productCategoryTree = computed(() => categoryTreeOptions(productCategories.value))
const deviceCategoryTree = computed(() => categoryTreeOptions(deviceCategories.value))

const productRows = computed<ProductNode[]>(() => {
    const scope = categoryScope(productCategories.value, productCategoryId.value)
    const text = productKeyword.value.trim().toLowerCase()
    return toRows(products.value)
        .filter((row) => !scope || categoryIdsOf(row).some((id) => scope.has(id)))
        .filter((row) => !text || row.name.toLowerCase().includes(text))
        .map((row) => ({ ...row, children: undefined }))
})

const selectedProduct = computed(() =>
    products.value.find((row) => String(row.id) === productId.value)
)
const deviceRows = computed(() => toRows(devices.value))
const productCountText = computed(() => productCountLabel(productRows.value.length, products.value.length))
const deviceCountText = computed(() => deviceCountLabel(deviceTotal.value))
/** 两栏各自的「是否带筛选」：决定空态给「清空筛选」还是「新增」。 */
const productFiltered = computed(() => !!productKeyword.value.trim() || !!productCategoryId.value)
const deviceFiltered = computed(() => !!deviceKeyword.value.trim() || !!deviceCategoryId.value)

const deviceCountOf = (row: Record<string, any>) => {
    const count = row.deviceCount
    return count === undefined || count === null || Number(count) === 0 ? '' : String(count)
}

async function loadProducts() {
    if (!service.value) return
    productLoading.value = true
    try {
        const page = await service.value.getIotProductPage({ pageNo: 1, pageSize: 200 })
        products.value = page.list ?? []
        // 只有产品真的不在了才丢弃选中；重新载入不该把用户当前看的设备列表清空。
        const kept = selectionWhenFiltered(products.value, productId.value)
        if (!kept && productId.value) {
            productId.value = ''
            devices.value = []
            deviceTotal.value = 0
        }
    } finally {
        productLoading.value = false
    }
}

async function loadDevices() {
    if (!service.value) return
    const query = buildDeviceQuery({
        productId: productId.value,
        categoryId: deviceCategoryId.value,
        keyword: deviceKeyword.value,
        pageNo: deviceQuery.pageNo,
        pageSize: deviceQuery.pageSize
    })
    if (!query) {
        devices.value = []
        deviceTotal.value = 0
        overviewRows.value = {}
        return
    }
    deviceLoading.value = true
    try {
        const page = await service.value.getIotDevicePage(query)
        devices.value = page.list ?? []
        deviceTotal.value = Number(page.total ?? 0)
        await loadOverview()
    } finally {
        deviceLoading.value = false
    }
}

/** 一次请求拿当前页所有设备的运行时总览，避免逐台打 `/latest` + `/status`。 */
async function loadOverview() {
    const ids = devices.value.map((row) => String(row.id)).filter((id) => id !== '')
    if (ids.length === 0 || !assemblyService.value) {
        overviewRows.value = {}
        return
    }
    try {
        const rows = await assemblyService.value.overview(ids)
        overviewRows.value = Object.fromEntries(rows.map((row) => [row.deviceId, row]))
    } catch {
        // 采集运行时没起来不该让设备台账整页空白：列上会显示兜底的「未启用 / NONE」。
        overviewRows.value = {}
    }
}

function overviewOf(row: EntityRecord): AssemblyOverviewView {
    return overviewRows.value[String(row.id)] ?? {
        deviceId: String(row.id),
        enabled: false,
        revision: null,
        connectionState: 'NONE',
        lastSampledAt: null,
        pointCount: 0,
        abnormalPointCount: 0,
        activeAlarmCount: 0,
        alarmLevel: null,
    }
}

/** 告警级别口径与告警记录页一致：1 提示 INFO / 3 警告 WARN / 5 错误 ERROR。 */
function alarmTag(level: string | null): { text: string; type: string } {
    switch (level) {
        case '5': return { text: '错误 ERROR', type: 'danger' }
        case '3': return { text: '警告 WARN', type: 'warning' }
        case '1': return { text: '提示 INFO', type: 'primary' }
        default: return { text: '告警', type: 'info' }
    }
}

function collectionTag(state: string): { text: string; type: string } {
    switch (state) {
        case 'RUNNING': return { text: '运行中', type: 'success' }
        case 'WAITING': return { text: '等待采集', type: 'warning' }
        case 'STALE':
        case 'ERROR': return { text: '已离线', type: 'danger' }
        case 'DISABLED': return { text: '已停用', type: 'info' }
        default: return { text: state || '未知', type: 'info' }
    }
}

function formatSampledAt(value: string | null): string {
    if (!value) return '-'
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

// 设备关键词与产品关键词保持同一种手感：边输边查，不用先点按钮或回车。
// 停顿 300ms 才发请求，连续输入只打一次后端；回车/清空立即生效。
let deviceKeywordTimer: ReturnType<typeof setTimeout> | undefined

function reloadDevices() {
    if (deviceKeywordTimer) clearTimeout(deviceKeywordTimer)
    deviceKeywordTimer = undefined
    deviceQuery.pageNo = 1
    loadDevices()
}

function scheduleDeviceReload() {
    if (deviceKeywordTimer) clearTimeout(deviceKeywordTimer)
    deviceKeywordTimer = setTimeout(reloadDevices, 300)
}

function selectProduct(row: ProductNode) {
    const state = nextProductSelection(
        { productId: productId.value, deviceKeyword: deviceKeyword.value, deviceCategoryId: deviceCategoryId.value },
        row.id
    )
    if (state === undefined) return
    const changed = state.productId !== productId.value
    productId.value = state.productId
    deviceKeyword.value = state.deviceKeyword
    deviceCategoryId.value = state.deviceCategoryId
    // 选中也可能来自代码，树的高亮只跟点击走，这里显式同步一次。
    productTreeRef.value?.setCurrentKey?.(state.productId)
    if (changed) reloadDevices()
}

// 产品筛选只改变「树里显示哪些产品」。当前选中的产品即使被筛掉也保留上下文，
// 否则用户一敲关键词，右侧设备就被清空，看起来像数据丢了。
// 关键词走 input 事件而不是 watch：切换产品时程序化清空关键词不该再打一次请求。
watch(deviceCategoryId, reloadDevices)
onBeforeUnmount(() => {
    if (deviceKeywordTimer) clearTimeout(deviceKeywordTimer)
})

function clearProductFilters() {
    productKeyword.value = ''
    productCategoryId.value = ''
}

function clearDeviceFilters() {
    deviceKeyword.value = ''
    deviceCategoryId.value = ''
    reloadDevices()
}

/**
 * 节点上的编辑/删除直接作用于该行，不经过任何浮层菜单。
 *
 * 这两个按钮就在产品行上，行本身就指明了目标；不需要先把产品切成当前选中
 * （那会连带清空右栏的设备筛选），副作用比动作本身还大。
 */
function editProductNode(row: ProductNode) {
    productDetailRef.value?.open('update', row.id)
}

function removeProductNode(row: ProductNode) {
    removeProduct({ id: String(row.id), name: row.name })
}

/**
 * 设备行的两个行内动作。物模型、连接、点位、试读都在「编辑」工作台里，
 * 这里不再分派它们，避免同一动作出现第二个入口。
 */
async function run(command: 'edit' | 'delete', deviceRow: Record<string, any>) {
    if (command === 'edit') {
        deviceDetailRef.value?.open('update', deviceRow.id)
        return
    }
    await removeDevice(deviceRow)
}

// 新增设备后把归属产品落到装配上：设备所属产品只能通过装配接口修改。
const pendingProductId = ref('')

/**
 * 头部「新增设备」：这是新增设备唯一的可见入口。
 *
 * 参数只接受调用方显式给的产品编号（如菜单命令）；模板里必须写成
 * `createDeviceUnderProduct()`——否则 Vue 会把 MouseEvent 当 target 传进来，
 * 设备建好了却归不到产品。传进来的值类型不对时一律退回当前选中的产品。
 */
function createDeviceUnderProduct(target?: EntityId) {
    const id = resolveTargetProduct(target, productId.value)
    if (!id) return
    deviceDetailRef.value?.open('create')
    pendingProductId.value = id
}

async function handleDeviceSaved(savedId?: EntityId) {
    if (!service.value) return
    if (savedId !== undefined && pendingProductId.value) {
        const product = pendingProductId.value
        pendingProductId.value = ''
        try {
            const view = await service.value.getIotDeviceAssembly(savedId)
            await service.value.applyIotDeviceProduct({
                deviceId: savedId,
                productId: product,
                expectedRevision: view.revision
            })
            ElMessage.success('设备已创建并归入该产品')
        } catch (error: any) {
            ElMessage.warning(`设备已创建，但归入产品失败：${error?.message ?? '请在装配页手动选择产品'}`)
        }
    }
    await Promise.all([loadProducts(), loadDevices()])
}

async function removeProduct(subject: { id: string; name: string }) {
    if (!service.value) return
    // 取消确认不是失败：吞掉 MessageBox 的 reject，避免按钮直连时抛未处理异常。
    const confirmed = await ElMessageBox.confirm(
        `删除产品“${subject.name}”？其下的设备会保留。`,
        '删除产品'
    ).then(() => true, () => false)
    if (!confirmed) return
    await service.value.deleteIotProduct(subject.id)
    ElMessage.success('产品已删除')
    await loadProducts()
}

async function removeDevice(row: Record<string, any>) {
    if (!service.value) return
    const confirmed = await ElMessageBox.confirm(
        `删除设备“${row.name}”？历史数据保留。`,
        '删除设备'
    ).then(() => true, () => false)
    if (!confirmed) return
    await service.value.deleteIotDevice(row.id)
    ElMessage.success('设备已删除')
    await loadDevices()
}

const category = reactive({
    visible: false,
    kind: 'product' as 'product' | 'device',
    title: '管理产品分类'
})

function openCategory(kind: 'product' | 'device') {
    category.kind = kind
    category.title = kind === 'product' ? '管理产品分类' : '管理设备分类'
    category.visible = true
}

async function reloadCategories() {
    if (!service.value) return
    const [productTree, deviceTree] = await Promise.all([
        service.value.getIotProductCategoryTree(),
        service.value.getIotDeviceCategoryTree()
    ])
    productCategories.value = productTree ?? []
    deviceCategories.value = deviceTree ?? []
}

function openProduct(mode: 'create' | 'update', id?: EntityId) {
    productDetailRef.value?.open(mode, id)
}

async function bootstrap() {
    if (!service.value) return
    await reloadCategories()
    await loadProducts()
    // 首个产品自动选中，用户打开页面即看到可操作的设备列表。
    if (!productId.value && productRows.value.length) {
        await nextTick()
        productId.value = productRows.value[0].id
        await loadDevices()
    }
}

onMounted(bootstrap)

// 装上之后要立刻有数据，不能等用户手动刷新：热插拔的「装」必须等价于「重开这一页」。
watch(service, (next) => {
    if (!next) return
    productId.value = ''
    devices.value = []
    deviceTotal.value = 0
    bootstrap()
})
</script>

<style scoped>
.assets-layout {
    display: grid;
    grid-template-columns: minmax(280px, 360px) minmax(0, 1fr);
    gap: 16px;
    /* 高度跟宿主布局变量对齐，不再写死像素；两个栏位都只在自己内部滚动。 */
    height: calc(100vh - var(--top-tool-height) - var(--tags-view-height) - var(--app-content-padding) - var(--app-content-padding));
    min-height: 420px;
    position: relative;
}

/* 窄屏先把产品栏收窄，但不越过「产品名还能认出前 12 个字」的宽度。 */
@media (max-width: 1400px) {
    .assets-layout {
        grid-template-columns: minmax(240px, 300px) minmax(0, 1fr);
        gap: 12px;
    }
}

/* 更窄时改成按比例分栏：产品栏不再抢固定像素，两栏一起缩。 */
@media (max-width: 1100px) {
    .assets-layout {
        grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
    }
}

.assets-pane {
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--el-bg-color);
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
    padding: 12px 16px;
}

.assets-pane__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
}

.assets-pane__head-actions {
    display: flex;
    align-items: center;
    gap: 8px;
}

.assets-pane__title {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
}

.assets-pane__subject {
    color: var(--el-text-color-secondary);
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.assets-pane__subject--muted {
    color: var(--el-text-color-placeholder);
}

.assets-pane__count {
    flex: 0 0 auto;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
}

.assets-pane__blank {
    flex: 1 1 auto;
    min-height: 0;
}

.assets-pane__hint {
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

/*
 * 一行三件：分类级联器 + 搜索框 + 管理分类图标按钮。
 * 不换行是硬要求：筛完分类还要滑到第二行找维护入口，等于把同一个筛选区拆成两层。
 * 空间不够时先收窄级联器和搜索框，图标按钮保持完整可点。
 */
.assets-pane__filters {
    display: flex;
    flex-wrap: nowrap;
    gap: 8px;
    margin-bottom: 12px;
}

/*
 * 分类级联器是这一行的第一件：可压缩到 110px，再窄连面包屑都读不全。
 * 选中的路径已在控件内整段省略，宽度不够时优先让搜索框让位。
 */
.assets-pane__filter {
    flex: 0 1 150px;
    min-width: 110px;
    width: 150px;
}

/*
 * 只管本行的搜索框：直接子级是搜索框，级联器内部的 el-input 不该被当成同级的弹性项。
 */
.assets-pane__filters>.el-input {
    flex: 1 1 100px;
    min-width: 0;
}

.assets-pane__body {
    flex: 1 1 auto;
    min-height: 0;
}

/* min-width:0 是省略号生效的前提：flex 子项默认不会收缩到内容宽度以下。 */
.product-node {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    min-width: 0;
}

.product-node__name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.product-node__badge {
    flex: 0 0 auto;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
}

/*
 * 行级动作（编辑/删除）：常驻可见并带边框底色，悬停该行或聚焦时提亮。
 * 不做「默认透明、悬停才出现」——隐形但可点的区域会截走本该选中该行的点击；
 * 也不让按钮只剩一层透明背景：图标万一渲染失败，至少要能看出这里有两个按钮。
 */
.product-node__actions {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    opacity: 0.85;
    transition: opacity 0.15s ease;
}

.el-tree-node__content:hover .product-node__actions,
.product-node__actions:focus-within,
.product-node--active .product-node__actions {
    opacity: 1;
}

.product-node__action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 4px;
    background: var(--el-fill-color-light);
    color: var(--el-text-color-regular);
    cursor: pointer;
}

.product-node__action:hover {
    background: var(--el-fill-color);
    border-color: var(--el-color-primary-light-7);
    color: var(--el-color-primary);
}

.product-node__action--danger:hover {
    border-color: var(--el-color-danger-light-7);
    color: var(--el-color-danger);
}

.product-node__action:focus-visible {
    outline: 2px solid var(--el-color-primary);
    outline-offset: 1px;
}

.device-name__serial {
    display: block;
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.device-point-abnormal {
    margin-left: 4px;
    color: var(--el-color-danger);
    font-size: 12px;
}

/*
 * 「管理分类」是筛选器行尾的图标按钮，不是另一个动作区：必须跟筛选器同一行，
 * 不许换行掉到第二行。按压区按 24px 给足可点面积。
 */
.assets-pane__filter-link {
    flex: 0 0 auto;
    width: 24px;
    height: 24px;
    padding: 0;
    color: var(--el-text-color-secondary);
}

.assets-pane__filter-link:hover {
    color: var(--el-color-primary);
}
</style>
