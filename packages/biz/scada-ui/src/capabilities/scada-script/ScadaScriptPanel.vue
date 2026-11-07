<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useI18n } from '../../host/i18n'
import request from '../../host/request'
import {
  BUILTIN_FUNCTIONS,
  completeMembers,
  functionPrototype,
  run
} from './scada-script.mjs'
import {
  assetFunctions,
  assetObjects,
  buildSandbox,
  completions,
  signatureOf
} from '../script-sandbox/script-sandbox.mjs'
import type { ScadaResource, VariableReading } from '../../workspace/desktop'

const { t } = useI18n()
const props = defineProps<{ projectId?: string }>()

// 脚本沙箱来自项目已保存的资产：位号成为对象（带读数、工程属性与报警限），
// 项目函数成为可调用函数（参数类型契约与后台运行期一致）。
const assets = ref<ScadaResource[]>([])
const readings = ref<VariableReading[]>([])
const assetsLoading = ref(false)
const assetsError = ref('')
let assetsRequest = 0

const newScriptSource = 'dim result\nresult = 0'
const source = ref(newScriptSource)

const permissions = ref('alarm.raise')
const userName = ref('operator')

// 项目位号与函数构成脚本可见的对象与函数定义；未选择项目时是空沙箱，脚本仍可运行。
const objects = computed(() => assetObjects(assets.value, readings.value))
const projectFunctions = computed(() => assetFunctions(assets.value))
const sandbox = computed(() =>
  buildSandbox(assets.value, readings.value, {
    permissions: permissions.value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
    user: userName.value
  })
)
const projectFunctionNames = computed(() => Object.keys(projectFunctions.value))
const suggestions = computed(() => completions(filterText.value, sandbox.value))

async function loadAssets() {
  const requestId = ++assetsRequest
  const projectId = props.projectId
  if (!projectId) {
    assets.value = []
    readings.value = []
    assetsLoading.value = false
    return
  }
  assetsLoading.value = true
  assetsError.value = ''
  try {
    const state = await request.get<{ assets: ScadaResource[] }>({
      url: '/iot/scada-asset/state',
      params: { projectId }
    })
    if (requestId !== assetsRequest || projectId !== props.projectId) return
    assets.value = state.assets ?? []
    const runtime = await request.get<{ values: VariableReading[] }>({
      url: '/iot/scada-asset/runtime',
      params: { projectId }
    })
    if (requestId !== assetsRequest || projectId !== props.projectId) return
    readings.value = runtime.values ?? []
  } catch (cause) {
    if (requestId === assetsRequest) assetsError.value = String((cause as Error).message ?? cause)
  } finally {
    if (requestId === assetsRequest) assetsLoading.value = false
  }
}

watch(() => props.projectId, loadAssets, { immediate: true })

const result = ref<ReturnType<typeof run> | null>(null)
const error = ref('')

// 脚本资产：脚本已能保存为项目资产，因此选择、改名与保存都按资产语义走（含修订冲突）。
const scripts = computed(() => assets.value.filter((asset) => asset.kind === 'SCRIPT'))
const selectedCode = ref('')
const scriptCode = ref('')
const scriptName = ref('')
const selectedScript = computed(() => scripts.value.find((asset) => asset.code === selectedCode.value))
// 选中项变化时同步标识与名称输入；取消选中（新建）时清空。
watch(selectedScript, (script) => {
  scriptCode.value = script?.code ?? ''
  scriptName.value = script?.name ?? ''
})
const saveBusy = ref(false)
const saveError = ref('')
interface ArchivedScript {
  id: string
  code: string
  name: string
  revision: string
}
const recycleVisible = ref(false)
const archivedScripts = ref<ArchivedScript[]>([])
const recycleTotal = ref(0)
const recyclePage = ref(1)
const recycleBusy = ref(false)
const recycleError = ref('')
let recycleRequest = 0
const savedSource = ref('')
const scriptDirty = computed(() => Boolean(selectedScript.value) && (
  source.value !== savedSource.value ||
  scriptCode.value !== selectedScript.value?.code ||
  scriptName.value !== selectedScript.value?.name
))
const newScriptDirty = computed(() => !selectedScript.value && (
  scriptCode.value.trim() !== '' ||
  scriptName.value.trim() !== '' ||
  source.value !== newScriptSource
))
const unsavedScript = computed(() => scriptDirty.value || newScriptDirty.value)
watch(() => props.projectId, () => {
  recycleRequest++
  recycleVisible.value = false
  archivedScripts.value = []
  recycleTotal.value = 0
  recyclePage.value = 1
  recycleBusy.value = false
  newScript()
})

/** 选中脚本：把源码载入编辑器，并清掉上一份的试算结果与错误标记。 */
function selectScript(code: string) {
  const script = scripts.value.find((asset) => asset.code === code)
  if (!script) return
  selectedCode.value = code
  source.value = String(script.content.source ?? '')
  savedSource.value = source.value
  result.value = null
  error.value = ''
  issue.value = null
  activeLine.value = 0
}

/** 新建脚本：清空源码并进入未保存状态（保存时按新标识创建）。 */
function newScript() {
  selectedCode.value = ''
  scriptCode.value = ''
  scriptName.value = ''
  source.value = newScriptSource
  savedSource.value = ''
  result.value = null
  error.value = ''
  issue.value = null
  activeLine.value = 0
}

/** 保存为项目资产：携带当前修订，并发修改由后端按 409 拒绝。 */
async function saveScript() {
  if (!props.projectId || saveBusy.value) return
  const code = (scriptCode.value || '').trim()
  if (!code) {
    saveError.value = t('scada.scriptCodeRequired')
    return
  }
  saveBusy.value = true
  saveError.value = ''
  try {
    const state = await request.put<{ assets: ScadaResource[] }>({
      url: '/iot/scada-asset/resource',
      params: { projectId: props.projectId },
      data: {
        ...(selectedScript.value ? { id: selectedScript.value.id } : {}),
        expectedRevision: selectedScript.value?.revision ?? '0',
        code,
        name: (scriptName.value || code).trim(),
        kind: 'SCRIPT',
        content: { source: source.value }
      }
    })
    assets.value = state.assets ?? []
    selectedCode.value = code
    savedSource.value = source.value
    ElMessage.success(t('scada.scriptSaved'))
  } catch (cause) {
    saveError.value = String((cause as Error).message ?? cause)
  } finally {
    saveBusy.value = false
  }
}

async function loadArchived(page = recyclePage.value) {
  if (!props.projectId || recycleBusy.value) return
  const requestId = ++recycleRequest
  const projectId = props.projectId
  recycleBusy.value = true
  recycleError.value = ''
  try {
    const result = await request.get<{ list: ArchivedScript[]; total: number | string }>({
      url: '/iot/scada-asset/archived',
      params: { projectId, kind: 'SCRIPT', pageNo: page, pageSize: 20 }
    })
    if (requestId !== recycleRequest || projectId !== props.projectId) return
    archivedScripts.value = result.list ?? []
    recycleTotal.value = Number(result.total ?? 0)
    recyclePage.value = page
  } catch (cause) {
    if (requestId === recycleRequest && projectId === props.projectId) {
      recycleError.value = String((cause as Error).message ?? cause)
    }
  } finally {
    if (requestId === recycleRequest) recycleBusy.value = false
  }
}

async function archiveScript() {
  const script = selectedScript.value
  const projectId = props.projectId
  if (!script || !projectId || saveBusy.value || unsavedScript.value) return
  try {
    await ElMessageBox.confirm(t('scada.scriptArchiveConfirm', { name: script.name }), t('scada.confirmChange'), {
      type: 'warning'
    })
  } catch {
    return
  }
  if (projectId !== props.projectId || selectedScript.value?.id !== script.id) return
  saveBusy.value = true
  saveError.value = ''
  try {
    const state = await request.post<{ assets: ScadaResource[] }>({
      url: '/iot/scada-asset/delete-resource',
      params: { projectId },
      data: { id: script.id, expectedRevision: script.revision }
    })
    assets.value = state.assets ?? []
    newScript()
    ElMessage.success(t('scada.scriptArchived'))
  } catch (cause) {
    saveError.value = String((cause as Error).message ?? cause)
  } finally {
    saveBusy.value = false
  }
}

async function restoreScript(script: ArchivedScript) {
  const projectId = props.projectId
  if (!projectId || recycleBusy.value || unsavedScript.value) return
  try {
    await ElMessageBox.confirm(t('scada.recycleConfirm', { name: script.name }), t('scada.confirmChange'), {
      type: 'warning'
    })
  } catch {
    return
  }
  if (projectId !== props.projectId) return
  recycleBusy.value = true
  recycleError.value = ''
  try {
    const state = await request.post<{ assets: ScadaResource[] }>({
      url: '/iot/scada-asset/restore-resource',
      params: { projectId },
      data: { id: script.id, expectedRevision: script.revision }
    })
    const restored = state.assets?.find((asset) => asset.id === script.id && asset.kind === 'SCRIPT')
    if (!restored) throw new Error(t('scada.assetUnavailable'))
    assets.value = state.assets
    recycleVisible.value = false
    selectScript(restored.code)
    ElMessage.success(t('scada.recycleDone'))
  } catch (cause) {
    recycleError.value = String((cause as Error).message ?? cause)
    recycleBusy.value = false
    await loadArchived(recyclePage.value)
  } finally {
    recycleBusy.value = false
  }
}


// 语法错误定位：解析器给出行列，编辑器据此标出出错行并支持跳转。
interface ScriptIssue {
  message: string
  line?: number
  column?: number
}
const issue = ref<ScriptIssue | null>(null)
const activeLine = ref(0)
const editor = ref<{ textarea: HTMLTextAreaElement; focus: () => void }>()

/** 行号列表：编辑器左侧与正文逐行对应，行数变化时自动增减。 */
const lineNumbers = computed(() => source.value.split('\n').map((_, index) => index + 1))

/** 跳到出错行并把光标放到该行行首（列位置由解析器给出，行内偏移不强行设置）。 */
function gotoIssue() {
  const line = issue.value?.line
  if (!line) return
  activeLine.value = line
  const textarea = editor.value?.textarea
  if (!textarea) return
  const lines = source.value.split('\n')
  const offset = lines.slice(0, line - 1).reduce((total, text) => total + text.length + 1, 0)
  textarea.focus()
  textarea.setSelectionRange(offset, offset + (lines[line - 1]?.length ?? 0))
  // 让出错行滚到可见区域中部，而不是贴在上下边缘。
  textarea.scrollTop = Math.max(0, (line - 3) * 20)
}

/** 编辑正文时清掉旧的行内标记，避免指向已经改过的位置。 */
function onSourceInput() {
  if (issue.value) {
    issue.value = null
    activeLine.value = 0
  }
}


// 名称过滤输入与结果（智能辅助一）：候选来自真实沙箱，项目函数带签名。
const filterText = ref('')

// 名称提示输入（智能辅助二）：对象名后输入“.”。
const memberText = ref('')
const memberResults = computed(() => completeMembers(memberText.value, sandbox.value))

// 函数原型提示（智能辅助三）。
const prototypeName = ref('Round')
const prototype = computed(() => functionPrototype(prototypeName.value, { functions: projectFunctions.value }))

const functionOptions = computed(() => [
  // 项目函数排在前面：它们是这个项目里真正可用的业务函数。
  ...Object.entries(projectFunctions.value).map(([name, definition]) => ({
    value: name,
    label: `${signatureOf(name, definition)} · ${t('scada.scriptProjectFunction')}`
  })),
  ...Object.entries(BUILTIN_FUNCTIONS).map(([name, definition]) => ({
    value: name,
    label: `${name} · ${definition.category}`
  }))
])

function execute() {
  try {
    error.value = ''
    issue.value = null
    activeLine.value = 0
    result.value = run(source.value, sandbox.value)
  } catch (cause) {
    const failure = cause as Error & { line?: number; column?: number; detail?: string }
    error.value = failure.message ?? String(cause)
    // 解析器带行列时同时记录结构化的位置，供"跳到出错行"使用。
    issue.value = typeof failure.line === 'number'
      ? { message: failure.detail ?? failure.message, line: failure.line, column: failure.column }
      : { message: failure.message ?? String(cause) }
    result.value = null
  }
}
</script>

<template>
  <div class="scada-script">
    <div class="panel">
      <div class="panel-head">{{ t('scada.scriptTitle') }}</div>
      <el-alert v-if="assetsError" :title="assetsError" type="warning" :closable="false" show-icon />
      <div class="hint script-assets">
        {{
          props.projectId
            ? t('scada.scriptAssets', { variables: Object.keys(objects).length, functions: projectFunctionNames.length })
            : t('scada.scriptNoProject')
        }}
      </div>
      <div class="script-asset-bar">
        <el-select
          :model-value="selectedCode"
          size="small"
          clearable
          :placeholder="t('scada.scriptSelectHint')"
          class="script-select"
          @update:model-value="(value) => value && selectScript(String(value))"
        >
          <el-option
            v-for="script in scripts"
            :key="script.id"
            :value="script.code"
            :label="`${script.name} · ${script.code}`"
          />
        </el-select>
        <el-button size="small" @click="newScript">{{ t('scada.scriptNew') }}</el-button>
        <el-input v-model="scriptCode" size="small" class="script-field" :placeholder="t('scada.scriptCode')" />
        <el-input v-model="scriptName" size="small" class="script-field" :placeholder="t('scada.scriptName')" />
        <el-button
          type="primary"
          size="small"
          :loading="saveBusy"
          :disabled="!props.projectId"
          @click="saveScript"
          >{{ t('scada.scriptSave') }}</el-button
        >
        <el-button
          size="small"
          :disabled="!selectedScript || unsavedScript || saveBusy"
          @click="archiveScript"
        >{{ t('scada.scriptArchive') }}</el-button>
        <el-button
          size="small"
          :disabled="!props.projectId || unsavedScript || saveBusy"
          @click="recycleVisible = true; loadArchived(1)"
        >{{ t('scada.recycleBin') }}</el-button>
      </div>
      <el-alert v-if="saveError" :title="saveError" type="error" :closable="false" show-icon />
      <p v-if="!scripts.length" class="hint">{{ t('scada.scriptEmpty') }}</p>
      <div class="script-editor">
        <ol class="script-lines" :aria-hidden="true">
          <li
            v-for="line in lineNumbers"
            :key="line"
            :class="{ 'is-error': issue?.line === line, 'is-active': activeLine === line }"
            >{{ line }}</li
          >
        </ol>
        <el-input
          ref="editor"
          v-model="source"
          type="textarea"
          :rows="14"
          spellcheck="false"
          class="mono script-source"
          :class="{ 'is-error': Boolean(issue?.line) }"
          :aria-invalid="Boolean(error)"
          :aria-describedby="error ? 'script-error' : undefined"
          @input="onSourceInput"
        />
      </div>
      <div class="row">
        <el-button type="primary" @click="execute">{{ t('scada.scriptRun') }}</el-button>
        <el-button :disabled="!issue?.line" @click="gotoIssue">{{
          t('scada.scriptGotoError')
        }}</el-button>
        <span class="hint">{{ t('scada.scriptHint') }}</span>
      </div>
      <el-alert
        v-if="error"
        id="script-error"
        :title="error"
        :description="issue?.line ? t('scada.scriptErrorAt', { line: issue.line, column: issue.column }) : ''"
        type="error"
        :closable="false"
        show-icon
      />
      <div v-if="result" class="result">
        <div class="subhead">{{ t('scada.scriptVariables') }}</div>
        <div v-for="(value, name) in result.variables" :key="name" class="var">
          <span class="var-name mono">{{ name }}</span>
          <span class="var-value mono">{{ JSON.stringify(value) }}</span>
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.scriptContext') }}</div>
      <div class="field">
        <span>{{ t('scada.scriptPermission') }}</span>
        <el-input v-model="permissions" size="small" placeholder="alarm.raise, point.write" />
      </div>
      <div class="field">
        <span>{{ t('scada.scriptUser') }}</span>
        <el-input v-model="userName" size="small" />
      </div>

      <div class="subhead">{{ t('scada.scriptNameFilter') }}</div>
      <el-input v-model="filterText" size="small" :placeholder="t('scada.scriptNameFilterHint')" />
      <div class="suggestions">
        <el-tag v-for="item in suggestions" :key="item.name" size="small">{{ item.name }}</el-tag>
      </div>

      <div class="subhead">{{ t('scada.scriptMemberHint') }}</div>
      <el-input v-model="memberText" size="small" />
      <div class="suggestions">
        <el-tag v-for="item in memberResults" :key="item.name" size="small" :type="item.kind === 'function' ? 'success' : 'info'">
          {{ item.name }} · {{ item.type }}
        </el-tag>
      </div>

      <div class="subhead">{{ t('scada.scriptPrototype') }}</div>
      <el-select v-model="prototypeName" size="small" filterable>
        <el-option v-for="option in functionOptions" :key="option.value" :value="option.value" :label="option.label" />
      </el-select>
      <div v-if="prototype" class="prototype mono">
        {{ prototype.name }}(<span v-for="(param, index) in prototype.params" :key="param.name"
          ><span v-if="index > 0">, </span>{{ param.name }}: {{ param.type }}<span v-if="param.optional">?</span></span
        >) : {{ prototype.returns }}
      </div>
    </div>
    <el-dialog v-model="recycleVisible" :title="t('scada.recycleBin')" width="min(660px, 96vw)">
      <el-alert v-if="recycleError" :title="recycleError" type="error" :closable="false" />
      <el-table v-loading="recycleBusy" :data="archivedScripts" size="small" max-height="420">
        <el-table-column prop="name" :label="t('scada.assetName')" min-width="150" />
        <el-table-column prop="code" :label="t('scada.assetCode')" min-width="130" />
        <el-table-column prop="revision" :label="t('scada.assetRevision')" width="90" />
        <el-table-column :label="t('scada.changeRestore')" width="100">
          <template #default="{ row }">
            <el-button link type="primary" :disabled="recycleBusy" @click="restoreScript(row)">
              {{ t('scada.changeRestore') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination
        v-if="recycleTotal > 20"
        :current-page="recyclePage"
        :page-size="20"
        :total="recycleTotal"
        layout="prev, pager, next"
        @current-change="loadArchived"
      />
    </el-dialog>
  </div>
</template>

<style scoped>
.scada-script {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.panel {
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  padding: 12px;
}
.panel-head {
  font-weight: 600;
  margin-bottom: 8px;
}
.mono {
  font-family: monospace;
}
.script-asset-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
  flex-wrap: wrap;
}
.script-select {
  min-width: 220px;
  flex: 1;
}
.script-field {
  width: 140px;
}
/* 行号与正文并排且行高一致，出错行在两侧同时标出。 */
.script-editor {
  display: flex;
  gap: 6px;
  align-items: stretch;
}
.script-lines {
  margin: 0;
  padding: 6px 6px 6px 0;
  list-style: none;
  text-align: right;
  color: var(--el-text-color-secondary);
  font-family: monospace;
  font-size: 12px;
  line-height: 20px;
  user-select: none;
  min-width: 34px;
}
.script-lines li.is-error {
  color: var(--el-color-danger);
  font-weight: 600;
}
.script-lines li.is-active {
  background: var(--el-color-danger-light-9, #fef0f0);
}
.script-source {
  flex: 1;
}
.script-source.is-error :deep(.el-textarea__inner) {
  box-shadow: 0 0 0 1px var(--el-color-danger) inset;
}
.row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 10px 0;
}
.hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.result,
.field,
.subhead {
  margin-top: 10px;
}
.subhead {
  font-weight: 500;
  margin-bottom: 6px;
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
}
.var {
  display: flex;
  gap: 10px;
  padding: 2px 0;
}
.var-name {
  color: var(--el-color-primary);
  min-width: 80px;
}
.suggestions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
  min-height: 24px;
}
.prototype {
  margin-top: 8px;
  color: var(--el-text-color-regular);
}
</style>
