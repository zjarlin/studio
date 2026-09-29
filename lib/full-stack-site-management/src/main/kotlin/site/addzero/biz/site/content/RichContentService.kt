package site.addzero.biz.site.content

import org.jsoup.Jsoup
import org.jsoup.safety.Safelist

enum class RichContentKind { PRODUCT, SOLUTION }

private val htmlSafelist = Safelist.relaxed()
    .addTags("section", "article", "figure", "figcaption")
    .addAttributes(":all", "class")
    .addAttributes("img", "alt")
    .addProtocols("a", "href", "http", "https", "mailto", "tel")
    .addProtocols("img", "src", "http", "https")

/** 清理富文本中的不安全 HTML 内容。 */
internal fun sanitizeHtml(input: String?): String? =
    input?.let { value -> Jsoup.clean(value, htmlSafelist) }?.takeIf(String::isNotEmpty)
