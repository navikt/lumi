package no.nav.lumi.config

import io.ktor.server.application.*
import io.ktor.server.plugins.calllogging.*
import io.ktor.server.request.*
import org.slf4j.event.Level

fun Application.configureCallLogging() {
    install(CallLogging) {
        disableDefaultColors()
        level = Level.INFO
        filter { call -> !call.request.path().startsWith("/internal/") }
        // Neither caller-supplied correlation IDs nor URL paths are safe identifiers.
        format { call -> "${call.request.httpMethod.value} ${call.response.status()?.value}" }
    }
}
