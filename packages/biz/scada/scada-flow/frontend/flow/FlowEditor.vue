<script setup lang="ts">
import {
    addConnection,
    applyAutoLayout,
    createNode,
    emptyFlowDocument,
    FLOW_CATEGORIES,
    FLOW_NODE_CATALOG,
    moveNode,
    nearestPort,
    nodeFields,
    normalizeFlowDocument,
    removeConnection,
    removeNode,
    renameNode,
    updateNodeConfig,
    validateFlowDocument,
    type FlowDocument,
    type FlowNode,
    type FlowNodeType
} from '@scada-kernel/flow/flow-graph.mjs'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, ref, watch } from 'vue'
import FlowCanvas from './FlowCanvas.vue'
import { flowCodeFromName } from './flow-code.mjs'
import type { ArchivedFlow, FlowApi, FlowAsset, FlowSummary } from './types.ts'

/**
 * 流程编辑器：左侧调色板、中间 LeaferJS 画布、右侧属性面板。
 * 数据访问全部经注入的 flowApi，编辑器本身不关心宿主是桌面还是浏览器；
 * 端口与载荷形状见同切片的 `types.ts`（组态工作台的 HTTP 实现也在用）。
 */
const props = defineProps<{
    flowApi: FlowApi
}>()
const emit = defineEmits<{ dirty: [value: boolean]; saving: [value: boolean] }>()

const flows = ref<FlowSummary[]>([])
const current = ref<{ id?: string; code: string; name: string; revision: string } | null>(null)
const document = ref<FlowDocument>(emptyFlowDocument())
const selectedId = ref('')
const pending = ref<{ nodeId: string; port: string; x: number; y: number } | null>(null)
const saving = ref(false)
const running = ref(false)
const recycleVisible = ref(false)
const archivedFlows = ref<ArchivedFlow[]>([])
const recycleTotal = ref(0)
const recyclePage = ref(1)
const recycleBusy = ref(false)
const recycleError = ref('')
const savedDocument = ref('')
const savedName = ref('')
const canvas = ref<InstanceType<typeof FlowCanvas>>()

const selectedNode = computed<FlowNode | null>(
    () => document.value.nodes.find((node) => node.nodeId === selectedId.value) ?? null
)
const errors = computed(() => validateFlowDocument(document.value))
const canSave = computed(() => Boolean(current.value) && errors.value.length === 0 && !saving.value && !running.value)
const dirty = computed(() => Boolean(current.value) && (
    !current.value?.id || current.value.name !== savedName.value ||
    JSON.stringify(document.value) !== savedDocument.value
))
watch(dirty, (value) => emit('dirty', value), { immediate: true })
watch(saving, (value) => emit('saving', value), { immediate: true })

/** 调色板按分组展示目录节点，点击即落到画布空白区。 */
const palette = computed(() =>
    FLOW_CATEGORIES.map((category) => ({
        ...category,
        nodes: Object.entries(FLOW_NODE_CATALOG)
            .filter(([, definition]) => definition.category === category.value)
            .map(([type, definition]) => ({ type: type as FlowNodeType, label: definition.label }))
    })).filter((group) => group.nodes.length > 0)
)

const fields = computed(() => (selectedNode.value ? nodeFields(selectedNode.value.type) : []))

async function loadFlows() {
    flows.value = await props.flowApi.list()
}

function applyFlow(flow: FlowAsset) {
    current.value = { id: flow.id, code: flow.code, name: flow.name, revision: flow.revision }
    document.value = normalizeFlowDocument(flow.content)
    savedDocument.value = JSON.stringify(document.value)
    savedName.value = flow.name
    selectedId.value = ''
}

async function confirmDiscard() {
    if (!dirty.value) return true
    try {
        await ElMessageBox.confirm('当前流程有未保存修改，确定放弃？', '切换流程', { type: 'warning' })
        return true
    } catch {
        return false
    }
}

async function openFlow(code: string) {
    if (saving.value || running.value || !(await confirmDiscard())) return
    const flow = await props.flowApi.get(code)
    applyFlow(flow)
}

/**
 * 新建流程：问**名称**，标识由名称转拼音派生并在落库后固定。
 *
 * 不让人手填标识：流程 `code` 会被画面动作 `RUN_FLOW.flowKey` 与脚本按值引用，
 * 落库后服务端 `validateIdentity()` 也拒改（`资产标识与类型不可修改`），
 * 能改的只有名称。重名按已存在流程追加序号（`liuCheng2`）。
 */
async function createFlow() {
    if (saving.value || running.value || !(await confirmDiscard())) return
    let name: string
    try {
        // 只问名称：标识由名称派生、落库后服务端拒改（画面动作 `RUN_FLOW.flowKey` 按值引用它）。
        // 输入框自己的 placeholder 里就写清这件事，用户不必先「找不到标识」再来问。
        const result = await ElMessageBox.prompt('流程名称（标识由名称自动生成，保存后不可修改）', '新建流程', {
            inputValue: '',
            inputPlaceholder: '例如：温度联锁',
            inputPattern: /\S/,
            inputErrorMessage: '请填写流程名称'
        })
        name = result.value.trim()
    } catch {
        return
    }
    // 撞名规则与 `uniqueIdentifier` 一致：同名流程依次 `liuCheng2`、`liuCheng3`。
    const code = flowCodeFromName(name, flows.value.map((flow) => flow.code))
    if (!code) {
        ElMessage.warning('名称里没有可转成标识的字母或数字，请填写中文或英文名称')
        return
    }
    current.value = { code, name, revision: '0' }
    document.value = emptyFlowDocument()
    savedDocument.value = ''
    savedName.value = ''
    selectedId.value = ''
}

function addNode(type: FlowNodeType) {
    const index = document.value.nodes.length
    const node = createNode(type, {
        x: 120 + (index % 3) * 220,
        y: 120 + Math.floor(index / 3) * 140
    })
    document.value = { ...document.value, nodes: [...document.value.nodes, node] }
    selectedId.value = node.nodeId
}

function selectNode(id: string) {
    selectedId.value = id
}

/** 拖拽结束写回几何；内核只改文档，画布重绘由响应式驱动。 */
function applyMove(payload: { nodeId: string; x: number; y: number }) {
    document.value = moveNode(document.value, payload.nodeId, payload.x, payload.y)
}

/** 端口拖拽：起点在输出端口，落点命中输入端口时建立连线。 */
function startConnect(payload: { nodeId: string; port: string; x: number; y: number }) {
    pending.value = payload
}

function finishConnect(payload: { x: number; y: number }) {
    const start = pending.value
    pending.value = null
    if (!start) {
        return
    }
    const hit = nearestPort(document.value, payload.x, payload.y)
    if (!hit || hit.port === 'out') {
        return
    }
    const result = addConnection(document.value, start.nodeId, start.port, hit.nodeId, hit.port)
    if (result.error) {
        ElMessage.warning(result.error)
        return
    }
    document.value = result.document
}

function updateField(key: string, value: unknown) {
    if (!selectedNode.value) {
        return
    }
    document.value = updateNodeConfig(document.value, selectedNode.value.nodeId, { [key]: value })
}

function applyRename(name: string) {
    if (!selectedNode.value) {
        return
    }
    document.value = renameNode(document.value, selectedNode.value.nodeId, name)
}

function deleteSelected() {
    if (!selectedNode.value) {
        return
    }
    document.value = removeNode(document.value, selectedNode.value.nodeId)
    selectedId.value = ''
}

function dropConnection(connectionId: string) {
    document.value = removeConnection(document.value, connectionId)
}

async function save() {
    if (!current.value || saving.value) {
        return false
    }
    const flow = current.value
    const submittedDocument = JSON.stringify(document.value)
    const submittedName = flow.name
    saving.value = true
    try {
        const saved = await props.flowApi.save({
            id: flow.id,
            code: flow.code,
            name: submittedName,
            revision: flow.revision,
            document: document.value
        })
        if (current.value?.code === flow.code) {
            current.value = { ...current.value, id: saved.id, revision: saved.revision }
            savedDocument.value = submittedDocument
            savedName.value = submittedName
        }
        await loadFlows()
        ElMessage.success('流程已保存')
        return true
    } finally {
        saving.value = false
    }
}

async function loadArchived(page = recyclePage.value) {
    recycleBusy.value = true
    recycleError.value = ''
    try {
        const result = await props.flowApi.archived(page)
        archivedFlows.value = result.list
        recycleTotal.value = Number(result.total)
        recyclePage.value = page
    } catch (error) {
        recycleError.value = error instanceof Error ? error.message : String(error)
    } finally {
        recycleBusy.value = false
    }
}

async function archiveFlow() {
    const flow = current.value
    if (!flow?.id || dirty.value || saving.value || running.value) return
    try {
        await ElMessageBox.confirm(`归档“${flow.name}”？`, '归档流程', { type: 'warning' })
    } catch {
        return
    }
    saving.value = true
    try {
        await props.flowApi.archive(flow.id, flow.revision)
        current.value = null
        document.value = emptyFlowDocument()
        selectedId.value = ''
        await loadFlows()
        ElMessage.success('流程已归档')
    } catch (error) {
        ElMessage.error(error instanceof Error ? error.message : String(error))
    } finally {
        saving.value = false
    }
}

async function restoreFlow(flow: ArchivedFlow) {
    if (recycleBusy.value || dirty.value) return
    try {
        await ElMessageBox.confirm(`恢复“${flow.name}”并沿用原资产身份？`, '恢复流程', { type: 'warning' })
    } catch {
        return
    }
    recycleBusy.value = true
    try {
        const restored = await props.flowApi.restore(flow.id, flow.revision)
        applyFlow(restored)
        recycleVisible.value = false
        await loadFlows()
        ElMessage.success('流程已恢复')
    } catch (error) {
        recycleError.value = error instanceof Error ? error.message : String(error)
    } finally {
        recycleBusy.value = false
    }
}

/** 自动布局：按有向无环图分层重排节点坐标，只改布局不改语义。 */
function autoLayout() {
    if (document.value.nodes.length === 0) {
        return
    }
    try {
        document.value = applyAutoLayout(document.value)
    } catch (error) {
        ElMessage.warning(error instanceof Error ? error.message : '自动布局失败')
    }
}

async function execute() {
    if (!current.value) {
        return
    }
    const persisted = await save()
    if (!persisted || !current.value) {
        return
    }
    running.value = true
    try {
        const result = await props.flowApi.run(current.value.code, {})
        ElMessage.success(`执行完成：${JSON.stringify(result?.outputs ?? {})}`)
    } finally {
        running.value = false
    }
}

onMounted(loadFlows)

defineExpose({ save, execute, openFlow })
</script>

<template>
    <section class="flow-editor">
        <aside class="flow-editor__palette" aria-label="节点调色板">
            <header class="flow-editor__head">
                <span>流程</span>
                <ElButton size="small" type="primary" :disabled="saving || running" @click="createFlow">新建</ElButton>
                <ElButton size="small" :disabled="dirty || saving || running"
                    @click="recycleVisible = true; loadArchived(1)">回收站</ElButton>
            </header>
            <ul class="flow-editor__flows">
                <li v-for="flow in flows" :key="flow.code" :class="{ 'is-active': current?.code === flow.code }"
                    @click="openFlow(flow.code)">
                    {{ flow.name }}（{{ flow.nodeCount }}）
                </li>
            </ul>
            <div v-for="group in palette" :key="group.value" class="flow-editor__group">
                <div class="flow-editor__group-title">{{ group.label }}</div>
                <div class="flow-editor__group-nodes">
                    <button v-for="item in group.nodes" :key="item.type" type="button" class="flow-editor__palette-node"
                        @click="addNode(item.type)">
                        {{ item.label }}
                    </button>
                </div>
            </div>
        </aside>

        <main class="flow-editor__main">
            <div class="flow-editor__toolbar">
                <template v-if="current">
                    <ElInput v-model="current.name" size="small" style="width: 200px" />
                    <ElButton size="small" @click="canvas?.fit()">适应画布</ElButton>
                    <ElButton size="small" @click="autoLayout">自动布局</ElButton>
                    <ElButton size="small" :loading="saving" :disabled="!canSave" @click="save">保存</ElButton>
                    <ElButton size="small" :disabled="!current.id || dirty || saving || running" @click="archiveFlow">归档
                    </ElButton>
                    <ElButton size="small" type="primary" :loading="running" :disabled="!canSave" @click="execute">
                        运行
                    </ElButton>
                </template>
                <span v-else class="flow-editor__hint">选择或新建流程</span>
            </div>
            <ElAlert v-if="errors.length" type="error" :closable="false" show-icon class="flow-editor__errors">
                <div v-for="error in errors" :key="error">{{ error }}</div>
            </ElAlert>
            <div class="flow-editor__canvas">
                <FlowCanvas ref="canvas" :document="document" :selected-id="selectedId" :editing="true"
                    :pending="pending" label="流程编排画布" @select="selectNode" @move="applyMove"
                    @connect-start="startConnect" @connect-end="finishConnect" />
            </div>
        </main>

        <aside class="flow-editor__properties" aria-label="节点属性">
            <template v-if="selectedNode">
                <header class="flow-editor__head">
                    <span>节点属性</span>
                    <ElButton link type="danger" @click="deleteSelected">删除</ElButton>
                </header>
                <ElForm label-position="top" size="small">
                    <ElFormItem label="名称">
                        <ElInput :model-value="selectedNode.name" @update:model-value="applyRename" />
                    </ElFormItem>
                    <ElFormItem v-for="field in fields" :key="field.key" :label="field.label">
                        <ElSelect v-if="field.kind === 'select'" :model-value="selectedNode.config[field.key]"
                            @update:model-value="(value: string | number | boolean | undefined) => updateField(field.key, value)">
                            <ElOption v-for="option in field.options ?? []" :key="option" :label="option"
                                :value="option" />
                        </ElSelect>
                        <ElInputNumber v-else-if="field.kind === 'number'"
                            :model-value="Number(selectedNode.config[field.key] ?? 0)" :min="0"
                            @update:model-value="(value: string | number | boolean | undefined) => updateField(field.key, value)" />
                        <ElInput v-else-if="field.kind === 'textarea'" type="textarea" :rows="3"
                            :model-value="String(selectedNode.config[field.key] ?? '')"
                            @update:model-value="(value: string | number | boolean | undefined) => updateField(field.key, value)" />
                        <ElInput v-else :placeholder="field.placeholder"
                            :model-value="String(selectedNode.config[field.key] ?? '')"
                            @update:model-value="(value: string | number | boolean | undefined) => updateField(field.key, value)" />
                    </ElFormItem>
                </ElForm>
                <div class="flow-editor__connections">
                    <div class="flow-editor__group-title">连线</div>
                    <div v-for="connection in document.connections.filter((item) => item.fromNodeId === selectedNode!.nodeId)"
                        :key="connection.connectionId" class="flow-editor__connection">
                        <span>{{ connection.fromPort }} → {{ connection.toNodeId }}</span>
                        <ElButton link type="danger" @click="dropConnection(connection.connectionId)">删除</ElButton>
                    </div>
                </div>
            </template>
            <span v-else class="flow-editor__hint">
                选中节点后编辑属性；从节点右侧端口拖到目标节点左侧端口即可连线。
            </span>
        </aside>
        <ElDialog v-model="recycleVisible" title="流程回收站" width="min(660px, 96vw)" :close-on-click-modal="!recycleBusy">
            <ElAlert v-if="recycleError" :title="recycleError" type="error" :closable="false" />
            <ElTable v-loading="recycleBusy" :data="archivedFlows" size="small" max-height="420">
                <ElTableColumn prop="name" label="名称" min-width="150" />
                <ElTableColumn prop="code" label="标识" min-width="130" />
                <ElTableColumn prop="revision" label="修订" width="90" />
                <ElTableColumn label="操作" width="100">
                    <template #default="{ row }">
                        <ElButton link type="primary" :disabled="recycleBusy || dirty" @click="restoreFlow(row)">恢复
                        </ElButton>
                    </template>
                </ElTableColumn>
            </ElTable>
            <ElPagination v-if="recycleTotal > 20" :current-page="recyclePage" :page-size="20" :total="recycleTotal"
                layout="prev, pager, next" @current-change="loadArchived" />
        </ElDialog>
    </section>
</template>

<style scoped>
.flow-editor {
    display: grid;
    grid-template-columns: 220px minmax(0, 1fr) 280px;
    /* 只有列定义时隐式行是 `auto`：三栏都被内容撑高（左栏节点调色板 487px），
       在 1280×600 里比可用高度多 157px。父级已经定高，多出来的部分被裁掉且没有滚动条，
       左栏最后两组节点点不到。显式 1fr 把行锁在可用高度内，三栏各自滚动。 */
    grid-template-rows: minmax(0, 1fr);
    gap: 12px;
    height: 100%;
    min-height: 0;
}

.flow-editor__palette,
.flow-editor__properties {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border: 1px solid var(--el-border-color);
    border-radius: 6px;
    padding: 10px;
    overflow: auto;
}

.flow-editor__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
}

.flow-editor__flows {
    list-style: none;
    margin: 0 0 12px;
    padding: 0;
}

.flow-editor__flows li {
    padding: 6px 8px;
    border-radius: 4px;
    cursor: pointer;
    font-size: 13px;
}

.flow-editor__flows li.is-active {
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
}

.flow-editor__group-title {
    font-size: 12px;
    color: var(--el-text-color-secondary);
    margin: 8px 0 6px;
}

.flow-editor__group-nodes {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.flow-editor__palette-node {
    border: 1px solid var(--el-border-color);
    border-radius: 4px;
    background: var(--el-bg-color);
    padding: 4px 8px;
    font-size: 12px;
    cursor: pointer;
}

.flow-editor__palette-node:hover {
    border-color: var(--el-color-primary);
    color: var(--el-color-primary);
}

.flow-editor__main {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.flow-editor__toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.flow-editor__canvas {
    position: relative;
    flex: 1 1 auto;
    /* 460px 是「一屏能画下五六个节点」的经验值，但它比 1280×600 里等到的剩余高度
       （330px）还大：整块被父级裁掉 157px，画布底部连同属性面板一起滚不到。
       改成 200px 兜底：1280×500 时三栏工具栏后只剩 230px，240 的地板仍会溢出 37px；
       200px 是画布仍能放下起点节点与一条连线的下限。 */
    min-height: 200px;
    border: 1px solid var(--el-border-color);
    border-radius: 6px;
    overflow: hidden;
}

.flow-editor__hint {
    font-size: 13px;
    color: var(--el-text-color-secondary);
}

.flow-editor__connection {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
}
</style>
