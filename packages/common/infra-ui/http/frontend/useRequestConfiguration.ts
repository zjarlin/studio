import type { FormInstance, FormRules } from '@zjarlin/ui-overlay'
import { REQUEST_METHODS } from './model.mjs'
import { useMessage, useMessageBox } from '@zjarlin/ui-ports/host/message'
import { computed, reactive, ref, watch } from "vue";
import {
  REQUEST_METHODS,
  RequestConfigError,
  buildRequestOptions,
  createConfigInput,
  createSeedState,
  deleteConfig,
  readState,
  saveConfig,
  writeState,
  type BuiltRequestOptions,
  type RequestConfig,
  type RequestConfigInput,
  type RequestConfigState,
  type RequestResult,
} from "./model.mjs";
import type { RequestConfigurationOptions, StorageLike } from "./ports.ts";
export function errorKey(error: unknown): string {
  return error instanceof RequestConfigError
    ? error.key
    : "axiosConfig.errors.operationFailed";
}
/**
 * 请求配置面板的状态与交互。宿主注入请求客户端、翻译函数与存储键，
 * 组件自身不引用任何应用壳路径，因此可被多个管理端复用。
 */
export function useRequestConfiguration(options: RequestConfigurationOptions) {
  const t = options.t;
  if (!options.storage) {
    throw new TypeError(
      "@zjarlin/axios-configuration requires the host to inject storage",
    );
  }
  const storage: StorageLike = options.storage;
  const state = ref<RequestConfigState>(createSeedState());
  const storageError = ref<string | null>(null);
  try {
    state.value = readState(storage, options.storageKey);
  } catch (error) {
    storageError.value = errorKey(error);
  }
  function commit(next: RequestConfigState) {
    try {
      writeState(storage, options.storageKey, next);
    } catch {
      storageError.value = "axiosConfig.errors.storageWrite";
      throw new RequestConfigError("axiosConfig.errors.storageWrite");
    }
    state.value = next;
    storageError.value = null;
  }
  const formRef = ref<FormInstance>();
  const form = reactive<RequestConfigInput>(createConfigInput());
  const editingId = ref<string | null>(null);
  const saving = ref(false);
  const sending = ref(false);
  const result = reactive<RequestResult>({
    status: "",
    durationMs: null,
    body: "",
    error: "",
  });
  const methods = REQUEST_METHODS;
  const bodyDisabled = computed(() => form.method === "GET");
  const rules: FormRules<RequestConfigInput> = {
    name: [
      {
        required: true,
        whitespace: true,
        message: t("axiosConfig.errors.nameRequired"),
        trigger: "blur",
      },
    ],
    url: [
      {
        required: true,
        message: t("axiosConfig.errors.urlInvalid"),
        trigger: "blur",
      },
    ],
  };
  const senders: Record<
    string,
    (requestOptions: BuiltRequestOptions) => Promise<unknown>
  > = {
    GET: (requestOptions) => options.request.get(requestOptions),
    POST: (requestOptions) => options.request.post(requestOptions),
    PUT: (requestOptions) => options.request.put(requestOptions),
    DELETE: (requestOptions) => options.request.delete(requestOptions),
  };
  watch(
    () => form.method,
    (method) => {
      if (method === "GET") form.bodyText = "";
    },
  );
  function resetResult() {
    Object.assign(result, {
      status: "",
      durationMs: null,
      body: "",
      error: "",
    });
  }
  function resetForm() {
    Object.assign(form, createConfigInput());
    editingId.value = null;
    formRef.value?.clearValidate();
    resetResult();
  }
  /** 用外部文档（图纸）里的配置回填表单；切换图元时由宿主调用或重建组件。 */
  function loadConfig(config: RequestConfigInput | null) {
    const next = config ?? createConfigInput();
    Object.assign(form, {
      name: next.name ?? "",
      method: next.method ?? "GET",
      url: next.url ?? "",
      headers: Array.isArray(next.headers)
        ? next.headers.map((row) => ({ ...row }))
        : [],
      params: Array.isArray(next.params)
        ? next.params.map((row) => ({ ...row }))
        : [],
      bodyText: next.bodyText ?? "",
    });
    editingId.value = null;
    formRef.value?.clearValidate();
    resetResult();
  }
  /** 快照成普通对象：避免把 Vue 响应式代理写进宿主文档。 */
  function snapshot(): RequestConfigInput {
    return {
      name: form.name,
      method: form.method,
      url: form.url,
      headers: form.headers.map((row) => ({ ...row })),
      params: form.params.map((row) => ({ ...row })),
      bodyText: form.bodyText,
    };
  }
  function selectConfig(config: RequestConfig) {
    Object.assign(form, {
      name: config.name,
      method: config.method,
      url: config.url,
      headers: config.headers.map((row) => ({ ...row })),
      params: config.params.map((row) => ({ ...row })),
      bodyText: config.bodyText,
    });
    editingId.value = config.id;
    formRef.value?.clearValidate();
    resetResult();
  }
  async function save() {
    const valid = await formRef.value?.validate().catch(() => false);
    if (!valid || saving.value) return;
    saving.value = true;
    try {
      const current = snapshot();
      const next = saveConfig(state.value, current, editingId.value);
      commit(next.state);
      editingId.value = next.id;
      options.onConfigSave?.(current);
      useMessage().success(t("axiosConfig.feedback.saved"));
    } catch (error) {
      useMessage().error(t(errorKey(error)));
    } finally {
      saving.value = false;
    }
  }
  async function send() {
    const valid = await formRef.value?.validate().catch(() => false);
    if (!valid || sending.value) return;
    sending.value = true;
    resetResult();
    const started = performance.now();
    try {
      const requestOptions = buildRequestOptions(snapshot());
      const data = await senders[form.method](requestOptions);
      Object.assign(result, {
        status: t("axiosConfig.result.success"),
        durationMs: Math.round(performance.now() - started),
        body: JSON.stringify(data ?? null, null, 2),
      });
      // 原始响应交给宿主做数据绑定求值；面板自身只负责展示文本。
      options.onResult?.(data);
    } catch (error) {
      const failure = error as {
        status?: number;
        code?: number | string;
        message?: string;
      };
      const message =
        error instanceof RequestConfigError
          ? t(error.key)
          : failure.message ?? String(error);
      Object.assign(result, {
        status: failure.status
          ? `HTTP ${failure.status}`
          : failure.code
            ? `${t("axiosConfig.result.businessCode")} ${failure.code}`
            : t("axiosConfig.result.failed"),
        durationMs: Math.round(performance.now() - started),
        error: message,
      });
      if (error instanceof RequestConfigError) useMessage().error(message);
    } finally {
      sending.value = false;
    }
  }
  async function removeConfig(config: RequestConfig) {
    try {
      await useMessageBox().confirm(
        t("axiosConfig.confirm.message"),
        t("axiosConfig.confirm.title"),
        {
          confirmButtonText: t("axiosConfig.confirm.confirm"),
          cancelButtonText: t("axiosConfig.confirm.cancel"),
          type: "warning",
        },
      );
    } catch {
      return;
    }
    try {
      commit(deleteConfig(state.value, config.id));
      if (editingId.value === config.id) resetForm();
      useMessage().success(t("axiosConfig.feedback.deleted"));
    } catch (error) {
      useMessage().error(t(errorKey(error)));
    }
  }
  if (options.initialConfig) loadConfig(options.initialConfig);
  return {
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
    loadConfig,
    selectConfig,
    save,
    send,
    removeConfig,
  };
}
