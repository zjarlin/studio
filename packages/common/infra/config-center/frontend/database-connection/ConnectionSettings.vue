<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { DatabaseConnectionService, type ConnectionInput, type ConnectionSettings } from '../../shared/index.ts'
import { labels } from './messages.ts'

// 页面只拿 token：请求怎么发（宿主 API / 内存桩）由装配决定，这里一行都不写。
const settings = useService(DatabaseConnectionService)
const controller = new AbortController()
const state = ref<ConnectionSettings>()
const dialect = ref<ConnectionInput['dialect']>('postgres')
const value = ref('')
const busy = ref(false)
const error = ref('')
// 模板里在 `ElForm` 的插槽内读 `state.overridden` 时，`v-if="state"` 的收窄已经失效
// （vue-tsc 报 TS18048）。用一个 computed 收住这一条判断，比在模板里写非空断言稳。
// 包根 `tsc` 不检查模板，所以这个错只在宿主 `vue-tsc` 收到本文件时才现形。
const overridden = computed(() => state.value?.overridden === true)

async function perform(action: 'load' | 'save' | 'reset') {
    if (busy.value) return
    busy.value = true
    error.value = ''
    try {
        const { signal } = controller
        const result = action === 'save'
            ? await settings.save(dialect.value === 'postgres'
                ? { dialect: 'postgres', url: value.value } : { dialect: 'sqlite', filename: value.value }, signal)
            : action === 'reset' ? await settings.reset(signal) : await settings.load(signal)
        if (signal.aborted) return
        state.value = result
        dialect.value = result.next.dialect
        value.value = result.next.dialect === 'sqlite' ? result.next.target : ''
        if (action !== 'load') ElMessage.success(action === 'save' ? labels.saved : labels.reverted)
    } catch (failure) {
        if (!controller.signal.aborted) error.value = failure instanceof Error ? failure.message : labels.failed
    } finally {
        busy.value = false
    }
}

async function restore() {
    const confirmed = await ElMessageBox.confirm(labels.resetPrompt, labels.reset, { type: 'warning' })
        .then(() => true, () => false)
    if (confirmed && !controller.signal.aborted) await perform('reset')
}
onMounted(() => perform('load'))
onScopeDispose(() => controller.abort())
</script>

<template>
    <section v-loading="busy" :aria-busy="busy">
        <ElAlert v-if="error" :title="error" type="error" :closable="false" />
        <ElButton v-if="!state && !busy" @click="perform('load')">{{ labels.retry }}</ElButton>
        <template v-if="state">
            <ElDescriptions :column="1" size="small">
                <ElDescriptionsItem :label="labels.current">{{ state.active.dialect }} · {{ state.active.target }}
                </ElDescriptionsItem>
                <ElDescriptionsItem v-if="state.restartRequired" :label="labels.next">
                    {{ state.next.dialect }} · {{ state.next.target }} <ElTag type="warning">{{ labels.pending }}
                    </ElTag>
                </ElDescriptionsItem>
            </ElDescriptions>
            <ElForm label-position="top" :disabled="busy" @submit.prevent="perform('save')">
                <ElFormItem :label="labels.dialect">
                    <ElSelect v-model="dialect" @change="value = ''">
                        <ElOption label="PostgreSQL" value="postgres" />
                        <ElOption label="SQLite" value="sqlite" />
                    </ElSelect>
                </ElFormItem>
                <ElFormItem v-if="dialect === 'postgres'" :label="labels.url">
                    <ElInput v-model="value" type="password" autocomplete="new-password" show-password
                        placeholder="postgresql://user:password@host:5432/database" />
                </ElFormItem>
                <ElFormItem v-else :label="labels.filename">
                    <ElInput v-model="value" placeholder="app.sqlite" />
                </ElFormItem>
                <ElButton type="primary" native-type="submit" :disabled="!value.trim()">{{ labels.save }}</ElButton>
                <ElButton v-if="overridden" @click="restore">{{ labels.reset }}</ElButton>
            </ElForm>
        </template>
    </section>
</template>
