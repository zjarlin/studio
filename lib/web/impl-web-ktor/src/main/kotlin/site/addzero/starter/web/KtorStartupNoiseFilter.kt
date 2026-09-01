package site.addzero.starter.web

import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.filter.Filter
import ch.qos.logback.core.spi.FilterReply

/** 屏蔽 Ktor 默认监听地址，统一由功能 starter 输出可访问入口。 */
class KtorStartupNoiseFilter : Filter<ILoggingEvent>() {
    override fun decide(event: ILoggingEvent): FilterReply =
        if (event.formattedMessage.startsWith(KTOR_RESPONDING_PREFIX)) {
            FilterReply.DENY
        } else {
            FilterReply.NEUTRAL
        }
}

private const val KTOR_RESPONDING_PREFIX = "Responding at "
