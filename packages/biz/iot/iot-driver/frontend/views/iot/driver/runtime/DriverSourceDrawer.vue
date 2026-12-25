<script setup lang="ts">
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { UiButton, UiAlert, UiForm, UiFormItem, UiInput } from '@zjarlin/ui-overlay'
import { computed, nextTick, ref, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { formatTime } from '@zjarlin/ui-foundation/time/format-time'
import {
  RuntimeDriverService,
  type RuntimeDriverDescriptor,
  type RuntimeDriverDiagnostic,
  type RuntimeDriverValidationVO,
  type RuntimeDriverVO
} from '../../../../../shared/index.ts'
import {
  diagnosticLabelOf,
  parameterCountOf,
  transportLabelOf,
  versionLabelOf
} from './driver-runtime-view.ts'
import DriverSourceEditor from './DriverSourceEditor.vue'
/**
 * 源码抽屉：模板、编辑、校验与保存都在这里。
 *
 * 保存只写草稿，启用仍在页面卡片上单独确认。这个边界是有意的：校验会执行工厂，
 * 但只有启用才会让采集 worker 去装载，两个动作的风险不同。
 */
const props = defineProps<{ canManage: boolean }>()
const emit = defineEmits<{ success: [] }>()
const service = useService(RuntimeDriverService)
const message = useMessage()
const visible = ref(false)
const mode = ref<'create' | 'update'>('create')
const current = ref<RuntimeDriverVO>()
const source = ref('')
const name = ref('')
const loading = ref(false)
const saving = ref(false)
const validating = ref(false)
const loadError = ref('')
const validation = ref<RuntimeDriverValidationVO>()
const validatedSource = ref('')
const editorRef = ref<{
  markLine: (line: number, message: string) => void
  clearMarkers: () => void
}>()
let loadToken = 0
const title = computed(() => {
  if (mode.value === 'create') {
    return '新建运行期驱动'
  }
  return current.value === undefined ? '编辑运行期驱动' : `编辑 ${current.value.protocol}`
})
const validationCurrent = computed(() =>
  validation.value?.valid === true && validatedSource.value === source.value
)
const canValidate = computed(() =>
  props.canManage && !loading.value && !saving.value && !validating.value && source.value.trim() !== ''
)
const canSave = computed(() =>
  canValidate.value && validationCurrent.value
)
const descriptor = computed<RuntimeDriverDescriptor | undefined>(() =>
  validationCurrent.value ? validation.value?.descriptor : undefined
)
function diagnosticLine(diagnostic: RuntimeDriverDiagnostic | undefined): number | undefined {
  return diagnostic?.line
}
/**
 * 源码改动后旧的校验结论立即失效。
 *
 * 不能只在保存时比较字符串：用户会改回旧内容，但这中间看到过的「校验通过」
 * 已经和当前这份源码无关。清掉标记与摘要，避免把旧结论当成现状。
 */
watch(source, (value) => {
  if (value === validatedSource.value) {
    return
  }
  validation.value = undefined
  validatedSource.value = ''
  editorRef.value?.clearMarkers()
})
function errorMessageOf(error: unknown): string {
  return error instanceof Error && error.message.trim() !== '' ? error.message : '请求失败，请稍后重试'
}
async function open(nextMode: 'create' | 'update', row?: RuntimeDriverVO) {
  mode.value = nextMode
  current.value = row
  visible.value = true
  loading.value = true
  loadError.value = ''
  validation.value = undefined
  validatedSource.value = ''
  name.value = ''
  source.value = ''
  const token = ++loadToken
  try {
    if (nextMode === 'create') {
      const template = await service.template()
      if (token !== loadToken) {
        return
      }
      source.value = template
      return
    }
    if (row === undefined) {
      throw new Error('缺少要编辑的驱动标识')
    }
    const detail = await service.get(row.id)
    if (token !== loadToken) {
      return
    }
    current.value = detail
    name.value = detail.name
    source.value = detail.source ?? ''
    if (source.value === '') {
      loadError.value = '这条驱动没有返回源码，可能已被其他操作删除或停用'
    }
  } catch (error) {
    if (token === loadToken) {
      loadError.value = errorMessageOf(error)
    }
  } finally {
    if (token === loadToken) {
      loading.value = false
    }
  }
}
async function validate() {
  if (!canValidate.value) {
    return
  }
  validating.value = true
  validation.value = undefined
  validatedSource.value = ''
  editorRef.value?.clearMarkers()
  try {
    const text = source.value
    const result = await service.validate({ source: text })
    validation.value = result
    if (result.valid) {
      validatedSource.value = text
      return
    }
    const line = diagnosticLine(result.diagnostic)
    if (line !== undefined) {
      await nextTick()
      editorRef.value?.markLine(line, result.diagnostic?.message ?? '驱动校验失败')
    }
  } catch (error) {
    message.error(errorMessageOf(error))
  } finally {
    validating.value = false
  }
}
async function save() {
  if (!canSave.value || saving.value) {
    return
  }
  saving.value = true
  try {
    const body = {
      source: source.value,
      ...(name.value.trim() === '' ? {} : { name: name.value.trim() })
    }
    if (mode.value === 'create') {
      const created = await service.create(body)
      message.success(`已保存 ${created.protocol} 的草稿，启用前还需要在驱动运行时页确认`)
    } else if (current.value !== undefined) {
      const updated = await service.update(current.value.id, body)
      message.success(`已保存 ${updated.protocol} v${updated.version}，源码变更会先停用`)
    }
    visible.value = false
    emit('success')
  } catch (error) {
    message.error(errorMessageOf(error))
  } finally {
    saving.value = false
  }
}
function close() {
  visible.value = false
}
defineExpose({ open })
</script>
<template>
  <Drawer
    v-model="visible"
    :title="title"
    size="88%"
    :close-on-click-modal="false"
  >
    <div v-loading="loading" class="flex min-h-400px flex-col gap-12px">
      <UiAlert
        v-if="loadError"
        :title="loadError"
        type="error"
        :closable="false"
        show-icon
      />
      <div
        v-if="current"
        class="flex flex-wrap items-center gap-8px text-12px text-[var(--el-text-color-secondary)]"
      >
        <span>协议 <b class="text-[var(--el-text-color-primary)]">{{ current.protocol }}</b></span>
        <span>版本 <b class="text-[var(--el-text-color-primary)]">{{ versionLabelOf(current) }}</b></span>
        <span>传输 <b class="text-[var(--el-text-color-primary)]">{{ transportLabelOf(current.transportKind) }}</b></span>
        <span>连接参数 <b class="text-[var(--el-text-color-primary)]">{{ parameterCountOf(current) }}</b></span>
        <span v-if="current.validationError" class="text-[var(--el-color-danger)]">
          声明异常 {{ current.validationError }}
        </span>
        <span v-if="current.updateTime">
          更新于 {{ formatTime(current.updateTime, 'yyyy-MM-dd HH:mm:ss') }}
        </span>
      </div>
      <UiForm label-position="top">
        <UiFormItem label="显示名称">
          <UiInput
            v-model="name"
            maxlength="80"
            show-word-limit
            clearable
            placeholder="可选"
          />
        </UiFormItem>
      </UiForm>
      <div class="flex items-center justify-between gap-12px">
        <div class="text-13px font-500">驱动源码（TypeScript）</div>
        <div class="flex items-center gap-8px text-12px text-[var(--el-text-color-secondary)]">
          <span>{{ source.length }} 字符</span>
          <UiButton size="small" :disabled="!canValidate" :loading="validating" @click="validate">
            校验源码
          </UiButton>
        </div>
      </div>
      <DriverSourceEditor
        ref="editorRef"
        v-model="source"
        height="min(56vh, 640px)"
        :readonly="loading || !canManage"
      />
      <UiAlert
        v-if="validation && !validation.valid"
        type="error"
        :closable="false"
        show-icon
        :title="`校验失败：${validation.diagnostic ? diagnosticLabelOf(validation.diagnostic.code) : '未知原因'}`"
      >
        <div class="text-12px leading-20px">
          <div>{{ validation.diagnostic?.message ?? '服务端没有返回诊断信息' }}</div>
          <div v-if="validation.diagnostic?.line !== undefined">
            源代码第 {{ validation.diagnostic.line }} 行
          </div>
        </div>
      </UiAlert>
      <UiAlert
        v-else-if="descriptor"
        type="success"
        :closable="false"
        show-icon
        title="校验通过"
      >
        <div class="grid grid-cols-2 gap-x-24px gap-y-4px text-12px leading-20px md:grid-cols-3">
          <span>协议：<b>{{ descriptor.protocol }}</b></span>
          <span>传输：<b>{{ transportLabelOf(descriptor.transportKind) }}</b></span>
          <span>默认端口：<b>{{ descriptor.defaultPort ?? '未声明' }}</b></span>
          <span>默认字节序：<b>{{ descriptor.defaultDataFormat }}</b></span>
          <span>连接参数：<b>{{ descriptor.connectionParameters.length }} 项</b></span>
          <span>认证：<b>{{ descriptor.supportsAuth ? '支持' : '不支持' }}</b></span>
          <span>建链握手：<b>{{ descriptor.connectionHandshake ? '需要' : '不需要' }}</b></span>
          <span>
            能力：<b>
              {{ [
                descriptor.capabilities.read ? '读' : '',
                descriptor.capabilities.write ? '写' : '',
                descriptor.capabilities.bitRead ? '位读' : '',
                descriptor.capabilities.bitWrite ? '位写' : ''
              ].filter(Boolean).join(' / ') || '无声明' }}
            </b>
          </span>
          <span>单帧上限：<b>{{ descriptor.capabilities.maxBytesPerRequest }} 字节</b></span>
        </div>
      </UiAlert>
      <UiAlert
        v-else-if="source.trim() === ''"
        type="info"
        :closable="false"
        show-icon
        title="源码为空，无法校验"
      />
    </div>
    <template #footer>
      <div class="flex items-center justify-between gap-12px">
        <span class="text-12px text-[var(--el-text-color-secondary)]">
          {{ canSave ? '校验通过' : '请先校验源码' }}
        </span>
        <div class="flex items-center gap-8px">
          <UiButton @click="close">取消</UiButton>
          <UiButton type="primary" :disabled="!canSave" :loading="saving" @click="save">
            保存草稿
          </UiButton>
        </div>
      </div>
    </template>
  </Drawer>
</template>
