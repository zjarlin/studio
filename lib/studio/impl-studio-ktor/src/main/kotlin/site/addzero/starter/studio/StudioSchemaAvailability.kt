package site.addzero.starter.studio

import javax.sql.DataSource

/** Studio 元数据表的方言边界；桌面 SQLite 宿主没有该 schema 时必须视为不可用而不是报错。 */
internal val DataSource.sqlite: Boolean
    get() = connection.use { it.metaData.databaseProductName == "SQLite" }

/**
 * 判断 Studio 元数据表是否可用。
 *
 * PostgreSQL 用 to_regclass 解析 schema 限定名；SQLite 没有 schema 概念，也不支持该函数，
 * 只能查询 sqlite_master。桌面宿主按约定不创建 Studio schema，因此这里必须返回 false，
 * 让上层回退到编译期契约，而不是抛出 SQL 异常。
 */
internal fun DataSource.studioTableExists(table: String): Boolean {
    return connection.use { connection ->
        val sqlite = connection.metaData.databaseProductName == "SQLite"
        if (sqlite) {
            // 表名在本模块内由常量构造，不接受外部输入；仍用参数绑定避免拼接。
            connection.prepareStatement(SQLITE_TABLE_EXISTS_SQL).use { statement ->
                statement.setString(1, table)
                statement.executeQuery().use { rows -> rows.next() && rows.getInt(1) > 0 }
            }
        } else {
            connection.prepareStatement(POSTGRES_TABLE_EXISTS_SQL).use { statement ->
                statement.setString(1, table)
                statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
            }
        }
    }
}

private const val POSTGRES_TABLE_EXISTS_SQL = "SELECT to_regclass(?) IS NOT NULL"
private const val SQLITE_TABLE_EXISTS_SQL =
    "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = ?"
