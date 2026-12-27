plugins {
    alias(libs.plugins.kotlin.jvm)
    application
}

kotlin { jvmToolchain(17) }

application {
    mainClass = "tender.MainKt"
    applicationName = "tender-docket"
}

dependencies {
    implementation(project(":form-core"))
    implementation(project(":reading-core"))
    implementation(project(":docket-core"))
    implementation("org.apache.pdfbox:pdfbox:3.0.8")
    implementation("org.apache.james:apache-mime4j-dom:0.8.14")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
    testImplementation(libs.junit)
}
