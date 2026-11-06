<script lang="ts" setup>
import { ElMessage } from 'element-plus'
import { getFlow, getFlowPage, saveFlow, runFlow } from '../../../api/scadaApi'
import type { ScadaFlow, ScadaFlowDocument, ScadaFlowListItem, ScadaFlowNode, ScadaFlowNodeType } from '../../../types/scada'

defineOptions({ name: 'ScadaFlowIndex' })

const route = useRoute()
const projectKey = computed(() => String(route.query.projectKey || ''))
const flows = ref<ScadaFlowListItem[]>([])
const current = ref<ScadaFlow | null>(null)
const draft = ref<ScadaFlowDocument>({ nodes: [], connections: [], variables: [] })
const dragState = ref<{ nodeId: string; offsetX: number; offsetY: number } | null>(null)
const selectedNodeId = ref('')
const selectedNode = computed(() => draft.value.nodes.find((node) => node.nodeId === selectedNodeId.value) || null)
const selectedConfig = computed<Record<string, any>>(() => {
  if (!selectedNode.value) return {}
  selectedNode.value.config ||= {}
  return selectedNode.value.config
})

const nodeTypes: Array<{ type: ScadaFlowNodeType; label: string }> = [
  { type: 'INJECT', label: '注入' },
  { type: 'INTERVAL', label: '定时' },
  { type: 'CONDITION', label: '条件' },
  { type: 'FUNCTION', label: '函数' },
  { type: 'DEVICE_READ', label: '设备读取' },
  { type: 'DEVICE_WRITE', label: '设备写入' },
  { type: 'DELAY', label: '延迟' },
  { type: 'LOG', label: '日志' },
  { type: 'WS_OUT', label: '实时输出' },
  { type: 'SCREEN_ACTION', label: '画面动作' }
]

const loadFlows = async () => {
  if (!projectKey.value) return
  const data = await getFlowPage({ projectKey: projectKey.value, pageNo: 1, pageSize: 100 })
  flows.value = data.rows
}

const createFlow = () => {
  const key = window.prompt('流程 Key', `flow-${Date.now()}`)
  if (!key) return
  current.value = {
    flowKey: key,
    projectKey: projectKey.value,
    revision: 0,
    name: key,
    enabled: false,
    document: { nodes: [], connections: [], variables: [] },
    createdAt: '',
    updatedAt: ''
  }
  draft.value = current.value.document
}

const openFlow = async (row: ScadaFlowListItem) => {
  current.value = await getFlow(row.flowKey)
  draft.value = current.value.document
}

const addNode = (type: ScadaFlowNodeType, label: string) => {
  const index = draft.value.nodes.length
  draft.value.nodes.push({
    nodeId: `${type.toLowerCase()}-${Date.now()}`,
    type,
    name: label,
    positionX: 80 + (index % 4) * 180,
    positionY: 80 + Math.floor(index / 4) * 120,
    config: {}
  })
  selectedNodeId.value = draft.value.nodes[draft.value.nodes.length - 1].nodeId
}

const startDrag = (node: ScadaFlowNode, event: MouseEvent) => {
  dragState.value = { nodeId: node.nodeId, offsetX: event.clientX - node.positionX, offsetY: event.clientY - node.positionY }
  window.addEventListener('mousemove', onDrag)
  window.addEventListener('mouseup', stopDrag)
}

const onDrag = (event: MouseEvent) => {
  if (!dragState.value) return
  const node = draft.value.nodes.find((item) => item.nodeId === dragState.value?.nodeId)
  if (!node) return
  node.positionX = event.clientX - dragState.value.offsetX
  node.positionY = event.clientY - dragState.value.offsetY
}

const stopDrag = () => {
  dragState.value = null
  window.removeEventListener('mousemove', onDrag)
  window.removeEventListener('mouseup', stopDrag)
}

const connect = (from: ScadaFlowNode) => {
  const candidates = draft.value.nodes.filter((node) => node.nodeId !== from.nodeId)
  if (candidates.length === 0) return
  const labels = candidates.map((node, index) => `${index + 1}. ${node.name}`).join('\n')
  const selected = Number(window.prompt(`连接到:\n${labels}`))
  const target = candidates[selected - 1]
  if (!target) return
  draft.value.connections.push({
    connectionId: `${from.nodeId}-${target.nodeId}`,
    fromNodeId: from.nodeId,
    fromPort: 'out',
    toNodeId: target.nodeId,
    toPort: 'in'
  })
}

const removeNode = (node: ScadaFlowNode) => {
  draft.value.nodes = draft.value.nodes.filter((item) => item.nodeId !== node.nodeId)
  draft.value.connections = draft.value.connections.filter(
    (connection) => connection.fromNodeId !== node.nodeId && connection.toNodeId !== node.nodeId
  )
  if (selectedNodeId.value === node.nodeId) selectedNodeId.value = ''
}

const save = async () => {
  if (!current.value) return
  const saved = await saveFlow(current.value.flowKey, projectKey.value, {
    expectedRevision: current.value.revision || undefined,
    name: current.value.name,
    enabled: current.value.enabled,
    document: draft.value
  })
  current.value = saved
  draft.value = saved.document
  await loadFlows()
  ElMessage.success('流程已保存')
}

const execute = async () => {
  if (!current.value) return
  await save()
  const result = await runFlow(current.value.flowKey, {})
  ElMessage.success(`执行完成：${JSON.stringify(result?.outputs || {})}`)
}

const nodeStyle = (node: ScadaFlowNode) => ({
  left: `${node.positionX}px`,
  top: `${node.positionY}px`
})

onMounted(loadFlows)
</script>

<template>
  <ContentWrap
    v-meta:id="'scada-flow'"
    v-meta="{ page: true, name: '流程编排', path: '/scada/flow', parent: '/scada', group: '组态', componentName: 'ScadaFlowIndex' }">
    <div class="scada-flow-layout">
      <aside class="scada-flow-layout__aside">
        <div class="scada-flow-layout__head">
          <span>流程</span>
          <el-button size="small" type="primary" @click="createFlow">新建</el-button>
        </div>
        <el-menu>
          <el-menu-item
            v-for="flow in flows"
            :key="flow.flowKey"
            :class="{ 'is-active': current?.flowKey === flow.flowKey }"
            @click="openFlow(flow)"
          >
            {{ flow.name }} ({{ flow.nodeCount }})
          </el-menu-item>
        </el-menu>
      </aside>
      <main class="scada-flow-layout__main">
        <div class="scada-flow-layout__toolbar">
          <div class="scada-flow-layout__nodes">
            <el-button v-for="item in nodeTypes" :key="item.type" size="small" @click="addNode(item.type, item.label)">
              {{ item.label }}
            </el-button>
          </div>
          <template v-if="current">
            <el-input v-model="current.name" size="small" style="width: 180px" />
            <el-switch v-model="current.enabled" active-text="启用" />
            <el-button @click="save">保存</el-button>
            <el-button type="primary" @click="execute">运行</el-button>
          </template>
        </div>
        <div v-if="current" class="scada-flow-layout__canvas">
          <svg class="scada-flow-layout__edges">
            <line
              v-for="connection in draft.connections"
              :key="connection.connectionId"
              :x1="draft.nodes.find((node) => node.nodeId === connection.fromNodeId)?.positionX + 70"
              :y1="draft.nodes.find((node) => node.nodeId === connection.fromNodeId)?.positionY + 24"
              :x2="draft.nodes.find((node) => node.nodeId === connection.toNodeId)?.positionX + 70"
              :y2="draft.nodes.find((node) => node.nodeId === connection.toNodeId)?.positionY + 24"
              stroke="#94a3b8"
              stroke-width="2"
            />
          </svg>
          <div
            v-for="node in draft.nodes"
            :key="node.nodeId"
            class="scada-flow-node"
            :style="nodeStyle(node)"
            @mousedown="startDrag(node, $event)"
            @dblclick="connect(node)"
            @click="selectedNodeId = node.nodeId"
          >
            <div class="scada-flow-node__name">{{ node.name }}</div>
            <div class="scada-flow-node__type">{{ node.type }}</div>
          </div>
        </div>
        <el-empty v-else description="选择或新建流程" />
      </main>
      <aside v-if="selectedNode" class="scada-flow-layout__properties">
        <div class="scada-flow-layout__head">
          <span>节点属性</span>
          <el-button link type="danger" @click="removeNode(selectedNode)">删除</el-button>
        </div>
        <el-form label-position="top" size="small">
          <el-form-item label="名称">
            <el-input v-model="selectedNode.name" />
          </el-form-item>
          <el-form-item v-if="['INJECT', 'FUNCTION', 'WS_OUT'].includes(selectedNode.type)" label="变量">
            <el-input v-model="selectedConfig.variable" placeholder="变量名" />
          </el-form-item>
          <el-form-item v-if="selectedNode.type === 'INJECT'" label="值">
            <el-input v-model="selectedConfig.value" placeholder="字面量或变量引用" />
          </el-form-item>
          <el-form-item v-if="['CONDITION', 'FUNCTION'].includes(selectedNode.type)" label="表达式">
            <el-input v-model="selectedConfig.expression" placeholder="如 temperature > 80" />
          </el-form-item>
          <el-form-item v-if="selectedNode.type === 'FUNCTION'" label="输出变量">
            <el-input v-model="selectedConfig.output" placeholder="value" />
          </el-form-item>
          <template v-if="['DEVICE_READ', 'DEVICE_WRITE'].includes(selectedNode.type)">
            <el-form-item label="设备 ID">
              <el-input v-model="selectedConfig.deviceId" />
            </el-form-item>
            <el-form-item label="属性 Key">
              <el-input v-model="selectedConfig.propertyKey" />
            </el-form-item>
          </template>
          <el-form-item v-if="selectedNode.type === 'DEVICE_READ'" label="输出变量">
            <el-input v-model="selectedConfig.output" placeholder="默认属性 Key" />
          </el-form-item>
          <el-form-item v-if="selectedNode.type === 'DEVICE_WRITE'" label="写入值">
            <el-input v-model="selectedConfig.value" placeholder="字面量或变量引用" />
          </el-form-item>
          <el-form-item v-if="selectedNode.type === 'DELAY'" label="延迟毫秒">
            <el-input-number v-model="selectedConfig.millis" :min="0" :max="60000" />
          </el-form-item>
          <el-form-item v-if="selectedNode.type === 'LOG'" label="日志级别">
            <el-select v-model="selectedConfig.level">
              <el-option label="INFO" value="INFO" />
              <el-option label="WARN" value="WARN" />
              <el-option label="ERROR" value="ERROR" />
            </el-select>
          </el-form-item>
          <el-form-item v-if="selectedNode.type === 'LOG'" label="日志内容">
            <el-input v-model="selectedConfig.message" type="textarea" :rows="3" />
          </el-form-item>
        </el-form>
        <el-button size="small" @click="connect(selectedNode)">连接到节点</el-button>
      </aside>
    </div>
  </ContentWrap>
</template>

<style scoped>
.scada-flow-layout {
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr) 280px;
  gap: 12px;
}

.scada-flow-layout__aside {
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  overflow: hidden;
}

.scada-flow-layout__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.scada-flow-layout__main {
  min-width: 0;
}

.scada-flow-layout__properties {
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding-bottom: 12px;
  overflow: auto;
}

.scada-flow-layout__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.scada-flow-layout__nodes {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.scada-flow-layout__canvas {
  position: relative;
  height: calc(100vh - 300px);
  min-height: 520px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  overflow: hidden;
  background-color: #f8fafc;
  background-image: radial-gradient(#cbd5e1 1px, transparent 1px);
  background-size: 20px 20px;
}

.scada-flow-layout__edges {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.scada-flow-node {
  position: absolute;
  width: 140px;
  padding: 8px;
  border: 2px solid var(--el-color-primary);
  border-radius: 6px;
  background: #fff;
  cursor: move;
  user-select: none;
}

.scada-flow-node__name {
  font-size: 13px;
  font-weight: 600;
}

.scada-flow-node__type {
  margin-top: 4px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.is-active {
  color: var(--el-color-primary);
}
</style>
