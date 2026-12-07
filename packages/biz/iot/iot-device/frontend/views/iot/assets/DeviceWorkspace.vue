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
                <el-input v-model="productKeyword" clearable placeholder="搜索产品名称" @input="scheduleProductReload"
                    @keyup.enter="reloadProducts" @clear="reloadProducts" />
                <!-- 分类是产品的筛选字段，不是独立菜单：维护入口与筛选器同一行，不进第二行。 -->
                <el-button class="assets-pane__filter-link" text :icon="Setting" aria-label="管理产品分类"
                    @click="openCategory('product')" />
            </div>
            <el-scrollbar v-loading="productLoading" class="assets-pane__body">
                <!--
                  截断提示必须压在这些空态之前：
                  有命中但拿不全时，下面那句「还没有产品」是假的；先让用户知道「还有更多」。
                -->
                <div v-if="productTruncated" class="assets-pane__truncated">
                    仅显示前 {{ products.length }} 个，共 {{ productMatchedTotal }} 个，请用搜索缩小范围
                </div>
                <!-- 与右栏一致：筛掉的和本来就没有是两件事，给的下一步也不同。 -->
                <el-empty v-if="!productRows.length && productFiltered" description="没有符合筛选的产品" :image-size="72">
                    <el-button size="small" @click="clearProductFilters">清空筛选条件</el-button>
                </el-empty>
                <!-- 头部已有「新增产品」，空态不再放第二个按钮。 -->
                <el-empty v-else-if="!productRows.length" description="还没有产品" :image-size="72">
                    <span class="assets-pane__hint">用右上角「新增产品」创建第一个</span>
                </el-empty>
                <el-tree v-if="productRows.length" ref="productTreeRef" :data="productRows" :expand-on-click-node="false"
                    highlight-current node-key="id" :props="{ label: 'name', children: 'children' }"
                    @node-click="selectProduct">
                    <template #default="{ data }">
                        <span class="product-node" :class="{ 'product-node--active': data.id === productId }">
                            <span class="product-node__text">
                                <span class="product-node__name" :title="data.name">{{ data.name }}</span>
                                <!-- 型号与协议只在有值时出副行，避免每行挂一条没有内容的占位。 -->
                                <span v-if="data.subtitle" class="product-node__subtitle"
                                    :title="data.subtitle">{{ data.subtitle }}</span>
                            </span>
                            <!--
                              有 devices[] 时给「在线 / 总数」；只有 deviceCount 时退回台数。
                              0 台走前者，显示「0 / 0 在线」，不再与「没有数据」同形。
                            -->
                            <span v-if="data.deviceStats || deviceCountOf(data)" class="product-node__badge">{{
                                data.deviceStats || deviceCountOf(data) }}</span>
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
                    <span v-else-if="selectedProductName" class="assets-pane__subject">{{ selectedProductName }}</span>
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
                <!--
                  连接状态筛选与启用状态不是同一个问题：这里筛的是运行时写入的
                  ONLINE / OFFLINE / HEARTBEAT_LOST / DATA_ABNORMAL，不是 common_status。
                  清空后省略参数，后端按原口径返回全部连接状态。
                -->
                <el-select v-model="deviceConnectionStatus" class="assets-pane__status-filter" clearable
                    placeholder="全部状态" aria-label="按连接状态筛选">
                    <el-option v-for="item in deviceConnectionOptions" :key="item.value" :label="item.label"
                        :value="item.value" />
                </el-select>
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
            <!--
              批量操作只在当前页内成立：选中集合随「换产品 / 换筛选 / 翻页」清空，
              避免用户勾了第 1 页、翻到第 3 页后按一次删除却把看不见的行也删掉。
            -->
            <div v-if="deviceRows.length" class="assets-pane__bulk">
                <span class="assets-pane__bulk-count">已选 {{ checkedDeviceIds.length }} 台</span>
                <el-button size="small" type="danger" plain :disabled="!checkedDeviceIds.length"
                    :loading="batchRemoving" @click="removeCheckedDevices">
                    <el-icon class="mr-5px">
                        <Delete />
                    </el-icon>批量删除
                </el-button>
            </div>
            <!-- 首次进入时还没有行，但加载指示要在表格里出现，否则右栏是一片空白。 -->
            <el-table v-if="deviceRows.length || deviceLoading" ref="deviceTableRef" v-loading="deviceLoading"
                :data="deviceRows"
                class="assets-pane__body" height="100%" row-key="id" @selection-change="onDeviceSelectionChange">
                <el-table-column type="selection" width="46" />
                <el-table-column label="设备名称" min-width="200" show-overflow-tooltip>
                    <template #default="{ row }">
                        <span class="device-name">{{ row.name }}</span>
                        <small v-if="row.serialNumber" class="device-name__serial">{{ row.serialNumber }}</small>
                    </template>
                </el-table-column>
                <!--
                  连接状态与启用状态是两件事：前者来自 deviceStatus（运行时写入的四态），
                  后者来自 status（common_status 字典）。合成一列会让「启用但掉线」的设备
                  看起来一切正常，现场要找的恰好是这一台。
                -->
                <el-table-column label="连接状态" width="112" align="center">
                    <template #default="{ row }">
                        <el-tag v-if="deviceConnectionStatusTag(row.deviceStatus).text" size="small"
                            :type="deviceConnectionStatusTag(row.deviceStatus).type">
                            {{ deviceConnectionStatusTag(row.deviceStatus).text }}
                        </el-tag>
                    </template>
                </el-table-column>
                <!--
                  列名只能是「最后上线」：数据源是 onlineTime（库注释：最后上线时间）。
                  activeTime 是设备激活时间、offlineTime 是最后离线时间，都不能顶替；
                  真正的「最后上报时刻」要读采集点位的最近采样，属于后端补字段，
                  本轮不拿别的列伪装。
                -->
                <el-table-column label="最后上线" width="140">
                    <template #default="{ row }">
                        <span class="device-last-online" :title="row.onlineTime || '暂无上线记录'">
                            {{ lastOnlineText(row.onlineTime) || '—' }}
                        </span>
                    </template>
                </el-table-column>
                <el-table-column label="启用状态" width="92" align="center">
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
    deviceConnectionStatusTag,
    deviceCountLabel,
    deviceQuery as buildDeviceQuery,
    deviceStatusTag,
    DEVICE_CONNECTION_OPTIONS,
    lastOnlineText,
    nextProductSelection,
    productCountLabel,
    productDeviceStats,
    productSubtitle,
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
// 连接状态筛选：空串表示「全部状态」，参数会从请求里省略。
const deviceConnectionStatus = ref<string>('')
const deviceConnectionOptions = DEVICE_CONNECTION_OPTIONS
const productKeyword = ref('')
const deviceKeyword = ref('')
const productId = ref<string>('')
// 后端按当前关键词命中的产品总数（`page.total`）。不能用返回数组的长度顶替 ——
// 列表按 pageSize 截断时那个长度会小得多，标题于是把「我拿到了 200 条」
// 说成「你只有 200 个」。
const productMatchedTotal = ref(0)
const deviceTotal = ref(0)
const deviceQuery = reactive({ pageNo: 1, pageSize: 10 })
const productTreeRef = ref()
const productDetailRef = ref()
const deviceDetailRef = ref()
const deviceTableRef = ref()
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

/**
 * 产品树的行。
 *
 * 关键词由后端按 `name` 过滤（产品可能上千条，前端的全量列表根本装不下）；
 * 分类仍是前端按「选中分类及其子分类」筛 —— 后端 `categoryId` 是同列等值比较，
 * 不展开子树，改用它会让「选父分类看整支」的既有语义悄悄改变。
 */
const productRows = computed<ProductNode[]>(() => {
    const scope = categoryScope(productCategories.value, productCategoryId.value)
    return toRows(products.value)
        .filter((row) => !scope || categoryIdsOf(row).some((id) => scope.has(id)))
        .map((row) => ({
            ...row,
            children: undefined,
            subtitle: productSubtitle(row),
            deviceStats: productDeviceStats(row)
        }))
})

/**
 * 当前选中的产品。
 *
 * 关键词搜索后 `products` 只装命中行，选中产品可能不在里面；这时用
 * `selectedProductName` 补名称，右栏标题不能变成「未选择产品」。
 */
const selectedProduct = computed(() =>
    products.value.find((row) => String(row.id) === productId.value)
)
/**
 * 选中产品的显示名称。
 *
 * 关键词搜索后 `products` 只装命中行，选中产品可能不在里面；右栏标题不能因此
 * 变回「未选择产品」。这里只保存文本，不把整行回填进树，避免「未命中的行」
 * 混进筛选结果与截断计数。
 */
const selectedProductName = ref('')
const deviceRows = computed(() => toRows(devices.value))
/** 当前页勾选的设备编号；只保存字符串，避免 bigint 走 Number 丢精度。 */
const checkedDeviceIds = ref<string[]>([])
const batchRemoving = ref(false)
const productCountText = computed(() => productCountLabel(productRows.value.length, productMatchedTotal.value))
/** 关键词命中数超过实际拿到的行数：说明后端还有没显示出来的产品。 */
const productTruncated = computed(() => productMatchedTotal.value > products.value.length)
const deviceCountText = computed(() => deviceCountLabel(deviceTotal.value))
/** 两栏各自的「是否带筛选」：决定空态给「清空筛选」还是「新增」。 */
/**
 * 产品栏是否处在筛选态。
 *
 * 关键词与分类都会改变树里有哪些行：关键词由后端按 `name` 过滤，分类在前端按子树过滤。
 * 两者任一非空都要给「没有符合筛选的产品」，不能把「筛掉了」说成「还没有产品」。
 */
const productFiltered = computed(() => !!productKeyword.value.trim() || !!productCategoryId.value)
const deviceFiltered = computed(
    () => !!deviceKeyword.value.trim() || !!deviceCategoryId.value || !!deviceConnectionStatus.value
)

const deviceCountOf = (row: Record<string, any>) => {
    const count = row.deviceCount
    return count === undefined || count === null || Number(count) === 0 ? '' : String(count)
}

/**
 * 产品树请求序号：连续输入关键词时旧响应可能晚于新响应到达，
 * 若不丢旧响应，用户会看到上一次关键词的结果。
 */
let productRequestSeq = 0

async function loadProducts() {
    if (!service.value) return
    const seq = ++productRequestSeq
    productLoading.value = true
    try {
        const keyword = productKeyword.value.trim()
        const page = await service.value.getIotProductPage({
            pageNo: 1,
            pageSize: PRODUCT_PAGE_SIZE,
            ...(keyword ? { name: keyword } : {})
        })
        if (seq !== productRequestSeq) return
        products.value = page.list ?? []
        productMatchedTotal.value = Number(page.total ?? products.value.length)
        // 关键词非空时命中的行可能不含当前选中产品，但它仍然存在：
        // selectionWhenFiltered 保留选中，名称在这里按 id 单独补一次。
        const kept = selectionWhenFiltered(products.value, productId.value, { keyword })
        if (kept && !selectedProduct.value) {
            await refreshSelectedProductName(kept, seq)
        }
        if (!kept && productId.value) {
            productId.value = ''
            selectedProductName.value = ''
            devices.value = []
            deviceTotal.value = 0
        }
    } finally {
        if (seq === productRequestSeq) productLoading.value = false
    }
}

/**
 * 按编号补取被关键词隐藏的选中产品名称。
 *
 * 只补名称，不把整行塞回 `products`：那会让筛选后的树里多出一行「没命中」的产品，
 * 也会让截断计数失真。补取失败时保留旧名称，不把右栏标题清空。
 */
async function refreshSelectedProductName(id: string, seq: number) {
    if (!service.value) return
    try {
        const row = await service.value.getIotProduct(id)
        if (seq !== productRequestSeq) return
        selectedProductName.value = String(row?.name ?? id)
    } catch {
        if (seq === productRequestSeq) selectedProductName.value ||= id
    }
}

async function loadDevices() {
    if (!service.value) return
    const query = buildDeviceQuery({
        productId: productId.value,
        categoryId: deviceCategoryId.value,
        keyword: deviceKeyword.value,
        deviceStatus: deviceConnectionStatus.value,
        pageNo: deviceQuery.pageNo,
        pageSize: deviceQuery.pageSize
    })
    // 数据集要变了：先把勾选清掉，删除按钮不能继续对上一批行生效。
    clearDeviceSelection()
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

/** el-table 的勾选回调：只留编号。 */
function onDeviceSelectionChange(rows: Record<string, any>[]) {
    checkedDeviceIds.value = rows.map((row) => String(row.id))
}

function clearDeviceSelection() {
    checkedDeviceIds.value = []
    deviceTableRef.value?.clearSelection?.()
}

/**
 * 批量删除当前页勾选的设备。
 *
 * 确认文案带数量，和分类维护的「删除选中的 N 个」同一手感；按钮与单条删除共用
 * `deleteIotDeviceList`，请求参数形状见 `shared/http-service.ts` 的注释。
 * 删除后重新取当前页，页码若因删空而越界，回退到最后一页。
 */
async function removeCheckedDevices() {
    if (!service.value || !checkedDeviceIds.value.length) return
    const ids = [...checkedDeviceIds.value]
    const confirmed = await ElMessageBox.confirm(
        `删除选中的 ${ids.length} 台设备？历史数据保留。`,
        '批量删除设备'
    ).then(() => true, () => false)
    if (!confirmed) return
    batchRemoving.value = true
    try {
        await service.value.deleteIotDeviceList(ids)
        ElMessage.success(`已删除 ${ids.length} 台设备`)
        await loadDevices()
        // 删除可能把当前页删空（例如最后一页整页删掉）。用后端返回的总数判断，
        // 不再拿「总数减本次数量」预估 —— 别的会话可能同时删了行，预估会停在空页。
        while (deviceQuery.pageNo > 1 && !deviceRows.value.length && deviceTotal.value > 0) {
            deviceQuery.pageNo -= 1
            await loadDevices()
        }
        // 全删光时页码也回到起点，下次新增设备不会落在越界页上。
        if (!deviceTotal.value && deviceQuery.pageNo !== 1) deviceQuery.pageNo = 1
    } finally {
        batchRemoving.value = false
    }
}

/** 产品树一次取多少行。超过这个数由标题上的「已截断」与关键词搜索共同兜住。 */
const PRODUCT_PAGE_SIZE = 200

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
let productKeywordTimer: ReturnType<typeof setTimeout> | undefined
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
        {
            productId: productId.value,
            deviceKeyword: deviceKeyword.value,
            deviceCategoryId: deviceCategoryId.value,
            deviceConnectionStatus: deviceConnectionStatus.value
        },
        row.id
    )
    if (state === undefined) return
    const changed = state.productId !== productId.value
    productId.value = state.productId
    selectedProductName.value = row.name
    deviceKeyword.value = state.deviceKeyword
    deviceCategoryId.value = state.deviceCategoryId
    deviceConnectionStatus.value = state.deviceConnectionStatus
    // 选中也可能来自代码，树的高亮只跟点击走，这里显式同步一次。
    productTreeRef.value?.setCurrentKey?.(state.productId)
    if (changed) reloadDevices()
}

// 产品筛选只改变「树里显示哪些产品」。当前选中的产品即使被筛掉也保留上下文，
// 否则用户一敲关键词，右侧设备就被清空，看起来像数据丢了。
// 关键词走 input 事件而不是 watch：切换产品时程序化清空关键词不该再打一次请求。
watch(deviceCategoryId, reloadDevices)
watch(deviceConnectionStatus, reloadDevices)
onBeforeUnmount(() => {
    if (productKeywordTimer) clearTimeout(productKeywordTimer)
    if (deviceKeywordTimer) clearTimeout(deviceKeywordTimer)
})

/**
 * 产品关键词搜索：只重拉左侧树，不重置右栏。
 *
 * 选中产品被关键词筛掉时保留上下文（`selectionWhenFiltered` 只在产品真被删除时丢弃），
 * 否则用户一敲关键词，右侧设备列表就被清空，看起来像数据丢了。
 */
function reloadProducts() {
    if (productKeywordTimer) clearTimeout(productKeywordTimer)
    productKeywordTimer = undefined
    loadProducts()
}

function scheduleProductReload() {
    if (productKeywordTimer) clearTimeout(productKeywordTimer)
    productKeywordTimer = setTimeout(reloadProducts, 300)
}

function clearProductFilters() {
    productKeyword.value = ''
    productCategoryId.value = ''
    reloadProducts()
}

function clearDeviceFilters() {
    deviceKeyword.value = ''
    deviceCategoryId.value = ''
    deviceConnectionStatus.value = ''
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
        selectedProductName.value = productRows.value[0].name
        await loadDevices()
    }
}

onMounted(bootstrap)

// 装上之后要立刻有数据，不能等用户手动刷新：热插拔的「装」必须等价于「重开这一页」。
watch(service, (next) => {
    if (!next) return
    productId.value = ''
    selectedProductName.value = ''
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

.assets-pane__truncated {
    margin: 0 0 8px;
    padding: 6px 10px;
    font-size: 12px;
    line-height: 1.4;
    color: var(--el-color-warning-dark-2);
    background: var(--el-color-warning-light-9);
    border: 1px solid var(--el-color-warning-light-7);
    border-radius: 4px;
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

.assets-pane__bulk {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    margin-bottom: 8px;
}

.assets-pane__bulk-count {
    color: var(--el-text-color-secondary);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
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
 * 连接状态下拉比分类级联窄一点：它的选项是四个固定短词，
 * 不需要为面包屑留 150px。与搜索框同一条「先让搜索框让位」的规则。
 */
.assets-pane__status-filter {
    flex: 0 0 116px;
    width: 116px;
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

.product-node__text {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 1.3;
}

.product-node__name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 副行是同一行的补充信息：比正文小一档，超宽同样省略，不把行撑成两行换行。 */
.product-node__subtitle {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.product-node__badge {
    flex: 0 0 auto;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
}

/*
 * 有副行的产品行给到 40px：el-tree 默认 22px 只能放下一行文字，
 * 副行会被压成和名字同一行。留出内边距后两行都读得清，行高仍低于两倍默认值太多。
 */
:deep(.el-tree-node__content) {
    height: auto;
    min-height: 40px;
    padding-top: 4px;
    padding-bottom: 4px;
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

.device-last-online {
    color: var(--el-text-color-secondary);
    font-variant-numeric: tabular-nums;
    font-size: 12px;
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
