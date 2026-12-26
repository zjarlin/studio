<script setup lang="ts">
import { UiDrawer, UiButton, UiTabs, UiTabPane, UiForm, UiFormItem, UiInput, UiDivider, UiColorPicker, UiSwitch } from '@zjarlin/ui-overlay'
import { appConfig, resetSettings, settings, settingsSaveState } from '@zjarlin/config-center/host'
import { devtoolsVisible } from '@zjarlin/devtools/visibility'
import { useAll } from '@zjarlin/cordis-ext/frontend/vue'
import DevToolsSection from '@zjarlin/devtools/DevToolsSection.vue'
import { t } from '@zjarlin/i18n/messages'
import Tooltip from '@zjarlin/ui-overlay/tooltip'
import { computed, ref, watch } from 'vue'
import { SettingsTabContribution } from '@zjarlin/layout'
import LayoutSettingsFields from './LayoutSettingsFields.vue'
import LogoPicker from './LogoPicker.vue'

const props = withDefaults(
    defineProps<{ initialSection?: string; loginPage?: boolean }>(),
    {
        initialSection: 'appearance',
        loginPage: false
    }
)
const visible = defineModel<boolean>({ default: false })
const section = ref<string>(props.initialSection)
// 设置抽屉也在登录页渲染（那边没有后台壳）。没有贡献时页签为空，不是装配错误 ——
// 「没有壳」现在就是容器里没有绑定，不需要再判一个可选服务。
// `useAll` 已按 `order` 升序，这里只过滤 public / visible。
const extensions = useAll(SettingsTabContribution)
const settingsTabs = computed(() => {
    return extensions.value
        .filter(tab => (!props.loginPage || tab.public === true) && (tab.visible?.() ?? true))
})
const tabLoading = ref(false)
const managesOwnSave = computed(() => settingsTabs.value.find(tab => tab.id === section.value)?.managesOwnSave)
const saveState = computed(() => settingsSaveState.value)
const saveMessageKey = computed(() => {
    if (saveState.value === 'error') return 'settings.saveFailed'
    if (saveState.value === 'saving') return 'settings.saving'
    return 'settings.saved'
})
watch([visible, () => props.initialSection], ([open]) => {
    if (open) section.value = settingsTabs.value.some(tab => tab.id === props.initialSection) ? props.initialSection : 'appearance'
}, { immediate: true })
watch(settingsTabs, tabs => {
    if (section.value !== 'appearance' && !tabs.some(tab => tab.id === section.value)) section.value = 'appearance'
})
const logoLoading = ref(false)
watch(section, () => {
    logoLoading.value = false
    tabLoading.value = false
})
const colors = ['#409eff', '#3b82f6', '#6366f1', '#8b5cf6', '#14b8a6', '#f59e0b']

const updateThemeColor = (color: string | null) => {
    settings.themeColor = color || appConfig.themeColor
}

const layoutLabels = computed(() => ({
    section: t('settings.layout'),
    menuMode: t('settings.menuModeLabel'),
    menuModes: {
        side: t('settings.menuMode.side'),
        columns: t('settings.menuMode.columns'),
        top: t('settings.menuMode.top')
    },
    showLogo: t('settings.showLogo'),
    showBreadcrumb: t('settings.showBreadcrumb'),
    showTagsIcon: t('settings.showTagsIcon'),
    uniqueOpened: t('settings.uniqueOpened'),
    collapsed: t('settings.collapsed'),
    showTagsView: t('settings.tagsView')
}))
</script>

<template>
    <UiDrawer v-model="visible" :title="t('settings.title')" size="440px" class="settings-drawer">
        <UiTabs v-model="section" class="settings-tabs">
            <UiTabPane :label="t('settings.appearance')" name="appearance">
                <template v-if="section === 'appearance'">
                    <UiForm label-position="top" class="settings-form">
                        <h3>{{ t('settings.brand') }}</h3>
                        <UiFormItem :label="t('settings.appTitle')">
                            <UiInput v-model="settings.title" :placeholder="appConfig.title" maxlength="40" />
                        </UiFormItem>
                        <UiFormItem>
                            <template #label>
                                <Tooltip :title="t('settings.logo')" :message="t('settings.logoHint')" />
                            </template>
                            <LogoPicker @loading="logoLoading = $event" />
                        </UiFormItem>
                        <UiDivider />
                        <h3>{{ t('settings.theme') }}</h3>
                        <div class="settings-row">
                            <span>{{ t('settings.themeColor') }}</span>
                            <UiColorPicker :model-value="settings.themeColor" :predefine="colors"
                                :aria-label="t('settings.themeColor')" @update:model-value="updateThemeColor" />
                        </div>
                        <div class="settings-row">
                            <span>{{ t('settings.dark') }}</span>
                            <UiSwitch v-model="settings.dark" :aria-label="t('settings.dark')" />
                        </div>
                        <UiDivider />
                        <LayoutSettingsFields
                            v-model:menu-mode="settings.menuMode"
                            v-model:show-logo="settings.showLogo"
                            v-model:show-breadcrumb="settings.showBreadcrumb"
                            v-model:show-tags-icon="settings.showTagsIcon"
                            v-model:unique-opened="settings.uniqueOpened"
                            v-model:collapsed="settings.collapsed"
                            v-model:show-tags-view="settings.showTagsView"
                            :labels="layoutLabels"
                        >
                            <template #menu-mode-label>
                                <Tooltip :title="t('settings.menuModeLabel')" :message="t('settings.menuModeHint')" />
                            </template>
                        </LayoutSettingsFields>
                        <div class="settings-row">
                            <span>{{ t('settings.footer') }}</span>
                            <UiSwitch v-model="settings.showFooter" :aria-label="t('settings.footer')" />
                        </div>
                        <UiFormItem v-if="settings.showFooter" :label="t('settings.footerText')">
                            <UiInput v-model="settings.footer" maxlength="100" />
                        </UiFormItem>
                        <!-- 线上排查入口：默认只对超级管理员可见，逻辑在 studio/packages/common/infra-ui/devtools。 -->
                        <DevToolsSection v-if="devtoolsVisible()" />
                    </UiForm>
                </template>
            </UiTabPane>
            <UiTabPane v-for="tab in settingsTabs" :key="tab.id" :label="tab.title" :name="tab.id" lazy>
                <component :is="tab.component" v-if="visible && section === tab.id"
                    v-bind="tab.public ? { loginPage } : {}" @loading="tabLoading = $event" />
            </UiTabPane>
        </UiTabs>
        <template #footer>
            <div class="flex flex-wrap items-center justify-end gap-3">
                <p v-if="!managesOwnSave" class="settings-hint" :class="{
                    'settings-error': saveState === 'error',
                    'settings-saving': saveState === 'saving',
                }" role="status" aria-live="polite">
                    {{ t(saveMessageKey) }}
                </p>
                <div class="flex items-center">
                    <UiButton v-if="!managesOwnSave" :disabled="logoLoading || tabLoading" @click="resetSettings">
                        {{ t('settings.reset') }}
                    </UiButton>
                    <UiButton type="primary" @click="visible = false">{{ t('settings.done') }}</UiButton>
                </div>
            </div>
        </template>
    </UiDrawer>
</template>

<style scoped>
.settings-tabs {
    height: 100%;
}

.settings-tabs > :deep(.el-tabs__header),
.settings-tabs > :deep(.bui-tabs__header) {
    flex-shrink: 0;
    margin-bottom: 0;
}

.settings-tabs > :deep(.el-tabs__content),
.settings-tabs > :deep(.bui-tabs__content) {
    min-height: 0;
    overflow-y: auto;
    padding: 16px 2px;
}
</style>
