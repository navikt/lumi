package no.nav.lumi.routes

import io.ktor.http.ContentType
import io.ktor.server.request.contentType
import io.ktor.server.resources.get
import io.ktor.server.resources.post
import io.ktor.server.routing.Route
import io.ktor.server.routing.RoutingContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import no.nav.lumi.config.exception.ApiErrorException

@Serializable
internal data class SearchTerms(val query: String? = null, val phrase: String? = null)

// Only the search terms move to the body. Team authorization, rate limits,
// pagination and validation are shared with existing GET clients.
internal inline fun <reified T : Any> Route.searchableGet(
    crossinline handle: suspend RoutingContext.(T, SearchTerms?) -> Unit,
) {
    get<T> { params -> handle(params, null) }
    post<T> { params ->
        if (!call.request.contentType().match(ContentType.Application.Json) ||
            call.request.queryParameters.contains("query") || call.request.queryParameters.contains("phrase")
        ) {
            throw ApiErrorException.BadRequestException("Send søket som JSON i forespørselen.")
        }
        val body = call.receiveUtf8Body(4096, "Søket er for stort.")
        val terms = try {
            Json.decodeFromString<SearchTerms>(body)
        } catch (_: SerializationException) {
            throw ApiErrorException.BadRequestException("Ugyldig søk.")
        }
        if (listOfNotNull(terms.query, terms.phrase).singleOrNull().isNullOrBlank()) {
            throw ApiErrorException.BadRequestException("Oppgi enten søkeord eller frase.")
        }
        handle(params, terms)
    }
}
