<script setup lang="ts">
import { UiAlert, UiButton, UiForm, UiFormItem, UiInput, UiSelect, UiOption } from '@zjarlin/ui-overlay'
import KeyValueEditor from "./KeyValueEditor.vue";
import ResponsePanel from "./ResponsePanel.vue";
import type { RequestConfigInput } from "./model.mjs";
import type { RequestSender, StorageLike } from "./ports.ts";
import { useRequestConfiguration } from "./useRequestConfiguration.ts";

const props = defineProps<{
  t: (key: string) => string;
  request: RequestSender;
  storageKey: string;
  storage: StorageLike;
  /** 宿主文档里已保存的配置：初始化表单，切换图元时可用 :key 重建组件。 */
  config?: RequestConfigInput | null;
  /** 侧栏等窄容器里改成单栏布局。 */
  compact?: boolean;
}>();

const emit = defineEmits<{
  configSave: [config: RequestConfigInput];
  /** 「发送请求」成功后的原始响应，供宿主做数据绑定预览。 */
  result: [data: unknown];
}>();

const {
  state,
  storageError,
  formRef,
  form,
  editingId,
  saving,
  sending,
  result,
  methods,
  bodyDisabled,
  rules,
  resetForm,
  selectConfig,
  save,
  send,
  removeConfig,
} = useRequestConfiguration({
  t: props.t,
  request: props.request,
  storageKey: props.storageKey,
  storage: props.storage,
  initialConfig: props.config ?? null,
  onConfigSave: (config) => emit("configSave", config),
  onResult: (data) => emit("result", data),
});
</script>

<template>
  <div class="axios-config-panel" :class="{ 'is-compact': compact }">
    <div class="config-notices">
      <UiAlert
        :title="t('axiosConfig.notice')"
        type="info"
        show-icon
        :closable="false"
      />
      <UiAlert
        v-if="storageError"
        :title="t(storageError)"
        type="error"
        show-icon
        :closable="false"
        role="alert"
      />
    </div>

    <div class="config-layout">
      <aside class="page-card config-list">
        <h2>{{ t("axiosConfig.list.title") }}</h2>
        <p v-if="!state.configs.length" class="config-list__empty">
          {{ t("axiosConfig.list.empty") }}
        </p>
        <ul v-else class="config-list__items">
          <li
            v-for="config in state.configs"
            :key="config.id"
            :class="{ 'is-active': editingId === config.id }"
          >
            <button
              type="button"
              class="config-list__select"
              @click="selectConfig(config)"
            >
              <span class="config-list__name">{{ config.name }}</span>
              <span class="config-list__meta"
                >{{ config.method }} {{ config.url }}</span
              >
            </button>
            <UiButton
              link
              type="danger"
              size="small"
              @click="removeConfig(config)"
            >
              {{ t("axiosConfig.list.delete") }}
            </UiButton>
          </li>
        </ul>
      </aside>

      <div>
        <section class="page-card config-form">
          <h2>{{ t("axiosConfig.form.title") }}</h2>
          <UiForm
            ref="formRef"
            :model="form"
            :rules="rules"
            label-position="top"
          >
            <UiFormItem :label="t('axiosConfig.form.name')" prop="name">
              <UiInput
                v-model="form.name"
                :placeholder="t('axiosConfig.form.namePlaceholder')"
                maxlength="60"
                clearable
              />
            </UiFormItem>
            <div class="config-form__row">
              <UiFormItem :label="t('axiosConfig.form.method')" prop="method">
                <UiSelect v-model="form.method">
                  <UiOption
                    v-for="method in methods"
                    :key="method"
                    :label="method"
                    :value="method"
                  />
                </UiSelect>
              </UiFormItem>
              <UiFormItem :label="t('axiosConfig.form.url')" prop="url">
                <UiInput
                  v-model="form.url"
                  :placeholder="t('axiosConfig.form.urlPlaceholder')"
                  clearable
                />
              </UiFormItem>
            </div>
            <KeyValueEditor
              v-model="form.headers"
              :t="t"
              :title="t('axiosConfig.form.headers')"
              :add-text="t('axiosConfig.form.add')"
              :empty-text="t('axiosConfig.form.noHeaders')"
              :key-placeholder="t('axiosConfig.form.keyPlaceholder')"
              :value-placeholder="t('axiosConfig.form.valuePlaceholder')"
              :disabled="saving || sending"
            />
            <KeyValueEditor
              v-model="form.params"
              :t="t"
              :title="t('axiosConfig.form.params')"
              :add-text="t('axiosConfig.form.add')"
              :empty-text="t('axiosConfig.form.noParams')"
              :key-placeholder="t('axiosConfig.form.keyPlaceholder')"
              :value-placeholder="t('axiosConfig.form.valuePlaceholder')"
              :disabled="saving || sending"
            />
            <UiFormItem :label="t('axiosConfig.form.body')" prop="bodyText">
              <UiInput
                v-model="form.bodyText"
                type="textarea"
                :rows="5"
                :disabled="bodyDisabled"
                :placeholder="t('axiosConfig.form.bodyPlaceholder')"
              />
            </UiFormItem>
            <p class="config-form__hint">{{ t("axiosConfig.form.hint") }}</p>
          </UiForm>
          <div class="config-form__actions">
            <UiButton @click="resetForm">{{
              t("axiosConfig.action.new")
            }}</UiButton>
            <UiButton
              type="primary"
              :loading="saving"
              :disabled="sending"
              @click="save"
            >
              {{ t("axiosConfig.action.save") }}
            </UiButton>
            <UiButton
              type="success"
              :loading="sending"
              :disabled="saving"
              @click="send"
            >
              {{ t("axiosConfig.action.send") }}
            </UiButton>
          </div>
        </section>
        <ResponsePanel :result="result" :t="t" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.config-notices {
  display: grid;
  gap: 10px;
  margin-bottom: 16px;
}

.config-layout {
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

.config-list h2,
.config-form h2 {
  margin-bottom: 14px;
  font-size: 15px;
  font-weight: 600;
}

.config-list__items {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.config-list__items li {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}

.config-list__items li.is-active {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.config-list__select {
  display: grid;
  flex: 1;
  gap: 4px;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.config-list__name {
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.config-list__meta {
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.config-list__empty,
.config-form__hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}

.config-form__row {
  display: grid;
  grid-template-columns: 160px minmax(0, 1fr);
  gap: 12px;
}

.config-form__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 18px;
}

@media (max-width: 900px) {
  .config-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .config-form__row {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* 属性侧栏只有 172~320px：整块单列、收掉卡片内边距，避免横向溢出。 */
.axios-config-panel {
  min-width: 0;
  max-width: 100%;
}

.is-compact .config-layout {
  grid-template-columns: minmax(0, 1fr);
}

.is-compact .config-layout > * {
  min-width: 0;
}

.is-compact .config-list,
.is-compact .config-form,
.is-compact .config-notices {
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
}

.is-compact :deep(.page-card) {
  max-width: 100%;
  padding: 10px;
  box-sizing: border-box;
}

.is-compact .config-form__row {
  grid-template-columns: minmax(0, 1fr);
}

.is-compact .config-form__actions {
  gap: 6px;
}

.is-compact .config-form__actions :deep(.el-button) {
  margin-left: 0;
}

.is-compact :deep(.key-value-editor),
.is-compact :deep(.response-panel) {
  min-width: 0;
  max-width: 100%;
}

/* 键名 / 值 / 移除按钮各占一行，窄栏里不再互相挤压。 */
.is-compact :deep(.key-value-editor__head) {
  flex-wrap: wrap;
  gap: 6px;
}

.is-compact :deep(.key-value-editor__row) {
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
}

.is-compact :deep(.key-value-editor__row > .el-button) {
  justify-self: end;
}

.is-compact .config-list__items li {
  flex-wrap: wrap;
}

.is-compact :deep(.response-panel__head) {
  flex-wrap: wrap;
  gap: 6px;
}

.is-compact :deep(.response-panel__body) {
  max-height: 220px;
}
</style>
