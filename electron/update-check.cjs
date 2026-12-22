const DEFAULT_REPO = 'abidsheraniabro-design/nova-lab'
const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const DEFAULT_TIMEOUT_MS = 8_000
const MAX_VERSION_LENGTH = 128
const MAX_ASSETS = 50
const MAX_ERROR_LENGTH = 240
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/
const SEMVER_PATTERN = /^[vV]?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/

const RELEASES_PAGE_URL = `https://github.com/${DEFAULT_REPO}/releases`
const RELEASES_PREFIX = `/abidsheraniabro-design/nova-lab/releases`
const ALLOWED_HOST = 'github.com'

let cache = null
let inFlight = null

function parseVersion(raw) {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (!text || text.length > MAX_VERSION_LENGTH) return null
  const match = SEMVER_PATTERN.exec(text)
  if (!match) return null
  const prerelease = match[4] ? match[4].split('.') : []
  if (prerelease.some(part => !part || part.length > 64)) return null
  const normalized = `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}${match[4] ? `-${match[4]}` : ''}${match[5] ? `+${match[5]}` : ''}`
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease,
    normalized,
  }
}

function comparePrereleaseIdentifiers(left, right) {
  const leftNumeric = /^\d+$/.test(left)
  const rightNumeric = /^\d+$/.test(right)
  if (leftNumeric && rightNumeric) return Number(left) === Number(right) ? 0 : Number(left) < Number(right) ? -1 : 1
  if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1
  return left === right ? 0 : left < right ? -1 : 1
}

function comparePrerelease(left, right) {
  if (!left.length && !right.length) return 0
  if (!left.length) return 1
  if (!right.length) return -1
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    if (left[index] === undefined) return -1
    if (right[index] === undefined) return 1
    const order = comparePrereleaseIdentifiers(left[index], right[index])
    if (order !== 0) return order
  }
  return 0
}

/**
 * Standard semver precedence. A prerelease is lower than its matching stable
 * version. NOVA LAB layers an extra product rule on top in `isNewerRelease`:
 * a prerelease release is never offered to a stable install.
 */
function compareVersions(left, right) {
  const a = typeof left === 'string' ? parseVersion(left) : left
  const b = typeof right === 'string' ? parseVersion(right) : right
  if (!a || !b) return null
  for (const key of ['major', 'minor', 'patch']) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1
  }
  return comparePrerelease(a.prerelease, b.prerelease)
}

function isNewerRelease(currentVersion, latestVersion) {
  const current = typeof currentVersion === 'string' ? parseVersion(currentVersion) : currentVersion
  const latest = typeof latestVersion === 'string' ? parseVersion(latestVersion) : latestVersion
  if (!current || !latest) return null
  // Product rule: never offer a prerelease to a stable install, even when the
  // prerelease has a higher numeric core (for example 0.6.0-beta.1 vs 0.5.2).
  // Prerelease tags are offered only when the current version is also a prerelease,
  // and then ordinary semver precedence applies.
  if (latest.prerelease.length > 0 && current.prerelease.length === 0) return false
  return compareVersions(latest, current) === 1
}

function isAllowedReleaseUrl(url) {
  if (typeof url !== 'string' || url.length === 0 || url.length > 2048) return false
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:') return false
  if (parsed.hostname !== ALLOWED_HOST) return false
  if (parsed.port || parsed.username || parsed.password) return false
  return parsed.pathname === RELEASES_PREFIX || parsed.pathname.startsWith(`${RELEASES_PREFIX}/`)
}

function resolveOpenReleaseUrl(url) {
  const target = url === undefined || url === null || url === '' ? RELEASES_PAGE_URL : url
  if (!isAllowedReleaseUrl(target)) {
    throw new Error('Refusing to open a URL outside the NOVA LAB GitHub Releases page.')
  }
  return target
}

function releaseUrlForTag(repo, tagName) {
  return `https://github.com/${repo}/releases/tag/${encodeURIComponent(tagName)}`
}

function sanitizeAssets(rawAssets) {
  if (!Array.isArray(rawAssets)) return []
  const assets = []
  for (const asset of rawAssets.slice(0, MAX_ASSETS)) {
    if (!asset || typeof asset !== 'object') continue
    if (typeof asset.name !== 'string' || !asset.name.trim()) continue
    if (!Number.isFinite(asset.size) || asset.size < 0) continue
    if (typeof asset.browser_download_url !== 'string' || !asset.browser_download_url.startsWith('https://')) continue
    assets.push({
      name: asset.name.trim().slice(0, 160),
      size: Math.floor(asset.size),
      url: asset.browser_download_url.slice(0, 2048),
    })
  }
  return assets
}

function truncateError(error) {
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error || 'Unknown error')
  const compact = message.replace(/\s+/g, ' ').trim()
  return compact.length > MAX_ERROR_LENGTH ? `${compact.slice(0, MAX_ERROR_LENGTH - 1)}…` : compact
}

function baseResult(currentVersion) {
  return {
    status: 'error',
    currentVersion: String(currentVersion || ''),
    latestVersion: null,
    releaseUrl: null,
    publishedAt: null,
    releaseName: null,
    assets: [],
    checkedAt: new Date().toISOString(),
    cached: false,
  }
}

function errorResult(currentVersion, message, now) {
  const result = baseResult(currentVersion)
  result.error = message
  result.checkedAt = new Date(now()).toISOString()
  return result
}

function resetUpdateCheckCache() {
  cache = null
  inFlight = null
}

/**
 * Check GitHub Releases for a newer NOVA LAB version.
 *
 * - No credentials, tokens, cookies, or analytics are sent.
 * - Never throws: network, HTTP, parse, and validation failures return
 *   `{ status: 'error', error }`.
 * - Successful results are cached in memory for 24 hours. Errors are not
 *   cached so a later manual retry can succeed.
 */
async function checkForUpdate(options = {}) {
  const {
    currentVersion,
    repo = DEFAULT_REPO,
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    force = false,
    now = Date.now,
  } = options || {}

  const clock = typeof now === 'function' ? now : Date.now
  try {
    if (typeof currentVersion !== 'string' || !parseVersion(currentVersion)) {
      return errorResult(currentVersion, 'Current app version is not valid semver.', clock)
    }
    if (typeof repo !== 'string' || !REPO_PATTERN.test(repo)) {
      return errorResult(currentVersion, 'Update repository name is invalid.', clock)
    }
    const key = `${repo}@${currentVersion}`
    if (!force && cache && cache.key === key && clock() - cache.at < CACHE_TTL_MS) {
      return { ...cache.result, cached: true }
    }
    if (inFlight && inFlight.key === key) return inFlight.promise
    if (typeof fetchImpl !== 'function') {
      return errorResult(currentVersion, 'No HTTP fetch implementation is available for update checks.', clock)
    }

    const attempt = (async () => {
      const controller = new AbortController()
      let timeoutId
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
          controller.abort()
          const timeoutError = new Error(`GitHub Releases did not respond within ${timeoutMs} ms.`)
          timeoutError.name = 'TimeoutError'
          reject(timeoutError)
        }, Math.max(1, Number(timeoutMs) || DEFAULT_TIMEOUT_MS))
        if (timeoutId && typeof timeoutId.unref === 'function') timeoutId.unref()
      })
      const checkedAt = new Date(clock()).toISOString()
      try {
        const requestUrl = `https://api.github.com/repos/${repo}/releases/latest`
        const response = await Promise.race([
          fetchImpl(requestUrl, {
            method: 'GET',
            headers: {
              Accept: 'application/vnd.github+json',
              'User-Agent': `NOVA-LAB/${currentVersion}`,
              'X-GitHub-Api-Version': '2022-11-28',
            },
            signal: controller.signal,
          }),
          timeoutPromise,
        ])
        if (!response || typeof response !== 'object') {
          return errorResult(currentVersion, 'GitHub Releases returned an empty response.', clock)
        }
        if (!response.ok) {
          const status = Number.isFinite(response.status) ? response.status : 'unknown'
          return errorResult(currentVersion, `GitHub Releases responded with HTTP ${status}.`, clock)
        }
        if (typeof response.json !== 'function') {
          return errorResult(currentVersion, 'GitHub Releases returned an unreadable response.', clock)
        }
        let release
        try {
          release = await Promise.race([response.json(), timeoutPromise])
        } catch (error) {
          if (error && error.name === 'TimeoutError') throw error
          return errorResult(currentVersion, 'GitHub Releases returned malformed JSON.', clock)
        }
        if (!release || typeof release !== 'object' || typeof release.tag_name !== 'string') {
          return errorResult(currentVersion, 'GitHub Releases response is missing a version tag.', clock)
        }
        const tagName = release.tag_name.trim()
        const latest = parseVersion(tagName)
        if (!latest) {
          return errorResult(currentVersion, 'GitHub Releases returned an invalid version tag.', clock)
        }
        const releaseUrl = releaseUrlForTag(DEFAULT_REPO, tagName)
        if (!isAllowedReleaseUrl(releaseUrl)) {
          return errorResult(currentVersion, 'GitHub Releases returned an unexpected release URL.', clock)
        }
        const newer = isNewerRelease(currentVersion, latest)
        return {
          status: newer ? 'update-available' : 'up-to-date',
          currentVersion: String(currentVersion),
          latestVersion: latest.normalized,
          releaseUrl,
          publishedAt: typeof release.published_at === 'string' ? release.published_at : null,
          releaseName: typeof release.name === 'string' && release.name.trim() ? release.name.trim().slice(0, 200) : tagName,
          assets: sanitizeAssets(release.assets),
          checkedAt,
          cached: false,
        }
      } catch (error) {
        if (error && error.name === 'TimeoutError') {
          return errorResult(currentVersion, truncateError(error), clock)
        }
        if (controller.signal.aborted) {
          return errorResult(currentVersion, `GitHub Releases did not respond within ${timeoutMs} ms.`, clock)
        }
        return errorResult(currentVersion, `Update check failed: ${truncateError(error)}`, clock)
      } finally {
        clearTimeout(timeoutId)
      }
    })()

    inFlight = { key, promise: attempt }
    try {
      const result = await attempt
      if (result.status !== 'error') cache = { key, at: clock(), result }
      return result
    } finally {
      if (inFlight && inFlight.promise === attempt) inFlight = null
    }
  } catch (error) {
    return errorResult(currentVersion, `Update check failed: ${truncateError(error)}`, clock)
  }
}

module.exports = {
  DEFAULT_REPO,
  CACHE_TTL_MS,
  DEFAULT_TIMEOUT_MS,
  RELEASES_PAGE_URL,
  checkForUpdate,
  compareVersions,
  isNewerRelease,
  isAllowedReleaseUrl,
  resolveOpenReleaseUrl,
  parseVersion,
  resetUpdateCheckCache,
}
