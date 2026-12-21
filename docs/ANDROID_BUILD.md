# Android device and APK workflow

Install Android Platform Tools and set `ANDROID_SDK_ROOT` or `ANDROID_HOME`, or make `adb` available on PATH. NOVA LAB detects devices using `adb devices -l`; the first connection requires Android USB debugging and authorizing the computer. Wi-Fi TCP connect is supported for an address entered by the user after Android has enabled wireless debugging or adb TCP mode. The Android wireless pairing-code flow is not implemented.

The device view queries selected `getprop`, `wm size`, and `df` values for an authorized device. It can show recent logcat output, install a chosen APK with `adb install -r`, restart the ADB server, and uninstall a package after confirmation. Screenshot capture and application launch UI are not included.

APK Builder requires an Android/React Native project with a Gradle wrapper at the project root or in `android/`. It runs `assembleDebug` or `assembleRelease` after native command approval. A success result requires Gradle exit code 0 and a file under the conventional module APK outputs with a ZIP header. This is basic file validation, not a full APK signature or package metadata check. Builds and outputs are stored in local history.

The project must already have a suitable JDK, Android SDK/platform/build tools and Gradle configuration. NOVA LAB does not install these tools or generate signing credentials. Release builds rely on project-owned signing configuration; do not commit keystores or secrets. EAS cloud builds, signing UI, build cancellation/progress streaming, and automatic install after build are not included.

Official references: [ADB](https://developer.android.com/tools/adb), [Gradle command-line APK builds](https://developer.android.com/build/building-cmdline).
