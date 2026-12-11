<script setup lang="ts">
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
      <ElAlert
        v-if="loadError"
        :title="loadError"
        type="error"
        :closable="false"
        show-icon
      />

      <ElAlert
        type="warning"
        :closable="false"
        show-icon
        title="信任边界：源码会在采集 worker 的主进程里执行，能访问宿主的全局对象与网络。只启用你信任的源码。"
      />

      <div class="flex flex-wrap items-center gap-8px text-12px text-[var(--el-text-color-secondary)]">
        <template v-if="current">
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
        </template>
        <span v-else>协议名与能力由工厂返回值决定，保存后才会出现在驱动运行时阵列里。</span>
      </div>

      <ElForm label-position="top">
        <ElFormItem label="显示名称">
          <ElInput
            v-model="name"
            maxlength="80"
            show-word-limit
            clearable
            placeholder="可选；留空时使用驱动声明的 protocol"
          />
        </ElFormItem>
      </ElForm>

      <div class="flex items-center justify-between gap-12px">
        <div class="text-13px font-500">驱动源码（TypeScript）</div>
        <div class="flex items-center gap-8px text-12px text-[var(--el-text-color-secondary)]">
          <span>{{ source.length }} 字符</span>
          <ElButton size="small" :disabled="!canValidate" :loading="validating" @click="validate">
            校验源码
          </ElButton>
        </div>
      </div>

      <DriverSourceEditor
        ref="editorRef"
        v-model="source"
        height="min(56vh, 640px)"
        :readonly="loading || !canManage"
      />

      <ElAlert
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
          <div v-else>该诊断没有行号，请结合错误消息检查工厂返回值与声明字段。</div>
        </div>
      </ElAlert>

      <ElAlert
        v-else-if="descriptor"
        type="success"
        :closable="false"
        show-icon
        title="校验通过，当前源码与保存按钮一致"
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
      </ElAlert>

      <ElAlert
        v-else-if="source.trim() === ''"
        type="info"
        :closable="false"
        show-icon
        title="源码为空时不能校验。先加载模板或粘贴一份 `export default` 工厂。"
      />

      <div class="text-12px leading-20px text-[var(--el-text-color-secondary)]">
        保存只写草稿。每次保存源码都会提升版本并强制停用；启用动作会重新校验，并让采集 worker
        在下次装载时读取这份声明。源码相同则不会清掉当前的启用状态。
      </div>
    </div>

    <template #footer>
      <div class="flex items-center justify-between gap-12px">
        <span class="text-12px text-[var(--el-text-color-secondary)]">
          {{ canSave ? '已通过校验，可以保存' : '保存前需要先校验当前源码' }}
        </span>
        <div class="flex items-center gap-8px">
          <ElButton @click="close">取消</ElButton>
          <ElButton type="primary" :disabled="!canSave" :loading="saving" @click="save">
            保存草稿
          </ElButton>
        </div>
      </div>
    </template>
  </Drawer>
</template>
