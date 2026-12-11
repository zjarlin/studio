/**
 * 应用身份：**唯一真源是仓库根 `.env` 的 `APP_ID`**。
 *
 * 本仓可以整体复制成另一个项目：只改 `.env` 里的身份几行，库名、库账号、
 * SQLite 文件名、菜单目录命名空间、部署目录、容器名、域名、接口地址全部随之派生。
 * 因此这些名字**不许**在源码里写成字面量 —— 一旦写死，复制出来的第二个项目就
 * 会连着第一个项目的库、菜单命名空间和发布目录跑，症状是「新项目登录后看到别人的菜单」
 * 与「发布把老项目顶掉」，而两处都不报错。
 *
 * ## 为什么住在 config-center
 *
 * `Env` 的 schema 需要从 `APP_ID` 派生 `DB_NAME` / `DB_USER` / `SQLITE_LOCATION`，
 * 而 schema 属于配置中心。把派生函数放在这里，config-center 就不必反向 import
 * `backend-ts` —— 否则「配置中心」会被钉死在某一个宿主上，无法被别的宿主复用。
 *
 * `backend-ts/src/app/host/identity.ts` 仍然保留为后端的唯一入口（它只做 re-export），
 * 所以宿主侧「身份只有一处实现」这条约束不变。
 *
 * ## 这里没有默认值
 *
 * 本文件曾经有 `FALLBACK_APP_ID = 'application'`、`applicationId(environment = process.env)`
 * 与 `identityDefaults()`。三者合起来的效果是「什么都不配也能启动」—— 但启动出来的
 * 是**另一个项目身份**（`application` 库、`./data/application.sqlite`），配置写错时
 * 系统照常工作，只是数据进了另一套表。现在缺失 `APP_ID` 一律抛错：
 *
 * - `applicationIdOf(raw)` 只接受调用方显式给的值；
 * - `applicationDatabaseName(appId)` / `defaultSqliteLocation(appId)` 要求显式传 `appId`；
 * - 宿主的 `Env` 从 `APP_ID` 派生 `DB_NAME` / `DB_USER` / `SQLITE_LOCATION`，
 *   读取点写 `env.get('DB_NAME')`，不会各自去摸 `process.env`。
 */

/** 应用标识：字母数字与 `-_.`，与前端 `VITE_APP_ID` 的校验规则同源。 */
export const APP_ID_PATTERN = /^[A-Za-z0-9._-]+$/

/**
 * 从**显式给出的原始值**读应用标识。
 *
 * 非法值或不给值都直接抛错，不回退：`APP_ID` 会进库名与菜单命名空间，
 * 静默回退成某个固定名字的后果是「配置写错了，但系统照常启动、数据写进另一套表」。
 */
export function applicationIdOf(raw: string | undefined): string {
    const value = raw?.trim()
    if (!value) {
        throw new Error('缺少 APP_ID：应用身份必须由环境显式提供（代码不提供默认应用名）')
    }
    if (!APP_ID_PATTERN.test(value)) {
        throw new Error(`APP_ID 只能包含字母、数字与 -_.：${value}`)
    }
    return value
}

/**
 * 应用标识的 SQL 形态：`-` 换成 `_`。
 *
 * PostgreSQL 的库名 / 角色名允许 `-`，但在 `psql -d`、JDBC URL 与运维脚本里
 * 每次都得多加一层引号，历史库名也一律是下划线形态。所以这一条是**约定**而不是
 * 「转义」，两处推导必须都走这里。
 */
export function applicationDatabaseName(appId: string): string {
    return appId.replaceAll('-', '_')
}

/** 单机版（SQLite）的库文件：相对后端进程的 cwd（`backend-ts/`）。 */
export function defaultSqliteLocation(appId: string): string {
    return `./data/${appId}.sqlite`
}
