<script setup lang="ts">
import { useI18n } from '@scada-host/host/i18n.ts'
import { canvasIdentityRevision } from '@scada-host/host/identity.ts'
import { pageViewState, ScadaPublishedPageService, type PageRelease } from '@scada-host/published-pages/api.ts'
import { dispatchFormSubmit, formSubmitPayload } from '@scada-host/workspace/form-submit.ts'
import { SCADA_SYMBOL_PLUGINS } from '@scada-widgets/workspace/symbol-plugins.ts'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { OPEN_SETTINGS } from '@zjarlin/layout/shared'
import { ElAlert, ElButton, ElEmpty, ElMessage } from 'element-plus'
import {
    computed,
    onActivated,
    onBeforeUnmount,
    onDeactivated,
    ref,
    shallowRef,
    watch
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ProjectDrawing from '../project-assets/ProjectDrawing.vue'
import { homeOpenTarget } from './component-events.mjs'

const props = defineProps<{ code?: string; screen?: string; embedded?: boolean }>()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
// 是否处在「独立运行态」：`mode=run` 是它与工作台共同的 URL 契约（见 scada-ui 的
// `runtime-presentation.mjs`）。这里只读一个参数名，不 import 业务包 ——
// 运行器与装配壳是两半边，反过来引用会成环。
const runPresentation = computed(() => route.query.mode === 'run')
const openSettings = useService(OPEN_SETTINGS, { optional: true })
const pages = useService(ScadaPublishedPageService)
const release = shallowRef<PageRelease>()
const state = computed(() => (release.value ? pageViewState(release.value) : undefined))
const error = ref('')
const navigationNotice = ref('')
const loading = ref(false)
const active = ref(true)
let sequence = 0
let navigationSequence = 0

async function load() {
    const current = ++sequence
    navigationSequence++
    navigationNotice.value = ''
    release.value = undefined
    error.value = ''
    loading.value = false
    if (!active.value) return
    if (!props.screen && !/^[a-z][a-z0-9_-]{0,63}$/.test(props.code ?? '')) {
        error.value = t('scada.pageChoose')
        return
    }
    loading.value = true
    try {
        let code = props.code
        if (props.screen) {
            const resolution = await pages.resolvePage(props.screen)
            if (sequence !== current) return
            if (resolution.status !== 'RESOLVED' || !resolution.target) throw new Error(t(
                resolution.status === 'AMBIGUOUS' ? 'scada.pageTargetAmbiguous' : 'scada.pageTargetUnavailable'))
            code = resolution.target.code
        }
        if (!code) throw new Error(t('scada.pageChoose'))
        const result = await pages.readPage(code)
        pageViewState(result)
        if (current === sequence) release.value = result
    } catch (cause) {
        if (current === sequence) error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        if (current === sequence) loading.value = false
    }
}

/**
 * 跨图纸跳转只认宿主实际注册的菜单路由：同一发布页组件、路径末段等于目标页面标识。
 * 目标页面的整套菜单前缀可能被管理员移动过，不能按 `/scada/published/<code>` 拼接。
 */
function targetRoutes(code: string) {
    const component = route.meta.pageComponent
    if (!component) return []
    return router.getRoutes().filter((record) => {
        if (record.meta.pageComponent !== component) return false
        return record.path.split('/').filter(Boolean).at(-1) === code
    })
}

/** 解析和跳转都不写主错误态：失败时当前运行中的图纸必须保持可交互。 */
async function openScreen(screen: string) {
    const current = ++navigationSequence
    navigationNotice.value = ''
    const source = release.value?.code
    if (!source) return
    try {
        const resolution = await pages.resolvePage(screen)
        if (current !== navigationSequence || !active.value || release.value?.code !== source) return
        if (resolution.status !== 'RESOLVED' || !resolution.target) {
            const message =
                resolution.status === 'AMBIGUOUS'
                    ? t('scada.pageTargetAmbiguous')
                    : t('scada.pageTargetUnavailable')
            navigationNotice.value = message
            ElMessage.warning(message)
            return
        }
        if (resolution.target.code === source) return
        const routes = targetRoutes(resolution.target.code)
        if (routes.length !== 1) {
            const message = routes.length
                ? t('scada.pageTargetAmbiguous')
                : t('scada.pageTargetRouteMissing')
            navigationNotice.value = message
            ElMessage.warning(message)
            return
        }
        await router.push(routes[0].path)
    } catch {
        if (current !== navigationSequence || !active.value || release.value?.code !== source) return
        // 请求层已经提示具体原因，这里只保留页内非致命提示，不卸载运行器。
        navigationNotice.value = t('scada.pageTargetFailed')
    }
}

/**
 * 发布页面的表单提交：表单值不进发布快照，只能由宿主注入的 `formSubmit` 落到业务接口。
 * 没注入时提示一次并保留用户已填的内容，不假装提交成功。
 */
async function handleRequest(payload: unknown) {
    const releaseValue = release.value
    if (!releaseValue) return
    const form = formSubmitPayload(payload, releaseValue.screenCode)
    if (!form) return
    try {
        if (!(await dispatchFormSubmit(form))) ElMessage.warning(t('scada.formSubmitUnavailable'))
    } catch (cause) {
        ElMessage.error(cause instanceof Error ? cause.message : String(cause))
    }
}

/** 首页图元只可打开宿主的受控入口；事件内容不能直接成为导航目标。 */
function handleComponentEvent(payload: unknown) {
    if (release.value?.code !== 'home_overview') return
    const target = homeOpenTarget(payload)
    if (!target) return
    if (target === 'settings') {
        if (openSettings) openSettings()
        else ElMessage.warning(t('scada.pageNavigationUnavailable'))
        return
    }
    void router.push(target)
}

watch([() => props.code, () => props.screen, canvasIdentityRevision()], () => void load(), {
    immediate: true
})
// 即便菜单误开了 KeepAlive，隐藏页面也卸载运行器，停止轮询、动画和订阅。
onDeactivated(() => {
    active.value = false
    sequence++
    navigationSequence++
    navigationNotice.value = ''
    release.value = undefined
})
onActivated(() => {
    if (!active.value) {
        active.value = true
        void load()
    }
})
onBeforeUnmount(() => {
    sequence++
    navigationSequence++
})
</script>

<template>
    <section class="published-page" :class="{ 'is-runtime': runPresentation, 'is-embedded': embedded }" :aria-busy="loading">
        <p v-if="navigationNotice" class="published-page-notice" role="status" aria-live="polite">
            {{ navigationNotice }}
        </p>
        <ElAlert v-if="error" :title="error" type="error" :closable="false">
            <ElButton @click="load">{{ t('scada.reload') }}</ElButton>
        </ElAlert>
        <ProjectDrawing v-else-if="active && release && state" :key="`${release.code}:${release.revision}`"
            :view-id="release.screenCode" :published-state="state" :plugins="SCADA_SYMBOL_PLUGINS" mode="run"
            @component-event="handleComponentEvent" @request="handleRequest" @screen="openScreen" />
        <div v-else-if="loading" role="status" aria-live="polite">
            <ElEmpty :description="t('scada.loading')" />
        </div>
    </section>
</template>

<style scoped>
/* 两种落点，两套高度：
   - 后台内容区：扣掉顶栏 / 页签 / 内边距，这是历史值，改动会让既有页面上下跳；
   - 独立运行态（`mode=run`，这是「把画面放上大屏」的那一种）：整页吃满视口 ——
     外壳已经由 `useAppShell` 摘掉了，再扣 160px 会让大屏底部留一条空白，而作者在
     1440×900 / 1920×1080 画布上排好的底部状态条正好落在那一块外面。 */
.published-page {
    height: calc(100vh - 160px);
    min-height: 400px;
    display: flex;
    flex-direction: column;
}

.published-page.is-runtime {
    height: 100dvh;
    min-height: 0;
}

.published-page.is-embedded { height: 100%; min-height: 0; overflow: auto; }

.published-page :deep(.project-drawing) {
    flex: 1;
    min-height: 0;
}

.published-page-notice {
    margin: 0 0 8px;
    padding: 6px 12px;
    border-radius: 6px;
    background: var(--el-color-warning-light-9);
    color: var(--el-color-warning-dark-2);
    font-size: 13px;
}
</style>
