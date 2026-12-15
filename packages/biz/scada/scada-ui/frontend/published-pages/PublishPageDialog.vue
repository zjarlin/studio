<script setup lang="ts">
import { identifierFromName } from '@zjarlin/ui-foundation/value/name-identifier'
import { useI18n } from '@scada-host/host/i18n.ts'
import { canvasIdentityRevision } from '@scada-host/host/identity.ts'
import { ScadaPublishedPageService, type PageSummary } from '@scada-host/published-pages/api.ts'
import { checkPermi } from '@zjarlin/ui-ports/host'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { CockpitSelectionPort } from '@zjarlin/large-screen-cockpit'
import {
    ElAlert,
    ElButton,
    ElDialog,
    ElForm,
    ElFormItem,
    ElInput,
    ElOption,
    ElSelect
} from 'element-plus'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ScadaWorkshopService } from '../../shared/index.ts'

const props = defineProps<{
    screenCode: string
    screenName: string
    stateRevision: string
    disabled: boolean
}>()
const { t } = useI18n()
// 菜单登记是工作台的小动作之一：端点与字段归 backend，页面只关心「是新建还是已存在」。
const workshopService = useService(ScadaWorkshopService)
const pages = useService(ScadaPublishedPageService)
// 驾驶舱端口可能是选装能力（没装配置中心就没有偏好）：可选读取，按钮据此隐藏。
// 「把这份画面设为首屏」是发布动作的一部分，但它改的是**当前用户**的偏好，
// 所以不需要额外写权限 —— 与菜单登记（管理员动作）分成两个按钮。
const cockpit = useService(CockpitSelectionPort, { optional: true })
const visible = ref(false)
const code = ref('')
const name = ref('')
const busy = ref(false)
const error = ref('')
const notice = ref('')
const history = ref<PageSummary[]>([])
const rollbackRevision = ref('')
const checkedCode = ref('')
let sequence = 0
const current = computed(() => (checkedCode.value === code.value ? history.value[0] : undefined))
const canCreateMenu = computed(() => checkPermi(['system:menu:create', 'POST:/system/menu/create']))
const validCode = computed(() => /^[a-z][a-z0-9_-]{0,63}$/.test(code.value))

watch([() => props.screenCode, canvasIdentityRevision()], () => {
    sequence++
    visible.value = false
    code.value = ''
    history.value = []
    checkedCode.value = ''
    rollbackRevision.value = ''
    busy.value = false
})
onBeforeUnmount(() => {
    sequence++
})

function open() {
    visible.value = true
    name.value = props.screenName
    code.value = identifierFromName(props.screenName) || ''
    error.value = ''
    notice.value = ''
}
async function perform(action: (isCurrent: () => boolean) => Promise<void>) {
    const operation = ++sequence
    busy.value = true
    error.value = ''
    notice.value = ''
    try {
        await action(() => operation === sequence)
    } catch (cause) {
        if (operation === sequence) error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        if (operation === sequence) busy.value = false
    }
}
async function inspect() {
    if (!validCode.value || busy.value) return
    const selected = code.value
    await perform(async (isCurrent) => {
        const result = await pages.pageHistory(selected)
        if (!isCurrent() || selected !== code.value) return
        history.value = result
        checkedCode.value = selected
        rollbackRevision.value = ''
    })
}
async function publish() {
    if (props.disabled || !validCode.value || checkedCode.value !== code.value || busy.value) return
    await perform(async (isCurrent) => {
        const result = await pages.publishPage({
            code: code.value,
            name: name.value,
            screenCode: props.screenCode,
            expectedStateRevision: props.stateRevision,
            expectedRevision: current.value?.revision ?? '0'
        })
        if (!isCurrent()) return
        history.value = [result, ...history.value]
        notice.value = t('scada.pagePublished', { revision: result.revision })
    })
}
async function rollback() {
    const selected = current.value
    if (!selected || !rollbackRevision.value || busy.value) return
    await perform(async (isCurrent) => {
        const result = await pages.rollbackPage(code.value, rollbackRevision.value, selected.revision)
        if (!isCurrent()) return
        history.value = [result, ...history.value]
        rollbackRevision.value = ''
        notice.value = t('scada.pagePublished', { revision: result.revision })
    })
}
function setAsCockpit() {
    const selected = current.value
    if (!selected || !cockpit) return
    // `kind` 必须与呈现器一致：首屏靠它找到「谁把这个 code 画出来」。
    // 写成常量而不是从呈现器读，是因为对话框属于 scada-ui（装配壳），
    // 引入 scada-runtime 的呈现器模块会形成「壳 → 运行器 → 壳」的环。
    cockpit.select({ kind: 'scada/published-page', code: selected.code, title: selected.name })
    notice.value = t('scada.pageCockpitSet').replace('{name}', selected.name)
}

async function addMenu() {
    const selected = current.value
    if (!selected || busy.value || !canCreateMenu.value) return
    const path = `/scada/published/${selected.code}`
    await perform(async (isCurrent) => {
        // 菜单只登记入口，后续名称、排序、目录和角色授权沿用现有视图管理。
        const created = await workshopService.ensurePageMenu({
            name: selected.name,
            path,
            component: 'scada/published/index',
            permission: `scada:page:${selected.code}:view`
        })
        if (!isCurrent()) return
        notice.value = created ? t('scada.pageMenuCreated') : t('scada.pageMenuExists')
    })
}
</script>

<template>
    <ElButton v-if="checkPermi(['scada:engineering:access'])" size="small" :disabled="disabled || !stateRevision"
        @click="open">
        {{ t('scada.pagePublish') }}
    </ElButton>
    <ElDialog v-model="visible" :title="t('scada.pagePublish')" width="560px" :close-on-click-modal="!busy"
        :show-close="!busy" :close-on-press-escape="!busy">
        <ElAlert :title="t('scada.pagePublishHint')" type="info" :closable="false" />
        <ElAlert v-if="error" :title="error" type="error" :closable="false" />
        <ElAlert v-if="notice" :title="notice" type="success" :closable="false" />
        <ElForm label-position="top" :disabled="busy">
            <ElFormItem :label="t('scada.pageCode')">
                <ElInput v-model="code" :aria-label="t('scada.pageCode')" maxlength="64" />
                <ElButton :disabled="!validCode" @click="inspect">{{ t('scada.pageInspect') }}</ElButton>
            </ElFormItem>
            <ElFormItem :label="t('scada.pageName')">
                <ElInput v-model="name" :aria-label="t('scada.pageName')" maxlength="100" />
            </ElFormItem>
            <ElFormItem v-if="current" :label="t('scada.pageRollback')">
                <ElSelect v-model="rollbackRevision" :aria-label="t('scada.pageRollback')">
                    <ElOption v-for="item in history.slice(1)" :key="item.revision"
                        :label="`${item.name} · ${item.revision}`" :value="item.revision" />
                </ElSelect>
                <ElButton :disabled="!rollbackRevision" @click="rollback">{{
                    t('scada.pageRollback')
                }}</ElButton>
            </ElFormItem>
        </ElForm>
        <template #footer>
            <ElButton v-if="cockpit" :disabled="busy || !current" @click="setAsCockpit">{{
                t('scada.pageSetCockpit')
            }}</ElButton>
            <ElButton v-if="canCreateMenu" :disabled="busy || !current" @click="addMenu">{{
                t('scada.pageAddMenu')
            }}</ElButton>
            <ElButton type="primary" :loading="busy"
                :disabled="disabled || !name.trim() || checkedCode !== code || !validCode" @click="publish">
                {{ t('scada.pagePublish') }}
            </ElButton>
        </template>
    </ElDialog>
</template>
