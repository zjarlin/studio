# 系统基础读侧

字典与系统参数的后端读能力。字典、岗位和系统配置页面由各自的前端功能包提供。

## 后端半边（字典与系统参数的读侧）

`backend/` 迁入 Kotlin `studio/lib/system/foundation` 的**读**端点，挂在旧 `/admin-api/**`
适配器的 `LegacyRouteModule` 上（`routeKey` 与 Kotlin `Controller.routeKey` 逐字一致）：

| routeKey | 端点 | service 方法 |
| --- | --- | --- |
| `/system/dict-data` | 六个 `SIMPLE_LIST` 别名（`simple-list` / `list` / `list-all` / `list-simple` / `list-all-simple` / `list-by-condition` 的 `GET`） | `dictDataSimpleList` |
| | `GET /page` | `dictDataPage` |
| | `GET /type?type=` | `dictDataByType` |
| | `GET /get?id=` | `dictDataGet` |
| | `POST /list-by-condition` | `dictDataListByCondition` |
| `/system/dict-type` | 六个 `SIMPLE_LIST` 别名 | `dictTypeSimpleList` |
| | `GET /page`、`GET /get?id=`、`POST /list-by-condition` | `dictTypePage` / `dictTypeGet` / `dictTypeListByCondition` |
| | `GET /jdbc2enum-options` | `dictJdbc2EnumOptions` |
| `/infra/config` | 六个 `SIMPLE_LIST` 别名 | `configSimpleList` |
| | `GET /page`、`GET /get?id=`、`POST /list-by-condition` | `configPage` / `configGet` / `configListByCondition` |
| | `GET /get-value-by-key?key=` | `configValuesByKey` |

写侧（`create` / `update` / `delete` / `delete-list` / `upsert` / `export-excel`）与 `/system/post`
**未迁移**，打过来是 404 `请求地址不存在`，与迁移前一致。

| 文件 | 职责 |
| --- | --- |
| [backend/contract.ts](backend/contract.ts) | 结构类型 DB 契约、行类型、五个视图类型、`FoundationPage<T>`、`FoundationApi`（15 方法） |
| [backend/rows.ts](backend/rows.ts) | `dateTimeText` / `longText` / `intOf` / `boolOf` / `optionalText` 与五个 view 映射 |
| [backend/parameters.ts](backend/parameters.ts) | `identifierOf` / `dictionaryTypeOf` / `configKeyOf` / `pageNumberOf` / `pageSizeOf` / `optional*Of` |
| [backend/service.ts](backend/service.ts) | `FoundationService`、条件拼接、`LIKE` 与五条 `ORDER BY` 常量 |
| [backend/route.ts](backend/route.ts) | 三个 `LegacyRouteModule`、`SIMPLE_LIST_PATHS` 展开、重复键与条件参数解析 |

维护约束见 [AGENTS.md](AGENTS.md)。
