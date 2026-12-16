package no.nav.lumi.config.auth

import javax.crypto.KeyGenerator
import javax.crypto.Mac

// Each process starts with empty rate limit buckets and a fresh key.
// Neither the key nor the pseudonym needs to leave the process.
internal class RateLimitIdentity {
    private val key = KeyGenerator.getInstance("HmacSHA256").apply { init(256) }.generateKey()

    fun digest(value: String): String = Mac.getInstance("HmacSHA256").run {
        init(key)
        doFinal(value.toByteArray()).toHexString()
    }
}

internal val rateLimitIdentity = RateLimitIdentity()
