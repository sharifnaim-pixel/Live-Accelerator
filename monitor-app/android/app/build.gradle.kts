import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// The signing key stays outside the repo. android/key.properties (ignored by git) or these environment variables:
// TAQAT_KEYSTORE, TAQAT_KEYSTORE_PASSWORD, TAQAT_KEY_ALIAS. See README.md, "التوقيع".
val signing = Properties().apply {
    val f = rootProject.file("key.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
fun signingValue(key: String, env: String): String? = signing.getProperty(key) ?: System.getenv(env)
val keystore = signingValue("storeFile", "TAQAT_KEYSTORE")

android {
    namespace = "com.taqat.monitor"
    compileSdk = 37   // androidx.core, used by the notification plugins, needs it
    ndkVersion = flutter.ndkVersion

    compileOptions {
        isCoreLibraryDesugaringEnabled = true   // flutter_local_notifications needs it
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // Must match the app registered in Firebase (docs/MONITOR.md) and PACKAGE in deploy/control/push.js
        applicationId = "com.taqat.monitor"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (keystore != null) create("release") {
            storeFile = file(keystore)
            storePassword = signingValue("storePassword", "TAQAT_KEYSTORE_PASSWORD")
            keyAlias = signingValue("keyAlias", "TAQAT_KEY_ALIAS")
            keyPassword = signingValue("keyPassword", "TAQAT_KEYSTORE_PASSWORD")
        }
    }

    buildTypes {
        release {
            // without the key: a debug signature, good for trying only (it cannot update an installed release)
            signingConfig = signingConfigs.getByName(if (keystore != null) "release" else "debug")
            isMinifyEnabled = false
            isShrinkResources = false
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

// Plugins bring x86_64 pieces along, but the release APK holds no engine for it (--target-platform in README.md): with
// them such a device would install the app and crash, without them it says "not compatible".
androidComponents {
    onVariants(selector().withBuildType("release")) { it.packaging.jniLibs.excludes.add("lib/x86_64/**") }
}

flutter {
    source = "../.."
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
    // MonitorApp.kt sets Firebase up itself (same version as the firebase_core plugin uses)
    implementation(platform("com.google.firebase:firebase-bom:35.3.0"))
    implementation("com.google.firebase:firebase-common")
}
