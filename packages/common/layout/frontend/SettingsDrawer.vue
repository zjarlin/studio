<script setup lang="ts">
import { computed, inject, onUnmounted, ref, shallowRef, watch } from 'vue'
import { appConfig, resetSettings, settings, settingsSaveState } from '@ui-kit/host/config'
import { t } from '@ui-kit/locales/index.ts'
import LogoPicker from './LogoPicker.vue'
import DevToolsSection from '@zjarlin/devtools/DevToolsSection.vue'
import { hostComponent } from '@ui-kit/host/components'
import { devtoolsVisible } from '@ui-kit/utils/devtools'
import {
    LAYOUT_REGISTRY_KEY,
    LAYOUT_SETTINGS_SLOT,
    type SettingsTabContribution,
} from './extensions.ts'

// 登录页的设置面板与预览弹窗属于功能包 `@zjarlin/login-ui`，宿主在
// `installHostPorts` 时注册成这两个组件端口。这里只用端口取用、不 import 功能包：
// 反过来会让 ui-kit 依赖功能包（ui-kit ← login-ui 成环）。
const LoginSettings = hostComponent('LoginSettings')
const LoginPreview = hostComponent('LoginPreview')

const props = withDefaults(
    defineProps<{ initialSection?: string; loginPage?: boolean }>(),
    {
        initialSection: 'appearance',
        loginPage: false
    }
)
const visible = defineModel<boolean>({ default: false })
const section = ref<string>(props.initialSection)
const layoutRegistry = inject(LAYOUT_REGISTRY_KEY)
const layoutRevision = shallowRef(0)
const stopLayoutWatch = layoutRegistry?.subscribe(LAYOUT_SETTINGS_SLOT, () => {
    layoutRevision.value += 1
})
onUnmounted(() => stopLayoutWatch?.())
const settingsTabs = computed<SettingsTabContribution[]>(() => {
    // 注册表不是 Vue 响应式对象；subscribe 递增版本号驱动这里重新取快照。
    void layoutRevision.value
    if (!layoutRegistry || props.loginPage) return []
    return [...layoutRegistry.getAll<SettingsTabContribution>(LAYOUT_SETTINGS_SLOT)].sort(
        (left, right) => (left.order ?? 0) - (right.order ?? 0),
    )
})
const previewVisible = ref(false)
const loginImageLoading = ref(false)
const saveMessageKey = computed(() => {
    if (settingsSaveState.value === 'error') return 'settings.saveFailed'
    if (settingsSaveState.value === 'saving') return 'settings.saving'
    return 'settings.saved'
})
watch(visible, (open) => {
    if (open) section.value = props.initialSection
})
const logoLoading = ref(false)
watch(section, () => {
    logoLoading.value = false
    loginImageLoading.value = false
})
const colors = ['#409eff', '#3b82f6', '#6366f1', '#8b5cf6', '#14b8a6', '#f59e0b']

const updateThemeColor = (color: string | null) => {
    settings.themeColor = color || appConfig.themeColor
}
</script>

<template>
    <ElDrawer v-model="visible" :title="t('settings.title')" size="440px" class="settings-drawer">
        <ElTabs v-model="section" class="settings-tabs">
            <ElTabPane :label="t('settings.appearance')" name="appearance">
                <template v-if="section === 'appearance'">
                    <p class="settings-description">{{ t('settings.description') }}</p>
                    <ElForm label-position="top" class="settings-form">
                        <h3>{{ t('settings.brand') }}</h3>
                        <ElFormItem :label="t('settings.appTitle')">
                            <ElInput v-model="settings.title" :placeholder="appConfig.title" maxlength="40" />
                        </ElFormItem>
                        <ElFormItem :label="t('settings.logo')">
                            <LogoPicker @loading="logoLoading = $event" />
                        </ElFormItem>
                        <ElDivider />
                        <h3>{{ t('settings.appearance') }}</h3>
                        <div class="settings-row">
                            <span>{{ t('settings.themeColor') }}</span>
                            <ElColorPicker :model-value="settings.themeColor" :predefine="colors"
                                :aria-label="t('settings.themeColor')" @update:model-value="updateThemeColor" />
                        </div>
                        <div class="settings-row">
                            <span>{{ t('settings.dark') }}</span>
                            <ElSwitch v-model="settings.dark" :aria-label="t('settings.dark')" />
                        </div>
                        <ElDivider />
                        <h3>{{ t('settings.layout') }}</h3>
                        <div v-for="entry in [
                            'showLogo',
                            'showBreadcrumb',
                            'showTagsIcon',
                            'uniqueOpened'
                        ] as const" :key="entry" class="settings-row">
                            <span>{{ t(`settings.${entry}`) }}</span>
                            <ElSwitch v-model="settings[entry]" :aria-label="t(`settings.${entry}`)" />
                        </div>
                        <div class="settings-row">
                            <span>{{ t('settings.collapsed') }}</span>
                            <ElSwitch v-model="settings.collapsed" :aria-label="t('settings.collapsed')" />
                        </div>
                        <div class="settings-row">
                            <span>{{ t('settings.tagsView') }}</span>
                            <ElSwitch v-model="settings.showTagsView" :aria-label="t('settings.tagsView')" />
                        </div>
                        <div class="settings-row">
                            <span>{{ t('settings.footer') }}</span>
                            <ElSwitch v-model="settings.showFooter" :aria-label="t('settings.footer')" />
                        </div>
                        <ElFormItem v-if="settings.showFooter" :label="t('settings.footerText')">
                            <ElInput v-model="settings.footer" maxlength="100" />
                        </ElFormItem>
                        <!-- 线上排查入口：默认只对超级管理员可见，逻辑在 studio/packages/common/devtools。 -->
                        <DevToolsSection v-if="devtoolsVisible()" />
                    </ElForm>
                </template>
            </ElTabPane>
            <ElTabPane :label="t('login.tab')" name="login" lazy>
                <component :is="LoginSettings" v-if="section === 'login'" :preview-available="!loginPage"
                    @preview="previewVisible = true" @loading="loginImageLoading = $event" />
            </ElTabPane>
            <ElTabPane v-for="tab in settingsTabs" :key="tab.id" :label="tab.title"
                :name="tab.id" lazy>
                <component :is="tab.component" v-if="section === tab.id" />
            </ElTabPane>
        </ElTabs>
        <p class="settings-hint" :class="{
            'settings-error': settingsSaveState.value === 'error',
            'settings-saving': settingsSaveState.value === 'saving',
        }" role="status"
            aria-live="polite">
            {{ t(saveMessageKey) }}
        </p>
        <template #footer>
            <ElButton :disabled="logoLoading || loginImageLoading" @click="resetSettings">{{
                t('settings.reset')
                }}</ElButton>
            <ElButton type="primary" @click="visible = false">{{ t('settings.done') }}</ElButton>
        </template>
    </ElDrawer>
    <component :is="LoginPreview" v-model="previewVisible" />
</template>

<style scoped>
.settings-tabs :deep(.el-tabs__header) {
    margin-bottom: 24px;
}
</style>
