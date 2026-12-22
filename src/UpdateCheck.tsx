import { useState } from 'react'
import { ArrowUpRight, CheckCircle2, Download, ExternalLink, LoaderCircle, RefreshCw, ShieldAlert } from 'lucide-react'
import './UpdateCheck.css'

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) return 'size unknown'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

function versionLabel(value: string | null | undefined) {
  if (!value) return '—'
  return /^v/i.test(value) ? value : `v${value}`
}

function plainError(error: unknown) {
  if (error instanceof Error) return error.message
  return String(error)
}

export function UpdateCheck({ result, busy, onCheck, notify }: {
  result: NovaUpdateResult | null
  busy: boolean
  onCheck: () => void
  notify?: (message: string) => void
}) {
  const [openError, setOpenError] = useState('')

  async function openRelease(url?: string) {
    setOpenError('')
    try {
      await window.nova.update.openRelease(url)
    } catch (error) {
      const message = `Could not open the release page: ${plainError(error)}`
      setOpenError(message)
      notify?.(message)
    }
  }

  const currentVersion = result?.currentVersion || ''
  const latestVersion = result?.latestVersion || null
  const checkedLabel = result?.checkedAt ? new Date(result.checkedAt).toLocaleString() : 'not yet'
  const assets = result?.assets || []

  return <div className="page-wrap update-page">
    <header className="update-header">
      <div>
        <div className="eyebrow"><span className="eyebrow-line" /> UPDATES</div>
        <h1>Update check</h1>
        <p>NOVA LAB checks public GitHub Releases and opens the release page in your browser. It never downloads or installs updates silently.</p>
      </div>
      <div className="update-version">
        <span>Current version</span>
        <b>{currentVersion ? versionLabel(currentVersion) : busy ? 'Checking…' : 'Unknown'}</b>
      </div>
    </header>

    <section className="update-panel">
      <div className="update-panel-head">
        <div>
          <b>GitHub Releases</b>
          <small>{result ? `${result.cached ? 'Cached result from the last 24 hours' : 'Fresh result'} · checked ${checkedLabel}` : busy ? 'Checking GitHub Releases…' : 'No check has run yet.'}</small>
        </div>
        <button className="primary-btn update-check-btn" onClick={onCheck} disabled={busy}>
          {busy ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />}
          {busy ? 'Checking…' : 'Check for updates'}
        </button>
      </div>

      {!result && !busy && <div className="update-result neutral">
        <p>Click <b>Check for updates</b> to ask GitHub Releases for the latest published version.</p>
      </div>}

      {result?.status === 'update-available' && <div className="update-result available">
        <div className="update-result-head">
          <span className="update-pill">Update available</span>
          <b>{versionLabel(latestVersion)}</b>
        </div>
        <p>Version {versionLabel(latestVersion)} is available. You have {versionLabel(currentVersion)} installed.</p>
        <p className="update-manual-note"><ShieldAlert size={14} /> Manual download — this app does not auto-install updates.</p>
        <div className="update-actions">
          <button className="primary-btn" onClick={() => void openRelease(result.releaseUrl || undefined)}>
            <Download size={15} /> Open download page
          </button>
          <button className="update-link" onClick={() => void openRelease(result.releaseUrl || undefined)}>
            Release notes <ArrowUpRight size={13} />
          </button>
        </div>
        {assets.length > 0 && <ul className="update-assets">
          {assets.map(asset => <li key={asset.name}><span>{asset.name}</span><small>{formatBytes(asset.size)}</small></li>)}
        </ul>}
        <small className="update-footnote">Download the installer or portable EXE manually from GitHub Releases, then verify it against SHA256SUMS.txt. No code-signing certificate is configured yet, so Windows may show an unknown publisher warning.</small>
      </div>}

      {result?.status === 'up-to-date' && <div className="update-result ok">
        <div className="update-result-head">
          <CheckCircle2 size={17} />
          <b>You're up to date</b>
        </div>
        <p>{versionLabel(currentVersion)} is the latest published GitHub release.</p>
        <small className="update-footnote">Successful results are cached for 24 hours. The automatic start check and this panel never install anything.</small>
      </div>}

      {result?.status === 'error' && <div className="update-result error">
        <div className="update-result-head">
          <ShieldAlert size={17} />
          <b>Couldn't check for updates</b>
        </div>
        <p>{result.error || 'The GitHub Releases API could not be reached.'}</p>
        <p>This does not block the rest of NOVA LAB. You can still open the releases page in your browser.</p>
        <div className="update-actions">
          <button className="secondary-btn" onClick={() => void openRelease()}>
            <ExternalLink size={14} /> View releases
          </button>
        </div>
      </div>}

      {openError && <p className="update-open-error">{openError}</p>}
    </section>

    <section className="update-notes">
      <article>
        <b>What the check sends</b>
        <p>One unauthenticated GET request to <code>api.github.com/repos/abidsheraniabro-design/nova-lab/releases/latest</code> with a short timeout. No account, token, cookies, or analytics.</p>
      </article>
      <article>
        <b>When it runs</b>
        <p>Once at startup and only when you press <b>Check for updates</b>. Successful results are cached for 24 hours (the last result is stored locally), errors are not cached, and nothing is retried in the background.</p>
      </article>
      <article>
        <b>How updates install</b>
        <p>They don't happen automatically. NOVA LAB opens the allowlisted GitHub Releases page in your default browser so you download and run the installer yourself.</p>
      </article>
    </section>
  </div>
}
