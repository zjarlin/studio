package site.addzero.biz.iot.scada

import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.*
import site.addzero.platform.core.*
import java.sql.Connection

/** 发布版本追加写入；读取当前版只查发布表，不再扫描或传输租户资产全集。 */
@Single
class ScadaPageStore(
    private val database: AssemblyDatabase,
    private val context: CallContextProvider,
    private val assets: ScadaAssetStore,
) {
    private companion object {
        /** 随应用交付的发布页可在租户未覆盖时回退全局版本；其它发布页仍严格按租户隔离。 */
        val GLOBAL_PAGE_CODES = setOf("home_overview", "profile")
        const val GLOBAL_TENANT_ID = 0L
    }

    fun publish(input: ScadaPagePublish): ScadaPageRelease {
        assets.authorize(write = true)
        validateCode(input.code)
        if (input.name.isBlank() || input.name.length > 100) {
            throw ValidationException("页面名称应为 1 到 100 个字符")
        }
        return database.transaction { connection ->
            // 与图纸保存共用聚合锁，快照不可混入另一修订的图库内容。
            connection.lockAggregate("iot.scada:${tenant()}")
            val state = assets.readState(connection)
            requireRevision(input.expectedStateRevision, state.revision)
            val revision = nextRevision(connection, input.code, input.expectedRevision)
            val release = ScadaPageRelease(
                input.code, input.name.trim(), revision.toString(), input.screenCode,
                state.revision, System.currentTimeMillis(), pageAssets(state, input.screenCode),
            )
            append(connection, release)
            release
        }
    }

    fun read(code: String): ScadaPageRelease {
        authorizeRead(code)
        return database.read { connection ->
            val release = if (code in GLOBAL_PAGE_CODES) readGlobalRelease(connection, code)
            else readRelease(connection, code)
            enrichRelease(connection, release)
        }
    }

    /**
     * 用当前图库补齐发布快照里缺失的图元定义。
     *
     * 内置图元曾经写在前端代码里，已发布的快照只带了项目图元（`custom_*`）。图元改由迁移种入后，
     * 这些历史快照仍必须能画出来——所以读取时按图纸引用 `code` 从库里补，**不重写已存 payload**：
     * 发布是不可变的追溯链，改写历史等于让「回滚到第 N 版」失效。
     *
     * 只补缺失项，快照里已有的定义（包括 `symbolSnapshot` 内联的固定版本）一律保留原样；
     * 补齐后仍超过 16 MiB 就报错，不静默截断。
     */
    private fun enrichRelease(connection: Connection, release: ScadaPageRelease): ScadaPageRelease {
        val screens = release.assets.filter { it.kind == "SCREEN" }
        if (screens.isEmpty()) return release
        val present = release.assets.filter { it.kind == "SYMBOL" }.mapTo(mutableSetOf()) { it.code }
        val referenced = screens.flatMapTo(mutableSetOf()) { drawingSymbols(it.content) }
        val missing = referenced - present
        if (missing.isEmpty()) return release
        val added = assets.symbolAssets(connection, missing)
        if (added.isEmpty()) return release
        val enriched = release.copy(assets = release.assets + added)
        val size = database.mapper.writeValueAsString(enriched).toByteArray(Charsets.UTF_8).size
        if (size > 16 * 1024 * 1024) {
            throw ValidationException("页面及其依赖超过 16 MiB，请拆分页面或图元")
        }
        return enriched
    }

    /** 先选每页当前有效版本，再按入口图纸匹配；历史版和其它租户不会成为目标。 */
    fun resolve(screen: String): ScadaPageResolution {
        if (screen.isBlank() || screen.length > 160) {
            throw ValidationException("目标图纸标识应为 1 到 160 个字符")
        }
        val tenantId = tenant()
        val permissions = context.current.principal?.permissions ?: throw AuthorizationException()
        return database.read { connection ->
            // 只在数据库内检查入口资产身份，不把所有页面的完整 payload 传到 JVM 或浏览器。
            val entryMatch = if (connection.metaData.databaseProductName == "SQLite") {
                """EXISTS (SELECT 1 FROM json_each(latest.payload, '$.assets') entry
                    WHERE json_extract(entry.value, '$.kind')='SCREEN'
                    AND json_extract(entry.value, '$.code')=latest.screen_code
                    AND json_extract(entry.value, '$.id')=?)"""
            } else {
                """EXISTS (SELECT 1 FROM jsonb_array_elements(latest.payload::jsonb->'assets') entry
                    WHERE entry->>'kind'='SCREEN' AND entry->>'code'=latest.screen_code
                    AND entry->>'id'=?)"""
            }
            val candidates = connection.rows(
                """
                WITH ranked AS (
                    SELECT code,name,revision,screen_code,payload,
                        ROW_NUMBER() OVER (PARTITION BY code
                            ORDER BY CASE WHEN tenant_id=? THEN 0 ELSE 1 END, revision DESC) AS position
                    FROM iot_scada_page_release
                    WHERE tenant_id=? OR (tenant_id=? AND code IN ('home_overview','profile'))
                ), latest AS (SELECT * FROM ranked WHERE position=1)
                SELECT code,name,revision,screen_code FROM latest
                WHERE screen_code=? OR $entryMatch
                """.trimIndent(),
                tenantId, tenantId, GLOBAL_TENANT_ID, screen, screen,
            ) {
                ScadaPageTarget(it.getString("code"), it.getString("name"), it.getLong("revision").toString(), it.getString("screen_code"))
            }.filter { canRead(it.code, permissions) }
            when (candidates.size) {
                0 -> ScadaPageResolution("UNAVAILABLE")
                1 -> ScadaPageResolution("RESOLVED", candidates.single())
                else -> ScadaPageResolution("AMBIGUOUS")
            }
        }
    }

    /** 发布管理返回摘要，不因打开版本选择器下载历史页面内容。 */
    fun history(code: String): List<ScadaPageSummary> {
        assets.authorize(write = true)
        validateCode(code)
        return database.read { connection ->
            connection.rows(
                "SELECT code,name,revision,screen_code,published_at FROM iot_scada_page_release WHERE tenant_id=? AND code=? ORDER BY revision DESC LIMIT 100",
                tenant(), code,
            ) {
                ScadaPageSummary(it.getString("code"), it.getString("name"), it.getLong("revision").toString(), it.getString("screen_code"), it.getLong("published_at"))
            }
        }
    }

    /** 回滚也是一个新发布，既有快照不修改，继续保留追溯链。 */
    fun rollback(code: String, input: ScadaPageRollback): ScadaPageRelease {
        assets.authorize(write = true)
        validateCode(code)
        val sourceRevision = input.revision.toLongOrNull()?.takeIf { it > 0 }
            ?: throw ValidationException("发布版本无效")
        return database.transaction { connection ->
            connection.lockAggregate("iot.scada:${tenant()}")
            val revision = nextRevision(connection, code, input.expectedRevision)
            val previous = readRelease(connection, code, sourceRevision)
            // 回滚产生的是**新**版本，补齐后的图元随新快照一起落库；被回滚的那版 payload 原样保留。
            val release = enrichRelease(
                connection,
                previous.copy(revision = revision.toString(), publishedAt = System.currentTimeMillis()),
            )
            append(connection, release)
            release
        }
    }

    private fun nextRevision(connection: Connection, code: String, expected: String): Long {
        val current = connection.rows(
            "SELECT COALESCE(MAX(revision),0) FROM iot_scada_page_release WHERE tenant_id=? AND code=?",
            tenant(), code,
        ) { it.getLong(1) }.single()
        requireRevision(expected, current.toString())
        return current + 1
    }

    private fun append(connection: Connection, release: ScadaPageRelease) {
        val payload = database.mapper.writeValueAsString(release)
        if (payload.toByteArray(Charsets.UTF_8).size > 16 * 1024 * 1024) {
            throw ValidationException("页面及其依赖超过 16 MiB，请拆分页面或图元")
        }
        connection.execute(
            "INSERT INTO iot_scada_page_release(tenant_id,code,revision,name,screen_code,published_at,operator_id,payload) VALUES (?,?,?,?,?,?,?,?)",
            tenant(), release.code, release.revision.toLong(), release.name, release.screenCode,
            release.publishedAt, context.current.principal?.userId, payload,
        )
    }

    private fun readRelease(connection: Connection, code: String, revision: Long? = null): ScadaPageRelease {
        val sql = if (revision == null) {
            "SELECT payload FROM iot_scada_page_release WHERE tenant_id=? AND code=? ORDER BY revision DESC LIMIT 1"
        } else {
            "SELECT payload FROM iot_scada_page_release WHERE tenant_id=? AND code=? AND revision=?"
        }
        val parameters = if (revision == null) arrayOf<Any>(tenant(), code) else arrayOf<Any>(tenant(), code, revision)
        return connection.rows(sql, *parameters) {
            database.mapper.readValue(it.getString(1), ScadaPageRelease::class.java)
        }.singleOrNull() ?: throw NotFoundException("页面尚未发布或版本不存在")
    }

    /**
     * 全局发布页随应用交付：租户可发布自己的同 code 版本覆盖默认页，
     * 未发布时回退 tenant 0。这里只放宽读取，发布管理仍走当前租户。
     */
    private fun readGlobalRelease(connection: Connection, code: String): ScadaPageRelease {
        val tenantId = tenant()
        return connection.rows(
            """
            SELECT payload FROM iot_scada_page_release
            WHERE code=? AND tenant_id IN (?,?)
            ORDER BY CASE WHEN tenant_id=? THEN 0 ELSE 1 END, revision DESC
            LIMIT 1
            """.trimIndent(),
            code, tenantId, GLOBAL_TENANT_ID, tenantId,
        ) {
            database.mapper.readValue(it.getString(1), ScadaPageRelease::class.java)
        }.singleOrNull() ?: throw NotFoundException("页面尚未发布或版本不存在")
    }

    private fun authorizeRead(code: String) {
        validateCode(code)
        tenant()
        val permissions = context.current.principal?.permissions ?: throw AuthorizationException()
        if (!canRead(code, permissions)) {
            throw AuthorizationException("没有此页面的访问权限")
        }
    }

    private fun canRead(code: String, permissions: Set<String>): Boolean =
        permissions.any { it == "*:*" || it == "scada:engineering:access" || it == "scada:page:$code:view" }

    private fun tenant(): Long = context.current.visitTenantId ?: throw AuthorizationException("页面需要租户上下文")

    private fun validateCode(code: String) {
        if (!Regex("[a-z][a-z0-9_-]{0,63}").matches(code)) {
            throw ValidationException("页面标识以小写字母开头，仅含小写字母、数字、下划线或短横线，最多 64 位")
        }
    }

    private fun requireRevision(expected: String, actual: String) {
        if (expected != actual) {
            throw BusinessException(409, "内容或发布版本已变化，请刷新后重试")
        }
    }
}
