import { useEffect, useState } from 'react'
import { BadgeCheck, FolderOpen, LoaderCircle, RefreshCw, ShieldCheck } from 'lucide-react'

type BuildRow = { id: string; variant: string; status: string; command: string; outputPath: string | null; output: string; durationMs: number | null; createdAt: string }

function schemeLabel(value: boolean | null | undefined) {
  return value === null || value === undefined ? 'n/a' : value ? 'yes' : 'no'
}

export function AndroidSdkSigning({ project, builds, notify }: { project: NovaProject | null; builds: BuildRow[]; notify: (message: string) => void }) {
  const projectId = project?.id || ''
  const [sdk, setSdk] = useState<NovaAndroidSdkStatus | null>(null)
  const [sdkBusy, setSdkBusy] = useState(false)
  const [keystorePath, setKeystorePath] = useState('')
  const [alias, setAlias] = useState('')
  const [storePassword, setStorePassword] = useState('')
  const [keyPassword, setKeyPassword] = useState('')
  const [apkPath, setApkPath] = useState('')
  const [signBusy, setSignBusy] = useState(false)
  const [verifyBusy, setVerifyBusy] = useState(false)
  const [output, setOutput] = useState('')
  const [signResult, setSignResult] = useState<NovaApkSignResult | null>(null)
  const [verification, setVerification] = useState<NovaApkVerification | null>(null)
  const [history, setHistory] = useState<NovaSigningHistoryEntry[]>([])

  useEffect(() => {
    if (!projectId) return
    let active = true
    void Promise.resolve().then(() => window.nova.phase4.android.sdkStatus()).then(status => { if (active) setSdk(status) }).catch(error => { if (active) notify(String(error)) })
    void Promise.resolve().then(() => window.nova.phase4.android.signingHistory(projectId)).then(list => { if (active) setHistory(list) }).catch(() => {})
    return () => { active = false }
  }, [projectId, notify])

  async function refreshSdk() {
    setSdkBusy(true)
    try {
      setSdk(await window.nova.phase4.android.sdkStatus())
    } catch (error) {
      notify(String(error))
    } finally {
      setSdkBusy(false)
    }
  }

  async function chooseKeystore() {
    try {
      const file = await window.nova.phase4.android.chooseKeystore()
      if (file) setKeystorePath(file)
    } catch (error) {
      notify(String(error))
    }
  }

  async function verifyApk() {
    if (!project || !apkPath.trim()) return
    setVerifyBusy(true)
    setVerification(null)
    try {
      const result = await window.nova.phase4.android.verifyApk({ projectId: project.id, apkPath: apkPath.trim() })
      setVerification(result)
      setOutput(result.message)
    } catch (error) {
      notify(String(error))
    } finally {
      setVerifyBusy(false)
    }
  }

  async function signApk() {
    if (!project) return
    setSignBusy(true)
    setSignResult(null)
    setVerification(null)
    try {
      const result = await window.nova.phase4.android.signApk({ projectId: project.id, apkPath: apkPath.trim(), keystorePath: keystorePath.trim(), alias: alias.trim(), storePassword, keyPassword })
      setStorePassword('')
      setKeyPassword('')
      if (result.cancelled) {
        setOutput('')
        notify('Signing cancelled — no APK was changed.')
        return
      }
      setSignResult(result)
      setVerification(result.verify ? { available: true, verified: result.verify.verified, schemes: result.verify.schemes, signers: result.verify.signers, apkPath: result.signedPath || '', message: result.verify.verified ? 'Signed APK signature verified by apksigner.' : 'Signing did not produce a verified APK.' } : null)
      setOutput(result.output ? `${result.completed ? `Signed output: ${result.signedPath || ''}\n` : ''}${result.output}`.trim() : (result.completed ? `Signed output: ${result.signedPath || ''}` : 'Signing failed without output.'))
      setHistory(await window.nova.phase4.android.signingHistory(project.id))
      notify(result.completed ? `Signed APK: ${result.signedPath}` : 'Signing failed. Review the signing output.')
    } catch (error) {
      setStorePassword('')
      setKeyPassword('')
      setOutput(String(error))
      notify(`Signing failed: ${String(error)}`)
    } finally {
      setSignBusy(false)
    }
  }

  return <div className="p4-card">
    <div className="p4-panel-title"><ShieldCheck size={15}/> ANDROID SDK & RELEASE SIGNING</div>
    <p>SDK components are read from ANDROID_SDK_ROOT / ANDROID_HOME and the local filesystem. Signing runs <code>apksigner</code> after a native approval dialog; passwords pass only through child-process environment variables and are never stored or logged.</p>
    <div className="p4-sdk-summary">
      {sdk ? <>
        <div className="p4-sdk-head"><b>{sdk.available ? 'Android SDK detected' : 'Android SDK not ready'}</b><small>{sdk.sdkRoot ? `${sdk.sdkRoot}${sdk.sdkSource ? ` · ${sdk.sdkSource}` : ''}` : 'No SDK folder configured'}</small></div>
        <small>{sdk.message}</small>
        <div className="p4-chip-row">
          <span className={sdk.apksigner.found ? 'p4-chip ready' : 'p4-chip missing'}>apksigner {sdk.apksigner.found ? (sdk.apksigner.buildToolsVersion || sdk.apksigner.source || 'found') : 'missing'}</span>
          <span className={sdk.keytool.found ? 'p4-chip ready' : 'p4-chip missing'}>keytool {sdk.keytool.found ? 'found' : 'missing'}</span>
          <span className={sdk.adb.found ? 'p4-chip ready' : 'p4-chip missing'}>adb {sdk.adb.found ? 'found' : 'missing'}</span>
          <span className={sdk.platforms.length ? 'p4-chip ready' : 'p4-chip missing'}>platforms {sdk.platforms.join(', ') || 'none'}</span>
          <span className={sdk.buildTools.length ? 'p4-chip ready' : 'p4-chip missing'}>build-tools {sdk.buildTools.join(', ') || 'none'}</span>
        </div>
      </> : <div className="p4-empty small">Checking the local Android SDK…</div>}
    </div>
    <button className="secondary-btn p4-inline-action" onClick={() => void refreshSdk()} disabled={sdkBusy}><RefreshCw size={13} className={sdkBusy ? 'spin' : ''}/> Refresh SDK</button>
    <div className="p4-form-grid">
      <label>Keystore file (.jks, .keystore, .p12)
        <div className="p4-input-row">
          <input value={keystorePath} onChange={event => setKeystorePath(event.target.value)} placeholder="release.jks" spellCheck={false}/>
          <button className="secondary-btn" onClick={() => void chooseKeystore()}><FolderOpen size={13}/> Browse</button>
        </div>
      </label>
      <label>Key alias<input value={alias} onChange={event => setAlias(event.target.value)} placeholder="upload" spellCheck={false}/></label>
      <label>Keystore password<input type="password" autoComplete="off" value={storePassword} onChange={event => setStorePassword(event.target.value)} placeholder="Session only"/></label>
      <label>Key password (optional)<input type="password" autoComplete="off" value={keyPassword} onChange={event => setKeyPassword(event.target.value)} placeholder="Blank reuses keystore password"/></label>
    </div>
    <label>APK to sign<input value={apkPath} onChange={event => setApkPath(event.target.value)} placeholder="app/build/outputs/apk/release/app-release.apk or an absolute path inside this project" spellCheck={false}/></label>
    <div className="inline-controls">
      <select value="" onChange={event => { if (event.target.value) setApkPath(event.target.value) }} aria-label="Choose APK from build history">
        <option value="">Choose from build history…</option>
        {builds.filter(item => item.outputPath).map(item => <option key={item.id} value={item.outputPath || ''}>{item.variant} · {item.status} · {new Date(item.createdAt).toLocaleString()}</option>)}
      </select>
    </div>
    <div className="inline-controls">
      <button className="primary-btn" disabled={!project || signBusy || !keystorePath.trim() || !alias.trim() || !storePassword || !apkPath.trim()} onClick={() => void signApk()}>{signBusy ? <LoaderCircle size={14} className="spin"/> : <ShieldCheck size={14}/>} Sign APK</button>
      <button className="secondary-btn" disabled={!project || verifyBusy || !apkPath.trim()} onClick={() => void verifyApk()}>{verifyBusy ? <LoaderCircle size={13} className="spin"/> : <BadgeCheck size={13}/>} Verify signature</button>
    </div>
    {signResult && !signResult.cancelled && <p className={signResult.completed ? 'p4-sign-result ok' : 'p4-sign-result fail'}>{signResult.completed ? 'Signed' : 'Signing failed'} · {signResult.signedPath || 'no output'}{signResult.durationMs != null ? ` · ${(signResult.durationMs / 1000).toFixed(1)}s` : ''}</p>}
    {verification && <div className={verification.verified ? 'p4-verify ok' : 'p4-verify fail'}>
      <b>{verification.verified ? 'APK signature verified' : 'APK signature not verified'}</b>
      <small>{verification.message}</small>
      {verification.schemes && <small>Schemes · v1 {schemeLabel(verification.schemes.v1)} · v2 {schemeLabel(verification.schemes.v2)} · v3 {schemeLabel(verification.schemes.v3)} · v4 {schemeLabel(verification.schemes.v4)}</small>}
      {verification.signers.map((signer, index) => <small key={`${signer.dn}-${index}`}>Signer: {signer.dn}{signer.sha256 ? ` · SHA-256 ${signer.sha256}` : ''}{signer.keyAlgorithm ? ` · ${signer.keyAlgorithm}${signer.keySize ? ` ${signer.keySize}` : ''}` : ''}</small>)}
    </div>}
    <pre className="phase4-console">{output || 'Signing and verification output will appear here.'}</pre>
    {history.length > 0 && <div className="p4-history-list">
      <div className="p4-subtitle">SIGNING HISTORY</div>
      {history.map(item => {
        const signed = item.signedApk
        return <article className="p4-history" key={item.id}>
          <b>{item.alias} · {item.status}{item.verified ? ' · verified' : ''}</b>
          <small>{new Date(item.createdAt).toLocaleString()} · {item.sourceApk}{item.durationMs != null ? ` · ${(item.durationMs / 1000).toFixed(1)}s` : ''}</small>
          {signed && project && <button onClick={() => void window.nova.phase4.android.openOutput(project.id, signed)}>Show signed APK</button>}
        </article>
      })}
    </div>}
  </div>
}
