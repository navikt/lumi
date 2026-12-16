import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    // Kotlin plugin version is controlled centrally via `kotlinVersion` in gradle.properties.
    // Keep this at 2.3.0 for now; current CodeQL (linked tools v2.24.1) does not support 2.3.10 yet.
    kotlin("jvm")
    kotlin("plugin.serialization")
    alias(libs.plugins.ktor)
    alias(libs.plugins.shadow)
    alias(libs.plugins.ben.manes.versions)
    application
}

group = "no.nav.lumi"
version = "1.0.0"

application {
    mainClass.set("no.nav.lumi.ApplicationKt")
}

repositories {
    mavenCentral()
    maven {
        url = uri("https://github-package-registry-mirror.gc.nav.no/cached/maven-release")
    }
}

dependencies {
    implementation(platform(libs.netty.bom))

    constraints {
        implementation(libs.jackson3.core) {
            because(
                "GHSA-2m67-wjpj-xhg9, GHSA-6v53-7c9g-w56r, GHSA-72hv-8253-57qq, " +
                    "GHSA-7hhh-6rmp-j9qf, GHSA-p6pp-m3f8-5c89, GHSA-r7wm-3cxj-wff9",
            )
        }
        implementation(libs.jackson3.databind) {
            because(
                "GHSA-3pjw-73gf-8qr5, GHSA-5gvw-p9qm-jgwh, GHSA-5hh8-q8hv-fr38, " +
                    "GHSA-9fxm-vc8v-hj55, GHSA-cxp5-3px4-pw24, GHSA-gx83-3vf8-gh7j, " +
                    "GHSA-hgj6-7826-r7m5, GHSA-j3rv-43j4-c7qm, GHSA-q4xh-88c3-wmh7, " +
                    "GHSA-rcqc-6cw3-h962, GHSA-rmj7-2vxq-3g9f, GHSA-vvgp-rfg2-7rr6, " +
                    "GHSA-wjgm-6hv5-3cvf, GHSA-wv8q-qhhj-9h54",
            )
        }
    }

    // Ktor Server
    implementation(libs.ktor.server.core)
    implementation(libs.ktor.server.netty)
    implementation(libs.ktor.server.content.negotiation)
    implementation(libs.ktor.server.call.logging)
    implementation(libs.ktor.server.status.pages)
    implementation(libs.ktor.server.cors)
    implementation(libs.ktor.server.auth)
    implementation(libs.ktor.server.auth.jwt)
    implementation(libs.ktor.server.double.receive)
    implementation(libs.ktor.server.rate.limit)
    
    // Ktor Client (for token validation)
    implementation(libs.ktor.client.core)
    implementation(libs.ktor.client.cio)
    implementation(libs.ktor.client.content.negotiation)

    // Resources
    implementation(libs.ktor.server.resources)

    // Explorer / Metrics
    implementation(libs.ktor.server.metrics.micrometer)
    implementation(libs.micrometer.registry.prometheus)
    
    // Serialization
    implementation(libs.ktor.serialization.kotlinx.json)
    
    // Database
    implementation(libs.postgresql)
    implementation(libs.hikaricp)
    implementation(libs.flyway.core)
    implementation(libs.flyway.database.postgresql)

    // Exposed
    implementation(libs.exposed.core)
    implementation(libs.exposed.jdbc)
    implementation(libs.exposed.java.time)
    
    // Logging
    implementation(libs.logback.classic)
    implementation(libs.logstash.logback.encoder)
    // Bridge libraries using Log4j API (e.g. Apache POI) into SLF4J/Logback.
    implementation(libs.log4j.to.slf4j)
    
    // Excel export
    implementation(libs.poi.ooxml)
    
    // Valkey/Redis cache
    implementation(libs.jedis)
    
    // Testing
    testImplementation(libs.ktor.server.test.host)
    testImplementation(libs.ktor.client.mock)
    testImplementation(libs.kotest.runner.junit5)
    testImplementation(libs.kotest.assertions.core)
    testImplementation(libs.mockk)
    testImplementation(libs.testcontainers)
    testImplementation(libs.testcontainers.postgresql)
    // JUnit Jupiter API is pulled in transitively by Kotest, but the Jupiter *engine* is not.
    // Without it, plain @Test classes (e.g. NaisGraphQlClientTest) compile but are never run.
    testRuntimeOnly("org.junit.jupiter:junit-jupiter-engine")
}

java {
    toolchain {
        languageVersion.set(JavaLanguageVersion.of(25))
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_25)
    }
}

tasks.named<JavaExec>("run") {
    // `./gradlew run` is local dev outside NAIS — opt in to the (fail-closed)
    // local-mode auth bypass so the app starts.
    environment("LUMI_LOCAL_AUTH_BYPASS", "true")
}

tasks.withType<Test>().configureEach {
    useJUnitPlatform()
    val postgresMajor = providers.gradleProperty("postgresMajor").getOrElse("17")
    require(postgresMajor in setOf("17", "18")) { "Expected -PpostgresMajor=17 or 18" }
    systemProperty("lumi.postgresMajor", postgresMajor)
    // Tests run outside NAIS (no NAIS_CLUSTER_NAME), so explicitly opt in to the
    // local-mode auth bypass — ServerEnv.requireValidLocalAuthPolicy is fail-closed.
    environment("LUMI_LOCAL_AUTH_BYPASS", "true")
    // Some tests read the Nais manifests and alert rules, so a change there must rerun them.
    inputs.dir("nais").withPropertyName("naisManifests").withPathSensitivity(PathSensitivity.RELATIVE)
    System.getProperties()
        .filterKeys { it.toString().startsWith("lumi.perf.") }
        .forEach { (key, value) -> systemProperty(key.toString(), value) }
}

tasks {
    shadowJar {
        // Shadow's transformers only see duplicates that are INCLUDEd, so
        // service descriptors (e.g. Flyway 12's SPI plugin registry) and Kotlin
        // module metadata are merged instead of silently dropped.
        filesMatching(listOf("META-INF/services/**", "META-INF/*.kotlin_module")) {
            duplicatesStrategy = DuplicatesStrategy.INCLUDE
        }
        mergeServiceFiles()

        archiveFileName.set("app.jar")
        archiveClassifier.set("")
        archiveVersion.set("")
    }
}
