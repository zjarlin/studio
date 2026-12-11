import { inject, Single } from "@zjarlin/cordis-ext/backend";
import { GRM_DB, type Db } from "@zjarlin/tgm-ext/backend";
import {
  ConfigCenterService,
  CONFIG_CENTER_ENV_CATEGORY,
} from "../../shared/index.ts";

interface ConfigRow {
  readonly key: unknown;
  readonly value: unknown;
  readonly category?: unknown;
  readonly visible?: unknown;
}

export type ConfigCenterDb = Pick<Db, "queries">;

/** 从 `infra_config` 读取环境配置的后端实现。
 *
 * 这个服务只负责读取，配置的增删改继续复用 system-foundation 的 `/infra/config`
 * CRUD，避免在两个包里维护两套写入协议。
 */
@Single(ConfigCenterService)
export class DatabaseConfigCenter extends ConfigCenterService {
  constructor(@inject(GRM_DB) private readonly db: ConfigCenterDb) {
    super();
  }

  /**
   * 读单键。**不回退进程环境**：调用方持有的 `Env` 已经是「进程环境 + 覆盖文件 +
   * 配置中心」的合并结果，这里再摸一次 `process.env` 等于让「配置中心有没有这一行」
   * 与「环境里有没有」在同一个签名上不可区分 —— 而这正是 `Env` 要消灭的分叉。
   *
   * 缺表（首次启动 / 契约夹具）与缺键同样返回 `undefined`：那是「库里没配」，
   * 不是错误。宿主启动读的是 {@link listEnv}，单键接口只留给已经知道键名的调用方。
   */
  async getEnv(key: string): Promise<string | undefined> {
    const rows = await this.listEnv();
    return rows[key];
  }

  /**
   * 全量读取 `category = env` 的可见行。
   *
   * 一次查询而不是「按已知键逐个 `getEnv`」：后者要求调用方先有一份键清单，
   * 于是「配置中心里加一个键」必须同时改代码 —— 那正是白名单要消灭的成本。
   *
   * 语义与 `getEnv` 保持一致：
   * - 只看 `visible` 为真的行（历史行里 `visible` 可能是 `false` / `0` / `'0'`）；
   * - 同键多行时**先出现者赢**（`getEnv` 用 `orders: id asc` 后 `find`，这里同样按
   *   id 升序覆盖，遇到已有键就跳过）；
   * - 缺表 / 查库失败返回空对象，由调用方保留进程环境里的值。
   *
   * 不回退 `process.env`：这一条的全集是「库里配了什么」，进程环境已经是调用方的
   * 基底配置（base），再回退一次就会让「库里没配」与「库里配成空串」无法区分。
   */
  async listEnv(): Promise<Readonly<Record<string, string>>> {
    let rows: readonly ConfigRow[];
    try {
      rows = await this.db
        .queries<ConfigRow>("SystemConfig", ["key", "value", "category", "visible"])
        .list({
          filters: [
            {
              kind: "equals",
              property: "category",
              value: CONFIG_CENTER_ENV_CATEGORY,
            },
          ],
          orders: [{ property: "id", direction: "asc" }],
        });
    } catch {
      return {};
    }
    const values: Record<string, string> = {};
    for (const row of rows) {
      const visible =
        row.visible !== false && row.visible !== 0 && row.visible !== "0";
      const key = String(row.key ?? "").trim();
      if (!visible || key.length === 0) continue;
      if (row.value === null || row.value === undefined) continue;
      // 先出现者赢：与 `getEnv` 的 `orders: id asc` + `find` 同义。
      if (Object.hasOwn(values, key)) continue;
      values[key] = String(row.value);
    }
    return values;
  }
}
