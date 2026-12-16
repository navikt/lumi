package no.nav.lumi.config.auth

import io.kotest.core.spec.style.FunSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.shouldNotBe

class LogPrivacyTest : FunSpec({
    test("rate limit identities are stable only within one key lifetime") {
        val identity = RateLimitIdentity()
        val first = identity.digest("Z123456")
        first shouldBe identity.digest("Z123456")
        first shouldNotBe identity.digest("Z123457")
        first shouldNotBe RateLimitIdentity().digest("Z123456")
        first.length shouldBe 64
        first.contains("Z123456") shouldBe false
    }

    test("summarizeClientId extracts team and app") {
        summarizeClientId("dev-gcp:team-esyfo:lumi-dashboard") shouldBe "team=team-esyfo,app=lumi-dashboard"
    }

    test("summarizeClientId handles invalid format") {
        summarizeClientId("invalid") shouldBe "unknown-client"
        summarizeClientId(null) shouldBe "unknown-client"
    }
})
