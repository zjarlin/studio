package site.addzero.biz.system.config

import org.koin.core.annotation.Single
import site.addzero.biz.system.SystemFoundationQueries
import site.addzero.starter.configcenter.RuntimeConfigurationProvider
import tools.jackson.databind.ObjectMapper

/**
 * 运行期配置的后端来源：读 `infra_config` 里 `category = "ui"` 的那批行。
 *
 * 为什么按值的形状解码，而不是按列类型：`infra_config` 只有 `type: Int`（1 系统内置 / 2 自定义），
 * 没有「这个值是字符串还是布尔还是对象」的信息。品牌文案（标题、页脚）天然是字符串，
 * 而开关和嵌套配置（登录页布局、DevTools 角色）前端要拿到真实类型才能直接用，
 * 所以这里按值的字面形状判断：`true` / `false` / `null` 与 JSON 字面量走类型化解析，其余原样返回。
 * JSON 解析失败也退回原始字符串 —— 一条写坏的配置不该让整站白屏。
 */
@Single
class UiRuntimeConfigurationProvider(
    private val queries: SystemFoundationQueries,
    private val objectMapper: ObjectMapper,
) : RuntimeConfigurationProvider {
    override suspend fun provide(): Map<String, Any?> =
        queries.findConfigEntries(CATEGORY).mapValues { (_, raw) -> decode(raw) }

    private fun decode(raw: String): Any? {
        val trimmed = raw.trim()
        if (trimmed == "true") return true
        if (trimmed == "false") return false
        if (trimmed == "null") return null
        if (trimmed.isEmpty() || (trimmed.first() != '{' && trimmed.first() != '[')) return raw
        // 只有看起来像 JSON 容器时才尝试解析，避免把普通文本（如 "500ml"）误伤成非法 JSON。
        return runCatching { objectMapper.readValue(trimmed, Any::class.java) }.getOrElse { raw }
    }

    private companion object {
        /** 前端运行期配置统一挂在 `ui` 分类下，键名与前端契约一一对应，不做前缀裁剪。 */
        const val CATEGORY = "ui"
    }
}
