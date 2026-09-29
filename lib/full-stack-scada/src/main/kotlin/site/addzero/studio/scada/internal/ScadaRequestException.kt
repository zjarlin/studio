package site.addzero.studio.scada.internal

import io.ktor.http.HttpStatusCode

internal class ScadaRequestException(
    val status: HttpStatusCode,
    override val message: String,
) : IllegalArgumentException(message)

internal fun scadaBadRequest(message: String): Nothing =
    throw ScadaRequestException(HttpStatusCode.BadRequest, message)

internal fun scadaNotFound(message: String): Nothing =
    throw ScadaRequestException(HttpStatusCode.NotFound, message)

internal fun scadaConflict(message: String): Nothing =
    throw ScadaRequestException(HttpStatusCode.Conflict, message)

internal fun scadaUnprocessable(message: String): Nothing =
    throw ScadaRequestException(HttpStatusCode.UnprocessableEntity, message)
