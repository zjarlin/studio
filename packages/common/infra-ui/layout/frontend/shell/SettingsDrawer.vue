<script setup lang="ts">
import { appConfig, resetSettings, settings, settingsSaveState } from '@zjarlin/config-center/host'
import { devtoolsVisible } from '@zjarlin/devtools/visibility'
import { useAll } from '@zjarlin/cordis-ext/frontend/vue'
import DevToolsSection from '@zjarlin/devtools/DevToolsSection.vue'
import { t } from '@zjarlin/i18n/messages'
import Tooltip from '@zjarlin/ui-overlay/tooltip'
import { computed, ref, watch } from 'vue'
import { SettingsTabContribution } from './extensions.ts'
import LogoPicker from './LogoPicker.vue'
import { MENU_MODES } from './menuMode.ts'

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
</script>

<template>
    <ElDrawer v-model="visible" :title="t('settings.title')" size="440px" class="settings-drawer">
        <ElTabs v-model="section" class="settings-tabs">
            <ElTabPane :label="t('settings.appearance')" name="appearance">
                <template v-if="section === 'appearance'">
                    <ElForm label-position="top" class="settings-form">
                        <h3>{{ t('settings.brand') }}</h3>
                        <ElFormItem :label="t('settings.appTitle')">
                            <ElInput v-model="settings.title" :placeholder="appConfig.title" maxlength="40" />
                        </ElFormItem>
                        <ElFormItem>
                            <template #label>
                                <Tooltip :title="t('settings.logo')" :message="t('settings.logoHint')" />
                            </template>
                            <LogoPicker @loading="logoLoading = $event" />
                        </ElFormItem>
                        <ElDivider />
                        <h3>{{ t('settings.theme') }}</h3>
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
                        <ElFormItem>
                            <template #label>
                                <Tooltip :title="t('settings.menuModeLabel')" :message="t('settings.menuModeHint')" />
                            </template>
                            <ElRadioGroup v-model="settings.menuMode" class="settings-menu-mode"
                                :aria-label="t('settings.menuModeLabel')">
                                <ElRadioButton v-for="mode in MENU_MODES" :key="mode" :value="mode">
                                    {{ t(`settings.menuMode.${mode}`) }}
                                </ElRadioButton>
                            </ElRadioGroup>
                        </ElFormItem>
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
                        <!-- 线上排查入口：默认只对超级管理员可见，逻辑在 studio/packages/common/infra-ui/devtools。 -->
                        <DevToolsSection v-if="devtoolsVisible()" />
                    </ElForm>
                </template>
            </ElTabPane>
            <ElTabPane v-for="tab in settingsTabs" :key="tab.id" :label="tab.title" :name="tab.id" lazy>
                <component :is="tab.component" v-if="visible && section === tab.id"
                    v-bind="tab.public ? { loginPage } : {}" @loading="tabLoading = $event" />
            </ElTabPane>
        </ElTabs>
        <template #footer>
            <div class="flex flex-wrap items-center justify-end gap-3">
                <p v-if="!managesOwnSave" class="settings-hint" :class="{
                    'settings-error': saveState === 'error',
                    'settings-saving': saveState === 'saving',
                }" role="status" aria-live="polite">
                    {{ t(saveMessageKey) }}
                </p>
                <div class="flex items-center">
                    <ElButton v-if="!managesOwnSave" :disabled="logoLoading || tabLoading" @click="resetSettings">
                        {{ t('settings.reset') }}
                    </ElButton>
                    <ElButton type="primary" @click="visible = false">{{ t('settings.done') }}</ElButton>
                </div>
            </div>
        </template>
    </ElDrawer>
</template>

<style scoped>
.settings-tabs {
    height: 100%;
}

.settings-tabs > :deep(.el-tabs__header) {
    flex-shrink: 0;
    margin-bottom: 0;
}

.settings-tabs > :deep(.el-tabs__content) {
    min-height: 0;
    overflow-y: auto;
    padding: 16px 2px;
}
</style>
