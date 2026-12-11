/**
 * 配置中心管理页的 HTTP 默认实现。
 *
 * 写入继续复用 system-foundation 的 `/infra/config` CRUD —— 配置中心包不复制
 * 第二条写协议，也不新建配置表。传输层从容器取（`HOST_REQUEST_CLIENT`）：
 * 应用壳与独立预览各自绑一份请求客户端，页面只认 `ConfigCenterManagementService`。
 *
 * 注意本文件**不**被 `shared/index.ts` re-export：`api.ts` 里 `class … extends
 * ConfigCenterManagementService` 依赖 `index.ts` 声明的抽象类，index 再转发 api
 * 就成环，ESM 的 TDZ 会让容器装载阶段抛 `Cannot access … before initialization`。
 * 唯一入口是 `exports['./di']`。
 */
import { inject, Single } from "@zjarlin/cordis-ext/backend";
import {
  HOST_REQUEST_CLIENT,
  type RequestClient,
} from "@zjarlin/http/contract";
import {
  CONFIG_CENTER_ENV_CATEGORY,
  ConfigCenterManagementService,
  type ConfigCenterEntry,
  type ConfigCenterEntryInput,
} from "./index.ts";

/** 管理页的 HTTP 实现：读 `/infra/config/page`，写 create / update / delete。 */
@Single(ConfigCenterManagementService)
export class HttpConfigCenterManagementServiceImpl extends ConfigCenterManagementService {
  constructor(
    @inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient,
  ) {
    super();
  }

  async list(signal?: AbortSignal): Promise<readonly ConfigCenterEntry[]> {
    const page = await this.request.get<{
      list?: readonly Record<string, unknown>[];
    }>({
      url: "/infra/config/page",
      mode: "api",
      ...(signal === undefined ? {} : { signal }),
      params: { pageNo: 1, pageSize: -1, category: CONFIG_CENTER_ENV_CATEGORY },
    });
    return (page.list ?? []).map(configEntryOf);
  }

  async save(
    input: ConfigCenterEntryInput,
    signal?: AbortSignal,
  ): Promise<ConfigCenterEntry> {
    const body = {
      ...(input.id === undefined ? {} : { id: input.id }),
      category: CONFIG_CENTER_ENV_CATEGORY,
      key: input.key,
      name: input.key,
      remark: input.description,
      type: 2,
      visible: true,
      value: input.value,
      deletable: input.deletable ?? true,
    };
    const result =
      input.id === undefined
        ? await this.request.post<Record<string, unknown>>({
            url: "/infra/config/create",
            mode: "api",
            ...(signal === undefined ? {} : { signal }),
            data: body,
          })
        : await this.request.put<Record<string, unknown>>({
            url: "/infra/config/update",
            mode: "api",
            ...(signal === undefined ? {} : { signal }),
            data: body,
          });
    return configEntryOf(result);
  }

  async remove(id: string, signal?: AbortSignal): Promise<void> {
    await this.request.delete({
      url: "/infra/config/delete",
      mode: "api",
      ...(signal === undefined ? {} : { signal }),
      params: { id },
    });
  }
}

/** 旧协议的列名 → 页面模型：`remark` 是描述，`deletable` 有两种布尔形状。 */
function configEntryOf(row: Record<string, unknown>): ConfigCenterEntry {
  return {
    ...(row.id === undefined ? {} : { id: String(row.id) }),
    key: String(row.key ?? ""),
    value: String(row.value ?? ""),
    description: String(row.remark ?? ""),
    deletable:
      row.deletable === true || row.deletable === 1 || row.deletable === "1",
    category: String(row.category ?? CONFIG_CENTER_ENV_CATEGORY),
  };
}
