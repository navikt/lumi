package no.nav.lumi.routes

import io.ktor.http.HttpHeaders
import io.ktor.server.application.ApplicationCall
import io.ktor.server.request.receiveChannel
import io.ktor.utils.io.readBuffer
import kotlinx.io.readByteArray
import no.nav.lumi.config.decodeStrictUtf8
import no.nav.lumi.config.exception.ApiErrorException

internal suspend fun ApplicationCall.receiveUtf8Body(maxBytes: Long, tooLargeMessage: String): String {
    val contentLength = request.headers[HttpHeaders.ContentLength]?.toLongOrNull()
    if (contentLength != null && contentLength > maxBytes) {
        throw ApiErrorException.PayloadTooLargeException(tooLargeMessage)
    }

    val body = receiveChannel().readBuffer(maxBytes + 1)
    if (body.size > maxBytes) {
        throw ApiErrorException.PayloadTooLargeException(tooLargeMessage)
    }
    return body.readByteArray().decodeStrictUtf8()
}
