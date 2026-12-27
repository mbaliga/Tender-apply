pluginManagement {
    repositories {
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositories { mavenCentral() }
    // The shared modules name their plugins and test library through this catalog.
    versionCatalogs { create("libs") { from(files("shared-libraries/gradle/libs.versions.toml")) } }
}

rootProject.name = "tender-docket"

// The plain-Kotlin modules only, taken from the submodule as they are. Including the whole shared
// build would bring the Android plugin with it, which this app has no use for.
listOf("form-core", "reading-core", "docket-core").forEach {
    include(":$it")
    project(":$it").projectDir = file("shared-libraries/$it")
}
