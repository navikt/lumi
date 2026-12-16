package no.nav.lumi.config.auth

/**
 * Minimizes logging detail for caller client IDs in format cluster:namespace:app.
 */
fun summarizeClientId(clientId: String?): String {
    val identity = clientId?.let { parseCallerIdentity(it) } ?: return "unknown-client"
    return "team=${identity.team},app=${identity.app}"
}
