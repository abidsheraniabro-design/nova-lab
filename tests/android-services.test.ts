import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import android from '../electron/android-services.cjs'

const created: string[] = []
function makeTemp(prefix: string) {
  const directory = mkdtempSync(path.join(tmpdir(), prefix))
  created.push(directory)
  return directory
}

afterEach(() => {
  while (created.length) rmSync(created.pop()!, { recursive: true, force: true })
})

describe('Android SDK discovery', () => {
  it('reports missing SDK state without inventing installed components', async () => {
    const status = await android.inspectAndroidSdk({ env: { PATH: '' }, platform: 'linux' })
    expect(status.available).toBe(false)
    expect(status.sdkRoot).toBeNull()
    expect(status.platforms).toEqual([])
    expect(status.apksigner.found).toBe(false)
    expect(status.message).toMatch(/ANDROID_SDK_ROOT/)
  })

  it('reads platforms, build-tools, and tool paths from a real SDK folder layout', async () => {
    const root = makeTemp('nova-sdk-')
    mkdirSync(path.join(root, 'platforms', 'android-34'), { recursive: true })
    mkdirSync(path.join(root, 'platforms', 'android-35'), { recursive: true })
    mkdirSync(path.join(root, 'build-tools', '34.0.0'), { recursive: true })
    mkdirSync(path.join(root, 'build-tools', '35.0.0'), { recursive: true })
    mkdirSync(path.join(root, 'platform-tools'), { recursive: true })
    mkdirSync(path.join(root, 'cmdline-tools', 'latest', 'bin'), { recursive: true })
    writeFileSync(path.join(root, 'build-tools', '34.0.0', 'apksigner'), '#!/bin/sh\n')
    writeFileSync(path.join(root, 'build-tools', '35.0.0', 'apksigner'), '#!/bin/sh\n')
    writeFileSync(path.join(root, 'platform-tools', 'adb'), '#!/bin/sh\n')
    writeFileSync(path.join(root, 'cmdline-tools', 'latest', 'bin', 'sdkmanager'), '#!/bin/sh\n')

    const status = await android.inspectAndroidSdk({ env: { ANDROID_SDK_ROOT: root, PATH: '' }, platform: 'linux' })
    expect(status.available).toBe(true)
    expect(status.sdkSource).toBe('ANDROID_SDK_ROOT')
    expect(status.platforms).toEqual(['android-35', 'android-34'])
    expect(status.buildTools).toEqual(['35.0.0', '34.0.0'])
    expect(status.platformTools).toBe(true)
    expect(status.cmdlineTools).toBe(true)
    expect(status.apksigner).toMatchObject({ found: true, source: 'sdk', buildToolsVersion: '35.0.0' })
    expect(status.adb.found).toBe(true)
    expect(status.sdkmanager.found).toBe(true)
    expect(status.message).toContain('Android SDK found')
  })

  it('uses Windows wrapper names when inspecting from Windows', async () => {
    const root = makeTemp('nova-sdk-win-')
    mkdirSync(path.join(root, 'build-tools', '35.0.0'), { recursive: true })
    mkdirSync(path.join(root, 'platform-tools'), { recursive: true })
    writeFileSync(path.join(root, 'build-tools', '35.0.0', 'apksigner.bat'), '@echo off\r\n')
    writeFileSync(path.join(root, 'platform-tools', 'adb.exe'), 'MZ')
    const status = await android.inspectAndroidSdk({ env: { ANDROID_HOME: root, PATH: '' }, platform: 'win32' })
    expect(status.sdkSource).toBe('ANDROID_HOME')
    expect(status.apksigner.path).toMatch(/apksigner\.bat$/)
    expect(status.adb.path).toMatch(/adb\.exe$/)
  })
})

describe('Android signing helpers', () => {
  it('validates signing input and reuses the keystore password when key password is blank', () => {
    const request = android.validateSigningInput({ apkPath: 'app-release.apk', keystorePath: 'release.jks', alias: 'upload', storePassword: 'secret value' })
    expect(request).toEqual({ apkPath: 'app-release.apk', keystorePath: 'release.jks', alias: 'upload', storePassword: 'secret value', keyPassword: 'secret value' })
    expect(android.validateSigningInput({ apkPath: 'a.apk', keystorePath: 'release.keystore', alias: 'key_1', storePassword: 's', keyPassword: 'k' }).keyPassword).toBe('k')
    expect(() => android.validateSigningInput({ apkPath: 'a.apk', keystorePath: 'release.txt', alias: 'upload', storePassword: 's' })).toThrow(/\.jks/)
    expect(() => android.validateSigningInput({ apkPath: 'a.apk', keystorePath: 'release.jks', alias: 'bad alias', storePassword: 's' })).toThrow(/alias/)
    expect(() => android.validateSigningInput({ apkPath: 'a.apk', keystorePath: 'release.jks', alias: 'upload', storePassword: '' })).toThrow(/keystore password/)
  })

  it('passes passwords only through environment variable references, never as argv', () => {
    const args = android.apksignerSignArgs({ keystorePath: 'C:\\keys\\release.jks', alias: 'upload', outputPath: 'C:\\app\\app-release-signed.apk', inputPath: 'C:\\app\\app-release.apk' })
    expect(args).toContain('env:NOVA_LAB_KS_PASS')
    expect(args).toContain('env:NOVA_LAB_KEY_PASS')
    expect(args.join(' ')).not.toContain('secret')
    expect(android.signingEnvironment({ storePassword: 'store-secret', keyPassword: 'key-secret' })).toEqual({ NOVA_LAB_KS_PASS: 'store-secret', NOVA_LAB_KEY_PASS: 'key-secret' })
  })

  it('scrubs supplied secrets from captured signing output without rewriting unrelated text', () => {
    const text = android.scrubSecrets('error: store s3cr3t! and key s3cr3t were rejected by s3cr3t!', ['s3cr3t', 's3cr3t!'])
    expect(text).toBe('error: store [REDACTED] and key [REDACTED] were rejected by [REDACTED]')
  })

  it('derives signed output paths without overwriting the source APK', () => {
    expect(android.signedApkPath(path.join('app', 'app-release.apk'))).toBe(path.join('app', 'app-release-signed.apk'))
    expect(android.signedApkPath(path.join('app', 'app-release-signed.apk'))).toBe(path.join('app', 'app-release-signed-2.apk'))
  })

  it('wraps Windows batch wrappers in cmd.exe without enabling a shell on other platforms', () => {
    const posix = android.commandSpec('/sdk/apksigner', ['verify', 'x.apk'], 'linux')
    expect(posix).toEqual({ command: '/sdk/apksigner', args: ['verify', 'x.apk'] })
    const windows = android.commandSpec('C:\\sdk\\apksigner.bat', ['sign', '--out', 'C:\\my app\\out.apk'], 'win32', 'cmd.exe')
    expect(windows.command).toBe('cmd.exe')
    expect(windows.args.slice(0, 4)).toEqual(['/d', '/s', '/v:off', '/c'])
    expect(windows.args[4]).toBe('call C:\\sdk\\apksigner.bat sign --out "C:\\my app\\out.apk"')
  })

  it('rejects Windows batch arguments that cmd.exe would expand or split', () => {
    expect(() => android.commandSpec('C:\\sdk\\apksigner.bat', ['sign', 'C:\\app\\%NOVA_LAB_KS_PASS%.apk'], 'win32')).toThrow(/%/)
    expect(() => android.commandSpec('C:\\sdk\\apksigner.bat', ['sign', 'C:\\app\\a.bat" & calc'], 'win32')).toThrow(/cannot be passed/)
  })

  it('parses apksigner verification output including schemes and signer certificate digests', () => {
    const digest = 'a'.repeat(64)
    const output = `Verifies\nVerified using v1 scheme (JAR signing): true\nVerified using v2 scheme (APK Signature Scheme v2): true\nVerified using v3 scheme (APK Signature Scheme v3): false\nVerified using v4 scheme (APK Signature Scheme v4): false\nNumber of signers: 1\nSigner #1 certificate DN: CN=NOVA Release, O=NOVA\nSigner #1 certificate SHA-256 digest: ${digest}\nSigner #1 key algorithm: RSA\nSigner #1 key size (bits): 2048\n`
    expect(android.parseApksignerVerify(output)).toEqual({
      verified: true,
      schemes: { v1: true, v2: true, v3: false, v4: false },
      signers: [{ dn: 'CN=NOVA Release, O=NOVA', sha256: digest, keyAlgorithm: 'RSA', keySize: 2048 }],
    })
    expect(android.parseApksignerVerify('DOES NOT VERIFY\nERROR: Missing META-INF/MANIFEST.MF')).toEqual({
      verified: false,
      schemes: { v1: null, v2: null, v3: null, v4: null },
      signers: [],
    })
  })
})
