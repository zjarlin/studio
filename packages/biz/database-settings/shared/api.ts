/**
 * 数据库连接设置的 HTTP 默认实现。
 *
 * 传输层从容器取（`HOST_REQUEST_CLIENT`），不 import `@zjarlin/http` 单例：
 * 应用壳与独立预览是两个宿主，各自绑一份请求客户端；页面因此完全不用知道
 * 请求是 axios、fetch 还是内存桩。
 */
import { inject, Single } from "@zjarlin/cordis-ext/backend";
import {
  HOST_REQUEST_CLIENT,
  type RequestClient,
} from "@zjarlin/http/contract";
import {
  CONFIG_CENTER_ENV_CATEGORY,
  type ConfigCenterEntry,
  type ConfigCenterEntryInput,
} from "@zjarlin/config-center/shared";
import { ConfigCenterManagementService as ConfigCenterManagementPort } from "./index.ts";
import {
  DATABASE_SETTINGS_PATH,
  DatabaseSettingsService,
  type ConnectionInput,
  type ConnectionSettings,
} from "./index.ts";

@Single(DatabaseSettingsService)
export class HttpDatabaseSettingsServiceImpl extends DatabaseSettingsService {
  constructor(
    @inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient,
  ) {
    super();
  }

  load(signal?: AbortSignal) {
    return this.request.get<ConnectionSettings>({
      url: DATABASE_SETTINGS_PATH,
      mode: "api",
      signal,
    });
  }

  save(input: ConnectionInput, signal?: AbortSignal) {
    return this.request.put<ConnectionSettings>({
      url: DATABASE_SETTINGS_PATH,
      mode: "api",
      signal,
      data: input,
    });
  }

  reset(signal?: AbortSignal) {
    return this.request.delete<ConnectionSettings>({
      url: DATABASE_SETTINGS_PATH,
      mode: "api",
      signal,
    });
  }
}

/** 配置中心管理页的 HTTP 默认实现，复用 system-foundation 的 `/infra/config` CRUD。 */
@Single(ConfigCenterManagementPort)
export class HttpConfigCenterManagementServiceImpl extends ConfigCenterManagementPort {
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
      signal,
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
            signal,
            data: body,
          })
        : await this.request.put<Record<string, unknown>>({
            url: "/infra/config/update",
            mode: "api",
            signal,
            data: body,
          });
    return configEntryOf(result);
  }

  async remove(id: string, signal?: AbortSignal): Promise<void> {
    await this.request.delete({
      url: "/infra/config/delete",
      mode: "api",
      signal,
      params: { id },
    });
  }
}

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
