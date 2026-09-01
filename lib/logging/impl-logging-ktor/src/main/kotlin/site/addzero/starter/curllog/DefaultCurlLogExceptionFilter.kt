package site.addzero.starter.curllog

import io.ktor.server.plugins.BadRequestException
import io.ktor.server.plugins.NotFoundException
import io.ktor.server.plugins.requestvalidation.RequestValidationException
import io.ktor.util.cio.ChannelIOException
import org.koin.core.annotation.Single
import site.addzero.platform.core.PlatformException
import java.nio.channels.ClosedChannelException

/** 按异常类型、错误码和原因链过滤无需通知的请求异常。 */
@Single
class DefaultCurlLogExceptionFilter(
    private val config: CurlLogConfigSpi,
) : CurlLogExceptionFilter {
    override fun shouldReport(exception: Throwable): Boolean = exception.causes().none { cause ->
        cause.isClientDisconnect() ||
            cause.isIgnoredExceptionType() ||
            cause.errorCode() in config.ignoredErrorCodes
    }

    private fun Throwable.isClientDisconnect(): Boolean =
        this is ChannelIOException || this is ClosedChannelException

    private fun Throwable.isIgnoredExceptionType(): Boolean = javaClass
        .typeHierarchy()
        .any(config.ignoredExceptionClassNames::contains)

    private fun Throwable.errorCode(): Int? = when (this) {
        is PlatformException -> code
        is RequestValidationException -> 400
        is BadRequestException -> 400
        is NotFoundException -> 404
        else -> null
    }

    private fun Throwable.causes(): Sequence<Throwable> = generateSequence(this) { current -> current.cause }

    private fun Class<*>.typeHierarchy(): Sequence<String> = sequence {
        val pending = ArrayDeque<Class<*>>()
        val visited = mutableSetOf<Class<*>>()
        pending += this@typeHierarchy
        while (pending.isNotEmpty()) {
            val type = pending.removeFirst()
            if (!visited.add(type)) {
                continue
            }
            yield(type.name)
            type.superclass?.let(pending::addLast)
            type.interfaces.forEach(pending::addLast)
        }
    }
}
