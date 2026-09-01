package site.addzero.platform.web

import io.ktor.server.application.ApplicationCall
import kotlinx.coroutines.asContextElement
import kotlinx.coroutines.withContext
import org.koin.core.annotation.Single
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.LoginPrincipal

/** 在协程调用链中提供当前请求上下文。 */
@Single
class RequestCallContextProvider : CallContextProvider {
    private val source = ThreadLocal<RequestContextSource?>()

    override val current: CallContext
        get() = source.get()?.current() ?: EMPTY_CALL_CONTEXT

    override suspend fun <T> withCallContext(
        principal: LoginPrincipal?,
        visitTenantId: Long?,
        block: suspend () -> T,
    ): T = bind(PrincipalContextSource(principal, visitTenantId), block)

    internal suspend fun <T> bind(
        call: ApplicationCall,
        block: suspend () -> T,
    ): T = bind(ApplicationCallContextSource(call), block)

    private suspend fun <T> bind(
        contextSource: RequestContextSource,
        block: suspend () -> T,
    ): T = withContext(source.asContextElement(contextSource)) {
        block()
    }
}

private sealed interface RequestContextSource {
    fun current(): CallContext
}

private class ApplicationCallContextSource(
    private val call: ApplicationCall,
) : RequestContextSource {
    override fun current(): CallContext = call.callContext()
}

private class PrincipalContextSource(
    private val principal: LoginPrincipal?,
    private val visitTenantId: Long?,
) : RequestContextSource {
    override fun current(): CallContext = CallContext(principal, visitTenantId)
}

private val EMPTY_CALL_CONTEXT = CallContext(principal = null)
