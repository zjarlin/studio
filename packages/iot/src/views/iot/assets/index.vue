<!--
  产品/设备一页化：左产品树、右设备列表。
  产品分类只是产品树的筛选字段，设备分类只是设备列表的筛选字段，两者都不是树层级；
  产品行的编辑/删除常驻在行上，「⋯」只收纳物模型、连接与点位、试读这类装配能力
  （右键只是同一份菜单的快捷键）；设备行的操作维护该设备自身。
  编辑与删除是基础动作，任何行都不折叠进「更多」；同一动作不在两处重复给按钮。
-->
<template>
  <div class="assets-layout">
    <section class="assets-pane assets-pane--products">
      <header class="assets-pane__head">
        <div class="assets-pane__title">
          <strong>产品</strong>
          <span v-if="productCountText" class="assets-pane__count">{{ productCountText }}</span>
        </div>
        <el-button type="primary" plain size="small" @click="openProduct('create')">
          <Icon class="mr-5px" icon="ep:plus" />新增产品
        </el-button>
      </header>
      <div class="assets-pane__filters">
        <el-select
          v-model="productCategoryId"
          clearable
          filterable
          placeholder="全部分类"
          class="assets-pane__filter"
        >
          <el-option
            v-for="option in productCategoryOptions"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          />
        </el-select>
        <el-input v-model="productKeyword" clearable placeholder="搜索产品名称" />
        <!-- 分类是产品的筛选字段，不是独立菜单：维护入口就放在筛选器旁边（唯一入口）。 -->
        <el-button link type="primary" class="assets-pane__filter-link" @click="openCategory('product')">
          管理分类
        </el-button>
      </div>
      <el-scrollbar v-loading="productLoading" class="assets-pane__body">
        <!-- 与右栏一致：筛掉的和本来就没有是两件事，给的下一步也不同。 -->
        <el-empty
          v-if="!productRows.length && productFiltered"
          description="没有符合筛选的产品"
          :image-size="72"
        >
          <el-button size="small" @click="clearProductFilters">清空筛选条件</el-button>
        </el-empty>
        <!-- 头部已有「新增产品」，空态不再放第二个按钮。 -->
        <el-empty v-else-if="!productRows.length" description="还没有产品" :image-size="72">
          <span class="assets-pane__hint">用右上角「新增产品」创建第一个</span>
        </el-empty>
        <el-tree
          v-else
          ref="productTreeRef"
          :data="productRows"
          :expand-on-click-node="false"
          highlight-current
          node-key="id"
          :props="{ label: 'name', children: 'children' }"
          @node-click="selectProduct"
          @node-contextmenu="openMenuAt"
        >
          <template #default="{ data }">
            <span class="product-node" :class="{ 'product-node--active': data.id === productId }">
              <span class="product-node__name" :title="data.name">{{ data.name }}</span>
              <span class="product-node__badge">{{ deviceCountOf(data) }}</span>
              <!--
                编辑、删除常驻在节点上，不要折叠进「更多」：这两个是每个产品都会用到的
                基础动作，藏两层的代价是每次都要多点一次。「更多」只留装配类能力。
                悬停/聚焦才显形，避免一排图标把产品名挤没。
              -->
              <span class="product-node__actions" @click.stop>
                <button
                  type="button"
                  class="product-node__action"
                  :aria-label="`编辑产品 ${data.name}`"
                  @click.stop="editProductNode(data)"
                >
                  <Icon icon="ep:edit" />
                </button>
                <button
                  type="button"
                  class="product-node__action product-node__action--danger"
                  :aria-label="`删除产品 ${data.name}`"
                  @click.stop="removeProductNode(data)"
                >
                  <Icon icon="ep:delete" />
                </button>
                <!--
                  右键不是唯一入口：悬停/聚焦时给出「更多」，否则用户无法发现
                  物模型、连接与点位、试读这些能力。菜单落点按按钮位置计算。
                -->
                <button
                  type="button"
                  class="product-node__action"
                  :aria-label="`${data.name} 的物模型与连接`"
                  @click.stop="openMenuAt($event, data)"
                  @keydown.enter.stop.prevent="openMenuAt($event, data)"
                >
                  <Icon icon="ep:more-filled" />
                </button>
              </span>
            </span>
          </template>
        </el-tree>
      </el-scrollbar>
      <!--
        只宣传一个入口：行尾的「⋯」。右键仍然可用，但那是快捷键，不再作为并列入口写出来，
        否则同一份菜单被描述成两件事，用户还要判断该用哪个。
      -->
      <p v-if="productRows.length" class="assets-pane__hint-line">
        点 <Icon class="assets-pane__hint-icon" icon="ep:more-filled" /> 管理物模型、连接与点位、试读
      </p>
    </section>

    <section class="assets-pane assets-pane--devices">
      <header class="assets-pane__head">
        <div class="assets-pane__title">
          <strong>设备</strong>
          <span v-if="selectedProduct" class="assets-pane__subject">{{ selectedProduct.name }}</span>
          <span v-else class="assets-pane__subject assets-pane__subject--muted">未选择产品</span>
          <span v-if="deviceCountText" class="assets-pane__count">{{ deviceCountText }}</span>
        </div>
        <el-button
          type="primary"
          plain
          size="small"
          :disabled="!productId"
          @click="createDeviceUnderProduct()"
        >
          <Icon class="mr-5px" icon="ep:plus" />新增设备
        </el-button>
      </header>
      <div class="assets-pane__filters">
        <el-select
          v-model="deviceCategoryId"
          clearable
          filterable
          placeholder="全部分类"
          class="assets-pane__filter"
        >
          <el-option
            v-for="option in deviceCategoryOptions"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          />
        </el-select>
        <el-input
          v-model="deviceKeyword"
          clearable
          placeholder="搜索设备名称"
          @input="scheduleDeviceReload"
          @keyup.enter="reloadDevices"
          @clear="reloadDevices"
        />
        <el-button link type="primary" class="assets-pane__filter-link" @click="openCategory('device')">
          管理分类
        </el-button>
      </div>
      <el-empty
        v-if="!productId"
        class="assets-pane__blank"
        description="先在左侧选择一个产品"
        :image-size="88"
      >
        <span class="assets-pane__hint">选中产品后，这里显示它名下的设备</span>
      </el-empty>
      <!-- 筛选命中 0 与「真的没有设备」是两件事：前者要给清空筛选，后者才是新增。 -->
      <el-empty
        v-else-if="!deviceLoading && !deviceTotal && deviceFiltered"
        class="assets-pane__blank"
        description="没有符合条件的设备"
        :image-size="88"
      >
        <el-button size="small" @click="clearDeviceFilters">清空筛选条件</el-button>
      </el-empty>
      <!--
        这里不再放「新增第一台设备」：头部「新增设备」常驻，空态重复一次就是两个入口。
        空态只负责说明「为什么是空的」，动作交给唯一入口。
      -->
      <el-empty
        v-else-if="!deviceLoading && !deviceTotal"
        class="assets-pane__blank"
        description="该产品下还没有设备"
        :image-size="88"
      >
        <span class="assets-pane__hint">用右上角「新增设备」把它加到这个产品下</span>
      </el-empty>
      <el-table
        v-else
        v-loading="deviceLoading"
        :data="deviceRows"
        class="assets-pane__body"
        height="100%"
      >
        <el-table-column label="设备名称" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="device-name">{{ row.name }}</span>
            <small v-if="row.serialNumber" class="device-name__serial">{{ row.serialNumber }}</small>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="90" align="center">
          <template #default="{ row }">
            <el-tag v-if="deviceStatusTag(row.status).text" size="small" :type="deviceStatusTag(row.status).type">
              {{ deviceStatusTag(row.status).text }}
            </el-tag>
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
      <Pagination
        v-if="deviceTotal > 0"
        v-model:page="deviceQuery.pageNo"
        v-model:limit="deviceQuery.pageSize"
        :total="deviceTotal"
        @pagination="loadDevices"
      />
    </section>

    <!--
      菜单是自定义浮层，必须自己补齐键盘能力：否则用 Tab 打开后没有任何办法选中。
      ↑↓/Home/End 移动、Enter/空格执行、Esc 收起并把焦点还给触发按钮。
    -->
    <ul
      v-if="menu.visible"
      ref="menuRef"
      class="assets-menu"
      role="menu"
      :aria-label="`${menu.subjectName} 的操作`"
      :style="{ left: `${menu.x}px`, top: `${menu.y}px` }"
      @keydown="onMenuKeydown"
    >
      <li
        v-for="(item, index) in menuItems"
        :key="item.command"
        role="menuitem"
        tabindex="-1"
        :data-index="index"
        :class="{
          'assets-menu__item--danger': item.danger,
          'assets-menu__item--active': index === menu.active
        }"
        @click="run(item.command)"
        @mouseenter="menu.active = index"
      >
        {{ item.label }}
      </li>
    </ul>

    <!--
      物模型、连接、点位是同一份装配的三个视图：右键产品树打开同一个工作台，
      在这里切页而不是跳去另一个页面。物模型定义属性，点位把它们绑到真实地址。
    -->
    <el-dialog
      v-model="workspace.visible"
      :title="`${workspace.name} · 物模型与采集`"
      fullscreen
      destroy-on-close
      :before-close="closeWorkspace"
    >
      <template #header>
        <div class="workspace-head">
          <strong>{{ workspace.name }}</strong>
          <el-segmented
            :model-value="workspace.section"
            :options="workspaceTabs"
            @change="switchSection"
          />
        </div>
      </template>
      <AssemblyWorkspace
        v-if="workspace.visible"
        ref="workspaceRef"
        :owner="workspace.owner"
        :section="workspace.section"
      />
    </el-dialog>

    <el-dialog v-model="samples.visible" :title="`试读 · ${samples.name}`" width="820px" destroy-on-close>
      <el-alert
        v-if="samples.error"
        :title="samples.error"
        type="error"
        :closable="false"
        show-icon
      />
      <el-alert
        v-else-if="samples.summary.text"
        class="samples__summary"
        :title="samples.summary.text"
        :type="samples.summary.type"
        :closable="false"
        show-icon
      />
      <el-table v-if="!samples.error" v-loading="samples.loading" :data="samples.rows" border empty-text="没有可读点位">
        <el-table-column prop="key" label="点位" min-width="180" />
        <el-table-column prop="value" label="值" min-width="140" />
        <el-table-column label="质量" width="140">
          <template #default="{ row }">
            <el-tag size="small" :type="row.ok ? 'success' : 'danger'">{{ row.quality || '-' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="error" label="错误" min-width="200" show-overflow-tooltip />
      </el-table>
      <!-- 试读失败时别只报错：直接给出「去配点位」和「只重读一次」两个下一步。 -->
      <template #footer>
        <el-button @click="samples.visible = false">关闭</el-button>
        <el-button v-if="!samples.rows.length" @click="configFromSamples">去配置连接与点位</el-button>
        <el-button type="primary" :loading="samples.loading" @click="rereadSamples">重新读取</el-button>
      </template>
    </el-dialog>

    <IotProductDetail ref="productDetailRef" @success="loadProducts" />
    <IotDeviceDetail ref="deviceDetailRef" @success="handleDeviceSaved" />

    <!--
      产品分类 / 设备分类是筛选维度，不是独立菜单：维护入口只在筛选器旁边这一处。
      抽屉直接复用生成页组件，分类维护与生成页保持同一份实现。
    -->
    <el-drawer
      v-model="category.visible"
      :title="category.title"
      size="720px"
      destroy-on-close
      append-to-body
      @closed="reloadCategories"
    >
      <IotProductCategoryPage v-if="category.visible && category.kind === 'product'" />
      <IotDeviceCategoryPage v-else-if="category.visible" />
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import request from '@/config/axios'
import * as IotProductApi from '@iot/views/generated/IotProduct/IotProductApi'
import * as IotProductCategoryApi from '@iot/views/generated/IotProductCategory/IotProductCategoryApi'
import * as IotDeviceApi from '@iot/views/generated/IotDevice/IotDeviceApi'
import * as IotDeviceCategoryApi from '@iot/views/generated/IotDeviceCategory/IotDeviceCategoryApi'
import IotProductDetail from '@iot/views/generated/IotProduct/IotProductDetail.vue'
import IotProductCategoryPage from '@iot/views/generated/IotProductCategory/index.vue'
import IotDeviceCategoryPage from '@iot/views/generated/IotDeviceCategory/index.vue'
import IotDeviceDetail from '@iot/views/generated/IotDevice/IotDeviceDetail.vue'
import AssemblyWorkspace from '@iot/views/iot/assembly/AssemblyWorkspace.vue'
import {
  categoryIdsOf,
  categoryOptions,
  categoryScope,
  anchorMenuPosition,
  deviceCountLabel,
  deviceQuery as buildDeviceQuery,
  deviceStatusTag,
  nextProductSelection,
  productCountLabel,
  productMenu,
  resolveTargetProduct,
  sampleRows,
  sampleSummary,
  selectionWhenFiltered,
  toRows
} from '@iot/features/iot-assets/asset-tree.mjs'
import type { PropertySample } from '@iot/views/iot/assembly/types'

defineOptions({ name: 'IotAssets' })

type EntityId = string | number
type TreeRow = { id: string; name: string; children?: TreeRow[] }

const productLoading = ref(false)
const deviceLoading = ref(false)
const products = ref<Record<string, any>[]>([])
const devices = ref<Record<string, any>[]>([])
const productCategories = ref<any[]>([])
const deviceCategories = ref<any[]>([])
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

const productCategoryOptions = computed(() => categoryOptions(productCategories.value))
const deviceCategoryOptions = computed(() => categoryOptions(deviceCategories.value))

const productRows = computed<TreeRow[]>(() => {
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
const menuItems = computed(() => productMenu())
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
  productLoading.value = true
  try {
    const page = await IotProductApi.getIotProductPage({ pageNo: 1, pageSize: 200 })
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
    return
  }
  deviceLoading.value = true
  try {
    const page = await IotDeviceApi.getIotDevicePage(query)
    devices.value = page.list ?? []
    deviceTotal.value = Number(page.total ?? 0)
  } finally {
    deviceLoading.value = false
  }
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

function selectProduct(row: TreeRow) {
  const state = nextProductSelection(
    { productId: productId.value, deviceKeyword: deviceKeyword.value, deviceCategoryId: deviceCategoryId.value },
    row.id
  )
  if (state === undefined) return
  const changed = state.productId !== productId.value
  productId.value = state.productId
  deviceKeyword.value = state.deviceKeyword
  deviceCategoryId.value = state.deviceCategoryId
  // 选中可能来自菜单命令或代码，树的高亮只跟点击走，这里显式同步一次。
  productTreeRef.value?.setCurrentKey?.(state.productId)
  if (changed) reloadDevices()
}

// ---- 右键菜单 -------------------------------------------------------------
const menu = reactive({ visible: false, x: 0, y: 0, productId: '', active: 0, subjectName: '' })
const menuRef = ref<HTMLElement>()
// 菜单锚在「被点的元素」上，不是固定在鼠标坐标：树滚动后坐标会指向别的产品。
let menuAnchor: { el: HTMLElement; dx: number; dy: number } | null = null
let menuTrigger: HTMLElement | null = null
let menuFrame = 0

/** 锚点所在的滚动容器（产品树内部滚动），锚点滚出去时菜单要跟着收起。 */
function clipOf(el: HTMLElement) {
  let node = el.parentElement
  while (node) {
    const style = getComputedStyle(node)
    if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) {
      return node.getBoundingClientRect()
    }
    node = node.parentElement
  }
  return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
}

/**
 * 打开产品菜单。右键与「更多」按钮共用，都需要先把该产品设为当前上下文，
 * 菜单动作才有明确目标；落点按锚点元素实时计算，随后每次滚动都重新贴一次。
 */
function openMenuAt(event: MouseEvent | KeyboardEvent, data: TreeRow) {
  event.preventDefault()
  event.stopPropagation()
  const fromMouse = event instanceof MouseEvent && event.type === 'contextmenu'
  // 「更多」按钮再点一次是收起；右键仍然重开，右键同一处是「我想看菜单」的意图。
  if (!fromMouse && menu.visible && menu.productId === data.id) {
    closeMenu()
    return
  }
  if (data.id !== productId.value) selectProduct(data)
  menu.productId = data.id
  const target = event.currentTarget as HTMLElement | null
  const anchorEl = fromMouse
    ? ((event.target as HTMLElement | null)?.closest('.el-tree-node__content') as HTMLElement | null) ?? target
    : target
  const rect = anchorEl?.getBoundingClientRect()
  menuAnchor = anchorEl && rect
    ? {
        el: anchorEl,
        dx: fromMouse ? event.clientX - rect.left : rect.width,
        dy: fromMouse ? event.clientY - rect.top : rect.height
      }
    : null
  menu.x = fromMouse ? event.clientX : (rect?.right ?? 0)
  menu.y = fromMouse ? event.clientY : (rect?.bottom ?? 0)
  menu.subjectName = data.name
  menu.active = 0
  menuTrigger = anchorEl ?? null
  menu.visible = true
  nextTick(() => {
    placeMenu()
    // 键盘打开（回车/空格）时把焦点送进菜单，否则用户打开后无处可去；
    // 鼠标打开不动焦点，避免点击后立刻出现焦点环。
    if (event instanceof KeyboardEvent) focusMenu(0)
  })
}

/** 菜单项不在 tab 序列里，靠 ↑↓ 移动，所以焦点要显式接过来。 */
function focusMenu(index?: number) {
  if (index !== undefined) menu.active = Math.max(0, Math.min(index, menuItems.value.length - 1))
  const items = menuRef.value?.querySelectorAll('[role="menuitem"]')
  ;(items?.[menu.active] as HTMLElement | undefined)?.focus()
}

/** 菜单键盘：方向键/首尾键移动，Enter 或空格执行，Esc 收起。 */
function onMenuKeydown(event: KeyboardEvent) {
  const last = menuItems.value.length - 1
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    focusMenu((menu.active + (event.key === 'ArrowDown' ? 1 : -1) + last + 1) % (last + 1))
    return
  }
  if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    focusMenu(event.key === 'Home' ? 0 : last)
    return
  }
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    event.stopPropagation()
    run(menuItems.value[menu.active]?.command)
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closeMenu()
  }
}

/** 按菜单实测尺寸与锚点实时位置收进视口，保证每一项都点得到。 */
function placeMenu() {
  const anchor = menuAnchor
  if (!menu.visible) return
  if (!anchor || !anchor.el.isConnected) {
    closeMenu()
    return
  }
  const box = menuRef.value?.getBoundingClientRect()
  if (!box) return
  const position = anchorMenuPosition({
    rect: anchor.el.getBoundingClientRect(),
    offset: { x: anchor.dx, y: anchor.dy },
    size: { width: box.width, height: box.height },
    clip: clipOf(anchor.el),
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight
  })
  if (!position) {
    closeMenu()
    return
  }
  menu.x = position.left
  menu.y = position.top
}

/** 滚动/缩放用一帧合并，避免滚动时每像素都改一次样式。 */
function schedulePlaceMenu() {
  if (!menu.visible || menuFrame) return
  menuFrame = requestAnimationFrame(() => {
    menuFrame = 0
    placeMenu()
  })
}

/** 收起菜单；键盘打开过的话把焦点还给触发按钮，避免焦点掉到 body。 */
function closeMenu() {
  const inside = !!menuRef.value && menuRef.value.contains(document.activeElement)
  const back = menuTrigger
  menu.visible = false
  menuAnchor = null
  menuTrigger = null
  if (inside && back) back.focus()
}

function onDocumentKeydown(event: KeyboardEvent) {
  if (!menu.visible) return
  if (event.key === 'Escape') {
    event.stopPropagation()
    closeMenu()
    return
  }
  // 鼠标打开菜单后焦点还在触发按钮上：方向键应当直接接管菜单，
  // 不需要用户先 Tab 进去（菜单项本身不在 tab 序列里）。
  if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    if (menuRef.value?.contains(document.activeElement)) return
    event.preventDefault()
    focusMenu(event.key === 'End' ? menuItems.value.length - 1 : 0)
  }
}

// 点击别处、按 Esc 要收起；滚动与缩放不再粗暴关闭——菜单跟着锚点重新贴边，
// 锚点滚出可见区域才收起（见 placeMenu）。
onMounted(() => {
  document.addEventListener('click', closeMenu)
  document.addEventListener('keydown', onDocumentKeydown, true)
  window.addEventListener('resize', schedulePlaceMenu)
  window.addEventListener('scroll', schedulePlaceMenu, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', closeMenu)
  document.removeEventListener('keydown', onDocumentKeydown, true)
  window.removeEventListener('resize', schedulePlaceMenu)
  window.removeEventListener('scroll', schedulePlaceMenu, true)
  if (menuFrame) cancelAnimationFrame(menuFrame)
})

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

// ---- 弹窗状态 -------------------------------------------------------------
type WorkspaceSection = 'models' | 'connections' | 'points'
const workspaceTabs = [
  { label: '物模型', value: 'models' },
  { label: '连接', value: 'connections' },
  { label: '点位', value: 'points' }
]
const workspace = reactive({
  visible: false,
  name: '',
  section: 'models' as WorkspaceSection,
  owner: { modelCode: 'iotProduct', id: '' }
})
const workspaceRef = ref<{ beforeLeave?: () => Promise<boolean> }>()
const samples = reactive({
  visible: false,
  loading: false,
  name: '',
  error: '',
  // 记住这次读的是谁：重新读取要打在同一个主体上，不能靠当前选中去猜。
  kind: 'product' as 'product' | 'device',
  subjectId: '',
  rows: [] as ReturnType<typeof sampleRows>,
  summary: { type: 'info' as 'success' | 'error' | 'info', text: '' }
})

function productSubject(id?: string) {
  const target = id ?? menu.productId ?? productId.value
  const row = products.value.find((item) => String(item.id) === String(target))
  return { id: String(target), name: row?.name ?? '产品' }
}

function deviceSubject(row: Record<string, any>) {
  return { id: String(row.id), name: row.name }
}

/**
 * 节点上的编辑/删除直接作用于该行，不经过「更多」菜单。
 *
 * 这两个按钮就在产品行上，行本身就指明了目标；走菜单上下文反而要求用户先
 * 把产品切成当前选中（会连带清空右栏的设备筛选），副作用比动作本身还大。
 */
function editProductNode(row: TreeRow) {
  productDetailRef.value?.open('update', row.id)
}

function removeProductNode(row: TreeRow) {
  removeProduct({ id: String(row.id), name: row.name })
}

async function run(command: string, deviceRow?: Record<string, any>) {
  closeMenu()
  // 设备行的动作只作用于该设备；产品命令走 productId 上下文。
  if (deviceRow) {
    if (command === 'assembly') {
      openAssembly(deviceSubject(deviceRow), 'connections', 'iotDevice')
      return
    }
    if (command === 'read') {
      await readSamples('device', deviceSubject(deviceRow))
      return
    }
    if (command === 'edit') {
      deviceDetailRef.value?.open('update', deviceRow.id)
      return
    }
    if (command === 'delete') {
      await removeDevice(deviceRow)
    }
    return
  }
  const subject = productSubject()
  if (command === 'thing-model') {
    openAssembly(subject, 'models', 'iotProduct')
    return
  }
  if (command === 'assembly') {
    openAssembly(subject, 'connections', 'iotProduct')
    return
  }
  if (command === 'read') {
    await readSamples('product', subject)
  }
}

function openAssembly(
  subject: { id: string; name: string },
  section: WorkspaceSection,
  modelCode: 'iotProduct' | 'iotDevice'
) {
  workspace.owner = { modelCode, id: subject.id }
  workspace.section = section
  workspace.name = subject.name
  workspace.visible = true
}

/** 切页前先让工作台确认未保存的修改，避免静默丢弃已填的连接或点位。 */
async function switchSection(section: string | number | boolean | undefined) {
  const target = section as WorkspaceSection
  if (!target || target === workspace.section) return
  if ((await workspaceRef.value?.beforeLeave?.()) === false) return
  workspace.section = target
}

async function closeWorkspace(done: () => void) {
  if ((await workspaceRef.value?.beforeLeave?.()) === false) return
  done()
  // 关闭后刷新设备数等派生信息，装配里可能刚新增过设备。
  await loadProducts()
  if (productId.value) await loadDevices()
}

/** 试读：产品和设备走同一套装配读取接口，只是主体不同。 */
async function readSamples(kind: 'product' | 'device', subject: { id: string; name: string }) {
  samples.visible = true
  samples.kind = kind
  samples.subjectId = subject.id
  samples.name = subject.name
  samples.error = ''
  samples.rows = []
  samples.summary = { type: 'info', text: '' }
  samples.loading = true
  try {
    const list = await request.post<PropertySample[]>({
      url: `/iot/${kind}/assembly/read`,
      params: { id: subject.id }
    })
    samples.rows = sampleRows(list)
    samples.summary = sampleSummary(samples.rows)
    if (!list?.length) {
      samples.error = '还没有可读点位：请先在「连接与点位」里配置连接与属性地址'
    }
  } catch (error: any) {
    samples.error = error?.message || '试读失败'
  } finally {
    samples.loading = false
  }
}

/** 重新读取当前弹窗里的主体，不重新打开弹窗。 */
async function rereadSamples() {
  if (samples.loading || !samples.subjectId) return
  await readSamples(samples.kind, { id: samples.subjectId, name: samples.name })
}

/** 试读发现没配点位时，直接带着主体跳到同一工作台的「连接」页。 */
function configFromSamples() {
  const subject = { id: samples.subjectId, name: samples.name }
  samples.visible = false
  openAssembly(subject, 'connections', samples.kind === 'device' ? 'iotDevice' : 'iotProduct')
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
  if (savedId !== undefined && pendingProductId.value) {
    const product = pendingProductId.value
    pendingProductId.value = ''
    try {
      const view = await request.get<{ revision: string }>({
        url: '/iot/device/assembly',
        params: { id: savedId }
      })
      await request.post({
        url: '/iot/device/assembly/apply-product',
        params: { id: savedId },
        data: { productId: product, expectedRevision: view.revision }
      })
      ElMessage.success('设备已创建并归入该产品')
    } catch (error: any) {
      ElMessage.warning(`设备已创建，但归入产品失败：${error?.message ?? '请在装配页手动选择产品'}`)
    }
  }
  await Promise.all([loadProducts(), loadDevices()])
}

async function removeProduct(subject: { id: string; name: string }) {
  // 取消确认不是失败：吞掉 MessageBox 的 reject，避免按钮直连时抛未处理异常。
  const confirmed = await ElMessageBox.confirm(
    `删除产品“${subject.name}”？其下的设备会保留。`,
    '删除产品'
  ).then(() => true, () => false)
  if (!confirmed) return
  await IotProductApi.deleteIotProduct(subject.id)
  ElMessage.success('产品已删除')
  await loadProducts()
}

async function removeDevice(row: Record<string, any>) {
  const confirmed = await ElMessageBox.confirm(
    `删除设备“${row.name}”？历史数据保留。`,
    '删除设备'
  ).then(() => true, () => false)
  if (!confirmed) return
  await IotDeviceApi.deleteIotDevice(row.id)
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
  const [productTree, deviceTree] = await Promise.all([
    IotProductCategoryApi.getIotProductCategoryTree(),
    IotDeviceCategoryApi.getIotDeviceCategoryTree()
  ])
  productCategories.value = productTree ?? []
  deviceCategories.value = deviceTree ?? []
}

function openProduct(mode: 'create' | 'update', id?: EntityId) {
  productDetailRef.value?.open(mode, id)
}

async function bootstrap() {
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
</script>

<style scoped>
.assets-layout {
  display: grid;
  grid-template-columns: minmax(280px, 360px) minmax(0, 1fr);
  gap: 16px;
  /* 高度跟宿主布局变量对齐，不再写死像素；两个栏位都只在自己内部滚动。 */
  height: calc(
    100vh - var(--top-tool-height) - var(--tags-view-height) - var(--app-content-padding) -
      var(--app-content-padding)
  );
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
/* 产品栏底部的一行入口提示：常驻但不抢注意力，说明「更多」按钮与右键同源。 */
.assets-pane__hint-line {
  flex: 0 0 auto;
  margin: 8px 0 0;
  color: var(--el-text-color-placeholder);
  font-size: 12px;
  line-height: 18px;
}
.assets-pane__hint-icon {
  vertical-align: -1px;
}
.assets-pane__filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}
.assets-pane__filter {
  width: 150px;
  flex: 0 0 auto;
}
.assets-pane__filters :deep(.el-input) {
  flex: 1 1 120px;
  min-width: 120px;
}
.assets-pane__body {
  flex: 1 1 auto;
  min-height: 0;
}
.workspace-head {
  display: flex;
  align-items: center;
  gap: 16px;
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
 * 行级动作（编辑/删除/更多）：常驻可见，但用次级颜色压住存在感，悬停该行或
 * 聚焦时再提亮。不做「默认透明、悬停才出现」——隐形但可点的区域会截走本该
 * 选中该行的点击，键盘用户也看不到这里到底有几个动作。
 */
.product-node__actions {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  opacity: 0.55;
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
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--el-text-color-secondary);
  cursor: pointer;
}
.product-node__action:hover {
  background: var(--el-fill-color);
  color: var(--el-color-primary);
}
.product-node__action--danger:hover {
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
.assets-pane__filter-link {
  flex: 0 0 auto;
  font-size: 13px;
}
.assets-menu {
  position: fixed;
  z-index: 3000;
  margin: 0;
  padding: 6px 0;
  list-style: none;
  min-width: 140px;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-light);
  border-radius: 4px;
  box-shadow: var(--el-box-shadow-light);
}
.assets-menu li {
  padding: 7px 16px;
  font-size: 13px;
  cursor: pointer;
}
.assets-menu li:hover,
.assets-menu li.assets-menu__item--active {
  background: var(--el-fill-color-light);
}
.assets-menu li:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
}
.samples__summary {
  margin-bottom: 12px;
}
.assets-menu__item--danger {
  color: var(--el-color-danger);
}
</style>
