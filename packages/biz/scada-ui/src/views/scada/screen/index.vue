<script lang="ts" setup>
import { ElMessage } from 'element-plus'
import { getScreen, getScreenPage, saveScreen } from '../../../api/scadaApi'
import type { ScadaScreen, ScadaScreenDocument, ScadaScreenListItem } from '../../../types/scada'
import SvgCanvasDesigner from '../../../components/SvgCanvasDesigner.vue'
import { createEmptySvg } from '../../../composables/useSvgDocument'

defineOptions({ name: 'ScadaScreenIndex' })

const route = useRoute()
const { push } = useRouter()
const projectKey = computed(() => String(route.query.projectKey || ''))
const loading = ref(false)
const screens = ref<ScadaScreenListItem[]>([])
const current = ref<ScadaScreen | null>(null)
const draft = ref<ScadaScreenDocument>({
  rootSvg: '',
  elements: [],
  variables: []
})

const loadScreens = async () => {
  if (!projectKey.value) return
  const data = await getScreenPage({ projectKey: projectKey.value, pageNo: 1, pageSize: 100 })
  screens.value = data.rows
}

const createScreen = () => {
  const key = window.prompt('画面 Key', `screen-${Date.now()}`)
  if (!key) return
  current.value = {
    screenKey: key,
    projectKey: projectKey.value,
    revision: 0,
    name: key,
    width: 1920,
    height: 1080,
    background: 'transparent',
    document: { rootSvg: createEmptySvg(1920, 1080), elements: [], variables: [] },
    createdAt: '',
    updatedAt: ''
  }
  draft.value = current.value.document
}

const openScreen = async (row: ScadaScreenListItem) => {
  loading.value = true
  try {
    current.value = await getScreen(row.screenKey)
    draft.value = current.value.document
  } finally {
    loading.value = false
  }
}

const save = async () => {
  if (!current.value) return
  const saved = await saveScreen(current.value.screenKey, projectKey.value, {
    expectedRevision: current.value.revision || undefined,
    name: current.value.name,
    width: current.value.width,
    height: current.value.height,
    background: current.value.background,
    document: draft.value
  })
  current.value = saved
  draft.value = saved.document
  await loadScreens()
  ElMessage.success('画面已保存')
}

const openRuntime = () => {
  if (!current.value) return
  push({ name: 'ScadaRuntimeIndex', query: { projectKey: projectKey.value, screenKey: current.value.screenKey } })
}

onMounted(loadScreens)
</script>

<template>
  <ContentWrap
    v-meta:id="'scada-screen'"
    v-meta="{ page: true, name: '画面工作台', path: '/scada/screen', parent: '/scada', group: '组态', componentName: 'ScadaScreenIndex' }">
    <div class="scada-screen-layout">
      <aside class="scada-screen-layout__aside">
        <div class="scada-screen-layout__head">
          <span>画面</span>
          <el-button size="small" type="primary" @click="createScreen">新建</el-button>
        </div>
        <el-empty v-if="screens.length === 0" description="暂无画面" />
        <el-menu v-else>
          <el-menu-item
            v-for="screen in screens"
            :key="screen.screenKey"
            :class="{ 'is-active': current?.screenKey === screen.screenKey }"
            @click="openScreen(screen)"
          >
            {{ screen.name }}
          </el-menu-item>
        </el-menu>
      </aside>
      <main v-loading="loading" class="scada-screen-layout__main">
        <el-empty v-if="!current" description="选择或新建一个画面" />
        <template v-else>
          <div class="scada-screen-layout__toolbar">
            <el-input v-model="current.name" size="small" style="width: 220px" />
            <el-input-number v-model="current.width" size="small" :min="1" />
            <el-input-number v-model="current.height" size="small" :min="1" />
            <el-button type="primary" @click="save">保存</el-button>
          </div>
          <SvgCanvasDesigner
            v-model="draft"
            :width="current.width"
            :height="current.height"
            :background="current.background"
          />
          <div class="scada-screen-layout__actions">
            <span>实时值绑定会在运行页生效。</span>
            <el-button @click="openRuntime">运行预览</el-button>
          </div>
        </template>
      </main>
    </div>
  </ContentWrap>
</template>

<style scoped>
.scada-screen-layout {
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr);
  gap: 12px;
}

.scada-screen-layout__aside {
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  overflow: hidden;
}

.scada-screen-layout__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.scada-screen-layout__main {
  min-width: 0;
}

.scada-screen-layout__toolbar,
.scada-screen-layout__actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.scada-screen-layout__actions {
  justify-content: space-between;
  color: var(--el-text-color-secondary);
}

.is-active {
  color: var(--el-color-primary);
}
</style>
