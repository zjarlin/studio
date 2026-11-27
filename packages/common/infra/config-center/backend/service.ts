import { inject, Single } from "@zjarlin/cordis-ext/backend";
import { GRM_DB, type Db } from "@zjarlin/grm-db/backend";
import {
  ConfigCenterService,
  CONFIG_CENTER_ENV_CATEGORY,
} from "../shared/index.ts";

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

  async getEnv(key: string): Promise<string | undefined> {
    // 来源缺失时不报错：Kotlin `ConfigCenterStarter` 明确要求「宿主还没接数据库时
    // 前端拿到默认值即可，500 只会让排障的人误以为是配置中心坏了」（见
    // `lib/common/config-center/impl-config-center-ktor`）。契约夹具与首次启动的
    // 内存库都只有业务表，没有 `infra_config`，缺表时应直接回退进程环境。
    let rows: readonly ConfigRow[] = [];
    try {
      rows = await this.db
        .queries<ConfigRow>("SystemConfig", [
          "key",
          "value",
          "category",
          "visible",
        ])
        .list({
          filters: [
            {
              kind: "equals",
              property: "category",
              value: CONFIG_CENTER_ENV_CATEGORY,
            },
            { kind: "equals", property: "key", value: key },
          ],
          orders: [{ property: "id", direction: "asc" }],
        });
    } catch {
      return process.env[key];
    }
    const row = rows.find((item) => {
      const visible =
        item.visible !== false && item.visible !== 0 && item.visible !== "0";
      return visible && String(item.key ?? "").trim() === key;
    });
    if (row !== undefined && row.value !== null && row.value !== undefined) {
      return String(row.value);
    }
    // 业务库连接建立前无法查询同一库里的配置中心；进程环境是 bootstrap 回退。
    // 空字符串仍是显式配置，只有未定义时才回退。
    return process.env[key];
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
