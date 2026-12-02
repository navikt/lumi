import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    kotlin("jvm")
    kotlin("plugin.serialization")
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
        languageVersion.set(JavaLanguageVersion.of(21))
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_21)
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
