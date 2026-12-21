# Android device, SDK, signing, and APK workflow

Install Android Platform Tools and set `ANDROID_SDK_ROOT` or `ANDROID_HOME`, or make `adb` available on PATH. NOVA LAB detects devices using `adb devices -l`; the first connection requires Android USB debugging and authorizing the computer. Wi-Fi TCP connect is supported for an address entered by the user after Android has enabled wireless debugging or adb TCP mode. The Android wireless pairing-code flow is not implemented.

The device view queries selected `getprop`, `wm size`, and `df` values for an authorized device. It can show recent logcat output, install a chosen APK with `adb install -r`, restart the ADB server, and uninstall a package after confirmation. Screenshot capture and application launch UI are not included.

APK Builder requires an Android/React Native project with a Gradle wrapper at the project root or in `android/`. It runs `assembleDebug` or `assembleRelease` after native command approval. A success result requires Gradle exit code 0 and a file under the conventional module APK outputs with a ZIP header. Builds and outputs are stored in local history.

## SDK status

The **Android SDK & Release Signing** card reports what is present on the machine without installing anything:

- `ANDROID_SDK_ROOT` / `ANDROID_HOME` (or an SDK root inferred from a `platform-tools` entry on `PATH`).
- Installed platform folders under `platforms/` and build-tools versions under `build-tools/` (sorted newest first).
- `apksigner` from the newest installed build-tools folder, then `PATH`.
- `adb` from `platform-tools/` or `PATH`, `keytool` from `JAVA_HOME/bin` or `PATH`, and `sdkmanager` from `cmdline-tools/latest`, another installed `cmdline-tools` version, or `PATH`.

On Windows, wrapper names such as `apksigner.bat` and `adb.exe` are used. When a tool is missing, the panel says so; install the Android SDK Build-Tools/platform-tools and JDK through your normal Android tooling.

## APK signature verification

Choose an APK inside the selected project folder (or use the APK path from a build history entry) and click **Verify signature**. This is read-only: NOVA LAB runs

```sh
apksigner verify --verbose --print-certs <project.apk>
```

and reports whether the APK verifies, which v1–v4 schemes are present, and each signer's certificate DN, SHA-256 digest, key algorithm, and key size. Only `.apk` files with a ZIP/APK header that resolve inside the project are accepted.

## Release signing with an existing keystore

NOVA LAB does **not** create or manage keystores. Create a keystore yourself with standard Java tooling, for example:

```sh
keytool -genkeypair -v -keystore release.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

Keep the keystore and passwords outside source control.

In the signing card:

1. Pick an existing keystore file (`.jks`, `.keystore`, `.p12`, `.pfx`, or `.bks`); type a path or use **Browse**. The file must exist and be between 1 byte and 5 MB.
2. Enter the key alias (`[A-Za-z0-9][A-Za-z0-9._-]{0,119}`).
3. Enter the keystore password. The key password is optional; leaving it blank reuses the keystore password.
4. Select an APK inside the project and click **Sign APK**.
5. Review the native approval dialog. It shows the effective command, working directory, output path, and states that passwords are supplied only through environment variables. Cancel is the default.
6. On approval, NOVA LAB backs up an existing signed output if present and runs:

   ```sh
   apksigner sign --ks <keystore> --ks-key-alias <alias> \
     --ks-pass env:NOVA_LAB_KS_PASS --key-pass env:NOVA_LAB_KEY_PASS \
     --out <name>-signed.apk <name>.apk
   ```

   The two password environment variables exist only in the child process environment. They are never shown in argv, never stored in SQLite or logs, and are scrubbed from captured output. After approval the password fields are cleared.
7. Success requires `apksigner` exit code 0, that the output exists with a ZIP/APK header, and that `apksigner verify --verbose --print-certs` confirms the signature. Output is written next to the source APK as `<name>-signed.apk`; signing a file already ending in `-signed` produces `<name>-signed-2.apk`.
8. Signing attempts are recorded in `android_signing_history` with source APK, signed APK (when completed), alias, keystore file name, status, scrubbed command/output, verification flag, certificate SHA-256, and duration. The **Show signed APK** action reveals completed outputs in the folder.

Each signing attempt, including failed/cancelled runs, never records passwords. Windows `.bat`/`.cmd` wrappers run via `cmd.exe /d /s /v:off /c call ...` because `spawn` is used with `shell:false`; signing paths containing `%`, quotes, or control characters are rejected so cmd cannot expand environment secrets into the command line.

## Project requirements and limits

The project must already have a suitable JDK, Android SDK/platform/build tools, and Gradle configuration. NOVA LAB does not install these tools or generate signing credentials. Gradle release builds still rely on project-owned signing configuration; the standalone signer can sign any project-contained APK after a build.

EAS cloud builds, automatic SDK/signing-key manager, signing-config injection into Gradle, build cancellation/progress streaming, and automatic install after build are not included. Actual signing with a real Android SDK and keystore, and Windows Electron GUI click-through, were not available in the build environment and require user-side verification.

Official references: [ADB](https://developer.android.com/tools/adb), [apksigner](https://developer.android.com/tools/apksigner), [Gradle command-line APK builds](https://developer.android.com/build/building-cmdline), [sign your app](https://developer.android.com/studio/publish/app-signing).
