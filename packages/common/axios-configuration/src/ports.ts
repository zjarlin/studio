import type { BuiltRequestOptions, RequestConfigInput } from "./model.mjs";

/** 宿主注入的请求客户端；只需四个方法，不绑定具体 axios 实例或 API 前缀。 */
export interface RequestSender {
  get(options: BuiltRequestOptions): Promise<unknown>;
  post(options: BuiltRequestOptions): Promise<unknown>;
  put(options: BuiltRequestOptions): Promise<unknown>;
  delete(options: BuiltRequestOptions): Promise<unknown>;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface RequestConfigurationOptions {
  request: RequestSender;
  t: (key: string) => string;
  storageKey: string;
  /** 宿主提供的持久化端口；图元不得回退到 window/localStorage。 */
  storage: StorageLike;
  /** 外部文档已保存的配置，用于初始化表单（例如图纸节点上的 config.request）。 */
  initialConfig?: RequestConfigInput | null;
  /** 「保存配置」成功后把当前配置交给宿主写回文档。 */
  onConfigSave?: (config: RequestConfigInput) => void;
  /** 「发送请求」成功后把响应交给宿主做数据绑定预览。 */
  onResult?: (data: unknown) => void;
}
