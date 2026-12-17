import type { Context } from "@deepseek-ai/cordis";
import type { Token } from "@zjarlin/cordis-ext/resolver";
import type { BuildConfiguration } from "../frontend/app-config/env.ts";
import type { ShellPlatform, ShellSettingsPort } from "./settings.ts";

export {
  applyConfigCenterOverrides,
  configBoolean,
  envFlag,
  envPositiveInteger,
  envValue,
  type ApplyConfigCenterOverridesOptions,
  type ConfigCenterEnvReader,
  type OpenRecord,
  type Scalar as ConfigScalar,
  type Value as ConfigValue,
} from "./environment/runtime-config.ts";
export { SettingsPersistencePort } from "./settings.ts";
export type {
  AppConfigLike,
  AppSettings,
  ShellMenuMode,
  ShellSettingsPort,
  ShellPlatform,
} from "./settings.ts";

/** 业务插件贡献给配置中心的命名配置。 */
export interface CustomConfig<T extends Record<string, unknown>> {
  readonly id: string;
  readonly defaults: T;
  readonly normalize?: (value: unknown, fallback: T) => T;
}

/** 配置中心返回给业务插件的活配置句柄。 */
export interface CustomConfigHandle<
  T extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly id: string;
  readonly value: Readonly<T>;
  update(patch: Partial<T>): void;
  reset(): void;
  dispose(): void;
}

/** 配置中心实现暴露给自治插件的最小状态形状。 */
export interface ConfigurationCenterValue {
  readonly appConfig: Record<string, unknown>;
}

/** 宿主注入的配置中心实现；实现可以持有更具体的配置类型。 */
export interface ConfigurationCenterRuntime<
  TValue extends ConfigurationCenterValue = ConfigurationCenterValue,
> {
  readonly appConfig: TValue["appConfig"];
  initializeConfigurationCenter(): Promise<TValue["appConfig"]>;
  customConfig<T extends Record<string, unknown>>(
    config: CustomConfig<T>,
  ): CustomConfigHandle<T>;
  reloadSettings(): Promise<void>;
  dispose(): void;
}

/** 配置中心通过 Cordis 暴露给业务插件的服务契约。 */
export interface ConfigurationCenterService<
  TValue extends ConfigurationCenterValue = ConfigurationCenterValue,
> {
  readonly value: TValue;
  registerCustomConfig<T extends Record<string, unknown>>(
    owner: Context,
    config: CustomConfig<T>,
  ): CustomConfigHandle<T>;
}

/** 宿主只提供启动配置与平台能力。 */
export interface ConfigurationCenterInput {
  readonly build: BuildConfiguration;
  readonly platform: ShellPlatform;
  /**
   * 「网络那一跳」：读运行期配置（`GET <apiBase>/system/app-config`）时用它。
   *
   * 由宿主给，而不是本包写死 `globalThis.fetch`：这一跳是**宿主的知识**
   * （`apiBase` 拼接、演示数据路由、401 刷新、错误文案都在策略层），
   * 写死会让标题/logo/登录页配置**静默**回落到构建期默认值 —— 界面看起来「正常」，
   * 只是所有运行期下发都不生效，排查成本极高。
   *
   * 形状是 `fetch` 的最小子集（只要字符串 url 那一种入参）：全部调用点传的都是
   * 拼好的字符串，实现方也就不必伪造 `RequestInfo | URL` 的另外两个分支。
   */
  readonly fetcher?: (input: string, init: RequestInit) => Promise<Response>;
}

export const CONFIGURATION_CENTER_INPUT: Token<ConfigurationCenterInput> =
  Symbol("configuration-center-input");
export const HOST_CONFIG: Token<ShellSettingsPort> = Symbol.for("host:config");
export const HOST_CONFIGURATION: Token<ConfigurationCenterService> =
  Symbol.for("host:configuration");

/** 配置中心的环境键值。
 *
 * `category=env` 的行用于服务端运行期配置；数据库连接键在启动前仍由 `.env`
 * 提供引导，连接成功后才能读取配置中心。
 */
export interface ConfigCenterEntry {
  readonly id?: string;
  readonly key: string;
  readonly value: string;
  readonly description: string;
  readonly deletable: boolean;
  readonly category?: string;
  readonly builtin?: boolean;
  readonly readOnly?: boolean;
  readonly masked?: boolean;
  readonly configured?: boolean;
  readonly kind?: 'boolean' | 'integer' | 'text';
  readonly options?: readonly string[];
  readonly required?: boolean;
}

export const CONFIG_CENTER_PATH = '/system/config-center';

export interface ConfigCenterEntryInput {
  readonly id?: string;
  readonly key: string;
  /** 省略 = 保留已有值（敏感键留空编辑时用）；空串 = 显式写空。 */
  readonly value?: string;
  readonly description: string;
  readonly deletable?: boolean;
}

/**
 * 配置中心管理页的服务端口：列表 / 保存 / 删除。
 *
 * 管理页（`frontend/ConfigCenterManagement.vue`）只认这个 token，不知道背后是
 * `/infra/config` 的 HTTP 实现还是内存桩。写入协议仍归 system-foundation；
 * 本包只声明「页面能要什么」，不复制第二套 CRUD。
 */
export abstract class ConfigCenterManagementService {
  abstract list(signal?: AbortSignal): Promise<readonly ConfigCenterEntry[]>;
  abstract save(
    input: ConfigCenterEntryInput,
    signal?: AbortSignal,
  ): Promise<ConfigCenterEntry>;
  abstract remove(id: string, signal?: AbortSignal): Promise<void>;
}

/**
 * 主数据库连接设置的对外契约。
 *
 * 「连接设置长什么样」与「页面能向它要什么」都住在这里：后端
 * （`backend/connection/connection-settings-service.ts`）用同一份类型读写覆盖文件，
 * 页面只从 `shared` 取类型与 token，不自己拼请求。
 *
 * 与配置中心环境键值的分工：本组接口写的是「下次启动连哪个库」的部署事实，
 * 保存后要重启才生效；`ConfigCenterEntry` 那一组写的是连上库之后的运行期键值。
 */
export const DATABASE_CONNECTION_PATH = '/system/database-connection'

export type ConnectionInput =
  | { dialect: 'postgres'; url: string }
  | { dialect: 'sqlite'; filename: string }

export interface ConnectionView {
  dialect: ConnectionInput['dialect']
  target: string
}

export interface ConnectionSettings {
  active: ConnectionView
  next: ConnectionView
  restartRequired: boolean
  overridden: boolean
}

/**
 * 服务契约即运行时 token：抽象类既是类型，也是容器里的注册键。
 *
 * 默认实现是 `shared/database-connection/api.ts` 的 HTTP 版本；独立预览与测试可以换成
 * 内存桩，页面只认这个 token，不知道背后是宿主 API 还是桩。
 */
export abstract class DatabaseConnectionService {
  /** 读取当前连接、下次启动生效的连接与是否需要重启。 */
  abstract load(signal?: AbortSignal): Promise<ConnectionSettings>

  /** 保存下次启动生效的连接（后端会先校验可用性）。 */
  abstract save(input: ConnectionInput, signal?: AbortSignal): Promise<ConnectionSettings>

  /** 撤销覆盖，回到部署时的连接。 */
  abstract reset(signal?: AbortSignal): Promise<ConnectionSettings>
}

/** 供后端业务服务注入的配置中心端口。 */
export abstract class ConfigCenterService {
  abstract getEnv(key: string): Promise<string | undefined>;

  /**
   * 列出全部 `category = env` 的可见行（键 → 文本值）。
   *
   * 与 `getEnv` 的分工：`getEnv` 是「你已知键名」时的读法；宿主启动要用的是
   * 这一条 —— 只有全量读，配置中心里新增一个键才不需要改宿主代码。
   * 缺表（首次启动、契约夹具）时返回空对象，不抛错。
   */
  abstract listEnv(): Promise<Readonly<Record<string, string>>>;
}

export const CONFIG_CENTER_ENV_CATEGORY = "env" as const;

/**
 * **宿主引导期**的环境键清单：给配置中心的管理界面做「这些键只能下次启动生效」提示用。
 *
 * 它不是白名单 —— 宿主启动用 `listEnv()` 读全量，任何键都能生效；这里只列
 * 「连库 / 迁移之前就要读到」的那一批。功能包的键（`JWT_*`、`MINIO_*`、`IOT_*`…）
 * **不在这里**：它们由各自的包在 `backend/environment.ts` 自注册，配置中心
 * 不认识业务语义，也不该维护第二份清单。
 */
export const CONFIG_CENTER_BOOTSTRAP_ENV_KEYS = {
  DB_DIALECT: "DB_DIALECT",
  DATABASE_URL: "DATABASE_URL",
  DB_HOST: "DB_HOST",
  DB_PORT: "DB_PORT",
  DB_NAME: "DB_NAME",
  DB_USER: "DB_USER",
  DB_PASSWORD: "DB_PASSWORD",
  DB_SCHEMA: "DB_SCHEMA",
  SQLITE_LOCATION: "SQLITE_LOCATION",
  DB_SETTINGS_FILE: "DB_SETTINGS_FILE",
} as const;

export type ConfigCenterBootstrapEnvKey =
  (typeof CONFIG_CENTER_BOOTSTRAP_ENV_KEYS)[keyof typeof CONFIG_CENTER_BOOTSTRAP_ENV_KEYS];
