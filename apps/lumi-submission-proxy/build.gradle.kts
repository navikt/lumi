import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.shadow)
    application
}

group = "no.nav.lumi"
version = "1.0.0"

application {
    mainClass.set("no.nav.lumi.proxy.ApplicationKt")
}

repositories {
    mavenCentral()
}

dependencies {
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

    implementationWithKtorVersionCheck(
        dependencyNotation = libs.netty.bom.get().toString(),
        expectedKtorVersion = "3.6.1",
    )

    // Ktor Server (minimal)
    implementation(libs.ktor.server.core)
    implementation(libs.ktor.server.netty)
    implementation(libs.ktor.server.content.negotiation)
    implementation(libs.ktor.server.call.logging)
    implementation(libs.ktor.server.status.pages)

    // Ktor Client (forwarding to lumi-api)
    implementation(libs.ktor.client.core)
    implementation(libs.ktor.client.cio)
    implementation(libs.ktor.client.content.negotiation)

    // Serialization
    implementation(libs.ktor.serialization.kotlinx.json)

    // Logging
    implementation(libs.logback.classic)
    implementation(libs.logstash.logback.encoder)

    testImplementation(kotlin("test"))
    testImplementation(libs.ktor.server.test.host)
    testImplementation(libs.ktor.client.mock)
}

fun DependencyHandler.implementationWithKtorVersionCheck(
    dependencyNotation: String,
    expectedKtorVersion: String,
) {
    val ktorVersion = libs.versions.ktor.get()
    check(ktorVersion == expectedKtorVersion) {
        "Review $dependencyNotation before changing Ktor from $expectedKtorVersion to $ktorVersion"
    }
    implementation(platform(dependencyNotation))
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

tasks {
    test {
        useJUnitPlatform()
    }

    shadowJar {
        // Shadow's transformers only see duplicates that are INCLUDEd: service
        // descriptors and Kotlin module metadata must be merged, not dropped.
        filesMatching(listOf("META-INF/services/**", "META-INF/*.kotlin_module")) {
            duplicatesStrategy = DuplicatesStrategy.INCLUDE
        }
        mergeServiceFiles()
        archiveFileName.set("app.jar")
        archiveClassifier.set("")
        archiveVersion.set("")
    }
}
