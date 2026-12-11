<script setup lang="ts">
/**
 * 配置中心管理页：`infra_config(category = env)` 的增删改 + 分组浏览。
 *
 * 位置说明：页面属于 `@zjarlin/config-center`（配置能力的本体），设置中心的**页签接入**
 * 在 `@zjarlin/layout` 的 `SettingsTabsCompiletimePlugin`（token 与消费方都在壳里）。
 * 反过来 import `@zjarlin/layout` 会成包级环（layout 已经依赖 config-center），
 * 所以这里只做正文，不注册页签。
 *
 * 分组是**前端展示层**：`category` 固定是 `env`，是后端筛选条件而不是用户分类；
 * 分组按键名前缀从 `config-groups.ts` 派生，同一条记录的分组永远可由键名复算。
 */
import { computed, onMounted, onScopeDispose, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
  ConfigCenterManagementService,
  type ConfigCenterEntry,
} from '../../shared/index.ts'
import {
  configCenterGroupIdOf,
  groupConfigCenterEntries,
  groupLabelOf,
  isBootstrapOnlyKey,
  isSensitiveKey,
} from './config-groups.ts'
import { configCenterText as text } from './frontend-config.ts'

const service = useService(ConfigCenterManagementService)
const controller = new AbortController()
const rows = ref<ConfigCenterEntry[]>([])
const loading = ref(false)
const error = ref('')
const query = ref('')
/** 当前分组：`all` 或某个分组的 id；筛选后若该组消失就回到「全部」。 */
const activeGroup = ref('all')
/** 已展开（显示真实值）的敏感键。 */
const revealed = reactive(new Set<string>())
const editingId = ref<string>()
const draft = reactive({
  key: '',
  value: '',
  description: '',
  deletable: true,
})

const groups = computed(() => groupConfigCenterEntries(rows.value, { query: query.value }))
const visibleGroups = computed(() =>
  activeGroup.value === 'all'
    ? groups.value
    : groups.value.filter((group) => group.id === activeGroup.value),
)
const total = computed(() => rows.value.length)
const matched = computed(() =>
  groups.value.reduce((sum, group) => sum + group.entries.length, 0),
)
const draftGroup = computed(() => (draft.key.trim() ? groupLabelOf(draft.key) : ''))
const editing = computed(() => editingId.value !== undefined)

// 搜索把当前分组排空时回到「全部」：否则标题栏仍写着该组，下面却是一片空白，
// 看起来像「这一组的行都不见了」。
watch(groups, (list) => {
  if (activeGroup.value !== 'all' && !list.some((group) => group.id === activeGroup.value)) {
    activeGroup.value = 'all'
  }
})

function resetDraft() {
  editingId.value = undefined
  draft.key = ''
  draft.value = ''
  draft.description = ''
  draft.deletable = true
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    rows.value = [...(await service.list(controller.signal))]
  } catch (cause) {
    if (!controller.signal.aborted)
      error.value = cause instanceof Error ? cause.message : text.loadFailed
  } finally {
    loading.value = false
  }
}

function edit(row: ConfigCenterEntry) {
  editingId.value = row.id
  draft.key = row.key
  draft.value = row.value
  draft.description = row.description
  draft.deletable = row.deletable
  // 编辑已有行时把分组切到它所在的那一组：否则保存后看起来「值没更新」。
  activeGroup.value = configCenterGroupIdOf(row.key)
}

async function save() {
  const key = draft.key.trim()
  if (!key) return
  loading.value = true
  error.value = ''
  try {
    await service.save(
      {
        ...(editingId.value === undefined ? {} : { id: editingId.value }),
        key,
        value: draft.value,
        description: draft.description,
        deletable: draft.deletable,
      },
      controller.signal,
    )
    ElMessage.success(text.saved)
    activeGroup.value = configCenterGroupIdOf(key)
    resetDraft()
    await load()
  } catch (cause) {
    if (!controller.signal.aborted)
      error.value = cause instanceof Error ? cause.message : text.saveFailed
  } finally {
    loading.value = false
  }
}

async function remove(row: ConfigCenterEntry) {
  if (!row.id || !row.deletable) return
  const confirmed = await ElMessageBox.confirm(
    text.removePrompt(row.key),
    text.removeTitle,
    { type: 'warning' },
  ).then(
    () => true,
    () => false,
  )
  if (!confirmed) return
  loading.value = true
  error.value = ''
  try {
    await service.remove(row.id, controller.signal)
    ElMessage.success(text.removed)
    if (editingId.value === row.id) resetDraft()
    await load()
  } catch (cause) {
    if (!controller.signal.aborted)
      error.value = cause instanceof Error ? cause.message : text.removeFailed
  } finally {
    loading.value = false
  }
}

/** 值是否按敏感键遮罩：默认遮住，可逐个临时显示。 */
function isMasked(row: ConfigCenterEntry): boolean {
  return isSensitiveKey(row.key) && !revealed.has(row.key)
}

function toggleReveal(row: ConfigCenterEntry) {
  if (revealed.has(row.key)) revealed.delete(row.key)
  else revealed.add(row.key)
}

function displayValue(row: ConfigCenterEntry): string {
  return isMasked(row) ? '••••••••' : row.value || '（空）'
}

onMounted(load)
onScopeDispose(() => controller.abort())
</script>

<template>
  <section v-loading="loading" class="config-center-management" :aria-busy="loading">
    <ElAlert :title="text.intro" type="info" :closable="false" />
    <ElAlert v-if="error" :title="error" type="error" :closable="false" />

    <div class="mt-3 mb-3 flex flex-wrap items-center gap-2">
      <ElInput
        v-model="query"
        :placeholder="text.searchPlaceholder"
        clearable
        class="max-w-[320px]"
      />
      <ElButton @click="load">{{ text.reload }}</ElButton>
    </div>

    <ElForm label-position="top" class="mb-3" @submit.prevent="save">
      <ElAlert
        v-if="editing"
        :title="text.editing(draft.key)"
        type="warning"
        :closable="false"
        class="mb-2"
      />
      <ElFormItem :label="text.form.key">
        <ElInput v-model="draft.key" placeholder="MINIO_ENDPOINT" />
      </ElFormItem>
      <ElFormItem :label="text.form.value">
        <ElInput
          v-model="draft.value"
          :type="draft.key.trim() && isSensitiveKey(draft.key) ? 'password' : 'text'"
          :show-password="Boolean(draft.key.trim() && isSensitiveKey(draft.key))"
          autocomplete="off"
        />
      </ElFormItem>
      <ElFormItem :label="text.form.description">
        <ElInput v-model="draft.description" />
      </ElFormItem>
      <ElFormItem>
        <ElCheckbox v-model="draft.deletable">{{ text.form.deletable }}</ElCheckbox>
      </ElFormItem>
      <ElFormItem v-if="draftGroup" :label="text.form.currentGroup">
        <ElTag size="small" type="info">{{ draftGroup }}</ElTag>
      </ElFormItem>
      <ElFormItem>
        <ElButton type="primary" native-type="submit" :disabled="!draft.key.trim()">
          {{ text.form.save }}
        </ElButton>
        <ElButton v-if="editing" @click="resetDraft">{{ text.form.cancel }}</ElButton>
      </ElFormItem>
    </ElForm>

    <div class="mb-2 flex flex-wrap items-center justify-between gap-3" role="status" aria-live="polite">
      <span class="text-xs opacity-70">{{ text.summary(total, matched, groups.length) }}</span>
      <ElSelect v-model="activeGroup" size="small" class="w-[180px]" :aria-label="text.groupFilter">
        <ElOption :label="text.allGroups" value="all" />
        <ElOption
          v-for="group in groups"
          :key="group.id"
          :label="`${group.label} · ${group.entries.length}`"
          :value="group.id"
        />
      </ElSelect>
    </div>

    <ElEmpty v-if="matched === 0" :description="text.empty" />

    <section
      v-for="group in visibleGroups"
      :key="group.id"
      class="mt-4"
      :aria-label="group.label"
    >
      <h3 class="mt-0 mb-2 flex items-center gap-2 text-sm font-medium">
        {{ group.label }}
        <ElTag size="small" type="info">{{ text.groupCount(group.entries.length) }}</ElTag>
      </h3>
      <ElTable :data="group.entries" stripe row-key="key">
        <ElTableColumn prop="key" :label="text.form.key" min-width="220">
          <template #default="scope">
            <span class="mr-1.5">{{ scope.row.key }}</span>
            <ElTag v-if="isBootstrapOnlyKey(scope.row.key)" size="small" type="warning">
              {{ text.bootstrapBadge }}
            </ElTag>
            <ElTag v-if="isSensitiveKey(scope.row.key)" size="small" type="danger">
              {{ text.sensitiveBadge }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn :label="text.form.value" min-width="260">
          <template #default="scope">
            <span class="mr-1.5 break-all">{{ displayValue(scope.row) }}</span>
            <ElButton
              v-if="isSensitiveKey(scope.row.key)"
              link
              type="primary"
              @click="toggleReveal(scope.row)"
            >
              {{ isMasked(scope.row) ? text.revealValue : text.hideValue }}
            </ElButton>
          </template>
        </ElTableColumn>
        <ElTableColumn
          prop="description"
          :label="text.form.description"
          min-width="200"
          show-overflow-tooltip
        />
        <ElTableColumn :label="text.form.deletable" width="100">
          <template #default="scope">
            {{ scope.row.deletable ? text.columns.yes : text.columns.no }}
          </template>
        </ElTableColumn>
        <ElTableColumn :label="text.columns.actions" width="140" fixed="right">
          <template #default="scope">
            <ElButton link type="primary" @click="edit(scope.row)">{{ text.columns.edit }}</ElButton>
            <ElButton
              v-if="scope.row.deletable"
              link
              type="danger"
              @click="remove(scope.row)"
            >
              {{ text.columns.remove }}
            </ElButton>
          </template>
        </ElTableColumn>
      </ElTable>
    </section>
  </section>
</template>
