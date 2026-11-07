<!-- 所属项目：设备/产品归属的唯一变更入口，只改资产表的 project_id。 -->
<template>
  <section v-if="assetId != null" class="asset-project">
    <div class="heading">
      <strong>所属项目</strong>
      <span class="hint">变更后资产在新项目中可见；装配、连接与历史数据不变。</span>
    </div>
    <div class="row">
      <span class="current">{{ currentName }}</span>
      <el-button :disabled="readonly || loading" @click="open">变更所属项目</el-button>
    </div>
    <el-dialog v-model="visible" title="变更所属项目" width="420px" append-to-body>
      <el-select v-model="target" filterable placeholder="选择目标项目" class="target-select">
        <el-option
          v-for="project in projects"
          :key="project.id"
          :value="project.id"
          :label="project.name"
          :disabled="project.id === currentProjectId"
        />
      </el-select>
      <template #footer>
        <el-button @click="visible = false">取消</el-button>
        <el-button
          type="primary"
          :loading="saving"
          :disabled="!target || target === currentProjectId"
          @click="submit"
          >确认变更</el-button
        >
      </template>
    </el-dialog>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import request from '@/config/axios'

interface ProjectSummary {
  id: string
  name: string
}

const props = withDefaults(
  defineProps<{
    modelCode: 'iotDevice' | 'iotProduct'
    assetId?: string | number | null
    projectId?: string | number | null
    readonly?: boolean
  }>(),
  { assetId: null, projectId: null, readonly: false }
)
const emit = defineEmits<{ changed: [projectId: string] }>()
const projects = ref<ProjectSummary[]>([])
const loading = ref(false)
const saving = ref(false)
const visible = ref(false)
const target = ref('')
const currentProjectId = ref(String(props.projectId ?? ''))

const current = computed(() =>
  projects.value.find((project) => project.id === currentProjectId.value)
)
const currentName = computed(
  () => current.value?.name || (currentProjectId.value ? currentProjectId.value : '未归属项目')
)

/** 列表页可能不返回 projectId；缺失时按 id 取一次资产记录补上。 */
async function resolveCurrent() {
  if (currentProjectId.value || props.assetId == null) return
  const kind = props.modelCode === 'iotProduct' ? 'product' : 'device'
  const record = await request.get<Record<string, unknown>>({
    url: `/iot/${kind}/get`,
    params: { id: String(props.assetId) }
  })
  if (record?.projectId != null) currentProjectId.value = String(record.projectId)
}

async function load() {
  loading.value = true
  try {
    projects.value = await request.get<ProjectSummary[]>({ url: '/iot/project/accessible' })
  } finally {
    loading.value = false
  }
}
function open() {
  target.value = currentProjectId.value
  visible.value = true
}
async function submit() {
  if (!target.value || props.assetId == null) return
  const kind = props.modelCode === 'iotProduct' ? 'product' : 'device'
  saving.value = true
  try {
    await request.post({
      url: `/iot/${kind}/change-project`,
      data: { id: String(props.assetId), projectId: target.value }
    })
    visible.value = false
    ElMessage.success(`已变更到「${projects.value.find((p) => p.id === target.value)?.name ?? target.value}」`)
    emit('changed', target.value)
    await load()
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  load()
  resolveCurrent()
})
watch(
  () => props.projectId,
  (value) => {
    currentProjectId.value = String(value ?? '')
    if (!visible.value) target.value = currentProjectId.value
  }
)
</script>
<style scoped>
.asset-project {
  display: grid;
  gap: 8px;
  margin-top: 16px;
  padding: 12px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}
.heading,
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.heading {
  align-items: baseline;
}
.hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.current {
  font-weight: 600;
}
.target-select {
  width: 100%;
}
</style>
