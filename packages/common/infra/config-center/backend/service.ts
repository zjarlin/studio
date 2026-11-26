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
}
