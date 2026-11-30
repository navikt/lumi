package no.nav.lumi.config

import io.ktor.http.ContentType
import io.ktor.serialization.ContentConverter
import io.ktor.serialization.kotlinx.KotlinxSerializationConverter
import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.util.reflect.TypeInfo
import io.ktor.utils.io.ByteReadChannel
import io.ktor.utils.io.readBuffer
import kotlinx.io.readByteArray
import kotlinx.serialization.json.Json
import no.nav.lumi.config.exception.ApiErrorException
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset

fun Application.configureSerialization() {
    val json = Json {
        prettyPrint = false
        isLenient = false
        ignoreUnknownKeys = true
        encodeDefaults = true
    }
    install(ContentNegotiation) {
        register(ContentType.Application.Json, Utf8JsonConverter(KotlinxSerializationConverter(json)))
    }
}

private class Utf8JsonConverter(
    private val delegate: ContentConverter,
) : ContentConverter by delegate {
    override suspend fun deserialize(charset: Charset, typeInfo: TypeInfo, content: ByteReadChannel): Any? {
        val bytes = content.readBuffer().readByteArray()
        // Check UTF-8 before Ktor's converter can replace malformed bytes.
        bytes.decodeStrictUtf8()
        return delegate.deserialize(Charsets.UTF_8, typeInfo, ByteReadChannel(bytes))
    }
}

internal fun ByteArray.decodeStrictUtf8(): String =
    try {
        decodeToString(throwOnInvalidSequence = true)
    } catch (_: CharacterCodingException) {
        throw ApiErrorException.BadRequestException("Request body must be valid UTF-8")
    }
