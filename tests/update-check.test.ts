import { beforeEach, describe, expect, it } from 'vitest'
import updateCheck from '../electron/update-check.cjs'

const {
  CACHE_TTL_MS,
  DEFAULT_REPO,
  DEFAULT_TIMEOUT_MS,
  RELEASES_PAGE_URL,
  checkForUpdate,
  compareVersions,
  isAllowedReleaseUrl,
  isNewerRelease,
  resetUpdateCheckCache,
  resolveOpenReleaseUrl,
} = updateCheck

const startedAt = Date.parse('2026-12-22T10:00:00.000Z')
let clock = startedAt
const now = () => clock

function releaseTag(tagName: string, extra: Record<string, unknown> = {}) {
  return {
    tag_name: tagName,
    name: `NOVA LAB ${tagName}`,
    html_url: 'https://evil.example/redirected/release',
    published_at: '2026-12-22T09:00:00Z',
    assets: [
      {
        name: 'NOVA-LAB-Setup.exe',
        size: 123_456,
        browser_download_url: `https://github.com/${DEFAULT_REPO}/releases/download/${tagName}/NOVA-LAB-Setup.exe`,
      },
      {
        name: 'NOVA-LAB-Portable.exe',
        size: 100_000,
        browser_download_url: `https://github.com/${DEFAULT_REPO}/releases/download/${tagName}/NOVA-LAB-Portable.exe`,
      },
      {
        name: 'SHA256SUMS.txt',
        size: 175,
        browser_download_url: `https://github.com/${DEFAULT_REPO}/releases/download/${tagName}/SHA256SUMS.txt`,
      },
    ],
    ...extra,
  }
}

function jsonResponse(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
  }
}

type FetchCall = { url: string; init: Record<string, unknown> }

function mockFetch(body: unknown, calls: FetchCall[] = []) {
  return (async (url: string, init: Record<string, unknown>) => {
    calls.push({ url, init })
    return jsonResponse(body)
  }) as unknown as typeof fetch
}

const baseOptions = { currentVersion: '0.5.2', repo: DEFAULT_REPO }

beforeEach(() => {
  resetUpdateCheckCache()
  clock = startedAt
})

describe('checkForUpdate version comparison', () => {
  it('reports an update when GitHub Releases has a newer version', async () => {
    const calls: FetchCall[] = []
    const result = await checkForUpdate({ ...baseOptions, now, fetchImpl: mockFetch(releaseTag('v0.6.0'), calls) })

    expect(result).toMatchObject({
      status: 'update-available',
      currentVersion: '0.5.2',
      latestVersion: '0.6.0',
      releaseUrl: 'https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.6.0',
      releaseName: 'NOVA LAB v0.6.0',
      publishedAt: '2026-12-22T09:00:00Z',
      cached: false,
      checkedAt: '2026-12-22T10:00:00.000Z',
    })
    expect(result.assets).toEqual([
      {
        name: 'NOVA-LAB-Setup.exe',
        size: 123_456,
        url: 'https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.6.0/NOVA-LAB-Setup.exe',
      },
      {
        name: 'NOVA-LAB-Portable.exe',
        size: 100_000,
        url: 'https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.6.0/NOVA-LAB-Portable.exe',
      },
      {
        name: 'SHA256SUMS.txt',
        size: 175,
        url: 'https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.6.0/SHA256SUMS.txt',
      },
    ])
    expect(result.error).toBeUndefined()
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://api.github.com/repos/abidsheraniabro-design/nova-lab/releases/latest')
    expect(calls[0].init.method).toBe('GET')
    const headers = calls[0].init.headers as Record<string, string>
    expect(headers['User-Agent']).toBe('NOVA-LAB/0.5.2')
    expect(headers.Accept).toBe('application/vnd.github+json')
    expect(Object.keys(headers).map(key => key.toLowerCase())).not.toContain('authorization')
    expect(DEFAULT_TIMEOUT_MS).toBe(8000)
  })

  it('reports up-to-date for the same or an older release version', async () => {
    const same = await checkForUpdate({ ...baseOptions, now, fetchImpl: mockFetch(releaseTag('v0.5.2')) })
    expect(same).toMatchObject({ status: 'up-to-date', currentVersion: '0.5.2', latestVersion: '0.5.2' })

    resetUpdateCheckCache()
    const older = await checkForUpdate({ ...baseOptions, now, fetchImpl: mockFetch(releaseTag('v0.5.1')) })
    expect(older).toMatchObject({ status: 'up-to-date', latestVersion: '0.5.1' })

    resetUpdateCheckCache()
    const prefixed = await checkForUpdate({ currentVersion: 'v0.5.2', repo: DEFAULT_REPO, now, fetchImpl: mockFetch(releaseTag('0.5.3')) })
    expect(prefixed).toMatchObject({ status: 'update-available', latestVersion: '0.5.3' })
  })

  it('never offers a prerelease to a stable install', async () => {
    const higherPrerelease = await checkForUpdate({ ...baseOptions, now, fetchImpl: mockFetch(releaseTag('v0.6.0-beta.1')) })
    expect(higherPrerelease).toMatchObject({ status: 'up-to-date', latestVersion: '0.6.0-beta.1' })
    expect(isNewerRelease('0.5.2', '0.6.0-beta.1')).toBe(false)

    resetUpdateCheckCache()
    const lowerPrerelease = await checkForUpdate({ ...baseOptions, now, fetchImpl: mockFetch(releaseTag('v0.5.3-rc.1')) })
    expect(lowerPrerelease.status).toBe('up-to-date')
  })

  it('compares prereleases with semver precedence when the current install is a prerelease', async () => {
    resetUpdateCheckCache()
    const newerPrerelease = await checkForUpdate({
      currentVersion: '0.6.0-beta.1', repo: DEFAULT_REPO, now, fetchImpl: mockFetch(releaseTag('v0.6.0-beta.2')),
    })
    expect(newerPrerelease.status).toBe('update-available')

    resetUpdateCheckCache()
    const stableSupersedes = await checkForUpdate({
      currentVersion: '0.6.0-beta.2', repo: DEFAULT_REPO, now, fetchImpl: mockFetch(releaseTag('v0.6.0')),
    })
    expect(stableSupersedes.status).toBe('update-available')

    resetUpdateCheckCache()
    const olderPrerelease = await checkForUpdate({
      currentVersion: '0.6.0-beta.2', repo: DEFAULT_REPO, now, fetchImpl: mockFetch(releaseTag('v0.6.0-beta.1')),
    })
    expect(olderPrerelease.status).toBe('up-to-date')

    expect(compareVersions('1.0.0-beta.2', '1.0.0-beta.11')).toBe(-1)
    expect(compareVersions('1.0.0-beta', '1.0.0-beta.1')).toBe(-1)
    expect(compareVersions('1.0.0-beta.1', '1.0.0')).toBe(-1)
    expect(compareVersions('1.0.0+build.1', '1.0.0+build.2')).toBe(0)
    expect(isNewerRelease('0.6.0-beta.1', '0.6.0-beta.2')).toBe(true)
    expect(compareVersions('not-semver', '1.0.0')).toBeNull()
  })

  it('builds an allowlisted release URL even when the release response has a hostile html_url', async () => {
    const result = await checkForUpdate({
      ...baseOptions,
      now,
      fetchImpl: mockFetch(releaseTag('v0.6.0', { html_url: 'https://evil.example/releases/tag/v0.6.0' })),
    })
    expect(result.releaseUrl).toBe('https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.6.0')
    expect(isAllowedReleaseUrl(result.releaseUrl)).toBe(true)
    expect(() => resolveOpenReleaseUrl('https://evil.example/releases/tag/v0.6.0')).toThrow(/Refusing to open a URL/)
  })
})

describe('checkForUpdate failure handling', () => {
  it('returns an error result for malformed JSON without throwing', async () => {
    const result = await checkForUpdate({
      ...baseOptions,
      now,
      fetchImpl: (async () => ({
        ok: true,
        status: 200,
        json: async () => { throw new SyntaxError('Unexpected token < in JSON') },
      })) as unknown as typeof fetch,
    })
    expect(result).toMatchObject({ status: 'error', latestVersion: null, releaseUrl: null, assets: [] })
    expect(result.error).toMatch(/malformed JSON/)
  })

  it('returns an error result for invalid release payloads and HTTP errors', async () => {
    const missingTag = await checkForUpdate({ ...baseOptions, now, fetchImpl: mockFetch({ name: 'No tag' }) })
    expect(missingTag.status).toBe('error')
    expect(missingTag.error).toMatch(/missing a version tag/)

    resetUpdateCheckCache()
    const invalidTag = await checkForUpdate({ ...baseOptions, now, fetchImpl: mockFetch(releaseTag('release-2026')) })
    expect(invalidTag.status).toBe('error')
    expect(invalidTag.error).toMatch(/invalid version tag/)

    resetUpdateCheckCache()
    const notFound = await checkForUpdate({
      ...baseOptions,
      now,
      fetchImpl: (async () => jsonResponse({ message: 'Not Found' }, { ok: false, status: 404 })) as unknown as typeof fetch,
    })
    expect(notFound.status).toBe('error')
    expect(notFound.error).toMatch(/HTTP 404/)
  })

  it('reports network errors without throwing', async () => {
    const result = await checkForUpdate({
      ...baseOptions,
      now,
      fetchImpl: (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch,
    })
    expect(result).toMatchObject({ status: 'error', latestVersion: null, releaseUrl: null, assets: [] })
    expect(result.error).toMatch(/Update check failed: fetch failed/)
  })

  it('times out a stalled request after the configured timeout', async () => {
    let capturedSignal: AbortSignal | undefined
    const result = await checkForUpdate({
      ...baseOptions,
      now,
      timeoutMs: 25,
      fetchImpl: ((_: string, init: { signal?: AbortSignal }) => {
        capturedSignal = init.signal
        return new Promise(() => undefined)
      }) as unknown as typeof fetch,
    })
    expect(result.status).toBe('error')
    expect(result.error).toMatch(/did not respond within 25 ms/)
    expect(capturedSignal?.aborted).toBe(true)
  })
})

describe('checkForUpdate cache', () => {
  it('skips re-checking within 24 hours and re-checks after the window or with force', async () => {
    let calls = 0
    const fetchImpl = (async () => {
      calls += 1
      return jsonResponse(releaseTag('v0.6.0'))
    }) as unknown as typeof fetch

    const first = await checkForUpdate({ ...baseOptions, now, fetchImpl })
    expect(first.status).toBe('update-available')
    expect(first.cached).toBe(false)

    clock += 60 * 60 * 1000
    const cached = await checkForUpdate({ ...baseOptions, now, fetchImpl })
    expect(cached.status).toBe('update-available')
    expect(cached.cached).toBe(true)
    expect(cached.checkedAt).toBe(first.checkedAt)
    expect(calls).toBe(1)

    clock = startedAt + CACHE_TTL_MS - 1
    const stillCached = await checkForUpdate({ ...baseOptions, now, fetchImpl })
    expect(stillCached.cached).toBe(true)
    expect(calls).toBe(1)

    clock = startedAt + CACHE_TTL_MS
    const refreshed = await checkForUpdate({ ...baseOptions, now, fetchImpl })
    expect(refreshed.cached).toBe(false)
    expect(calls).toBe(2)

    clock += 5 * 60 * 1000
    const forced = await checkForUpdate({ ...baseOptions, now, fetchImpl, force: true })
    expect(forced.cached).toBe(false)
    expect(calls).toBe(3)
  })

  it('does not cache errors so a later manual retry can succeed', async () => {
    let calls = 0
    const failingFetch = (async () => {
      calls += 1
      throw new Error('offline')
    }) as unknown as typeof fetch
    const first = await checkForUpdate({ ...baseOptions, now, fetchImpl: failingFetch })
    const second = await checkForUpdate({ ...baseOptions, now, fetchImpl: failingFetch })
    expect(first.status).toBe('error')
    expect(second.status).toBe('error')
    expect(calls).toBe(2)

    const succeedingFetch = (async () => {
      calls += 1
      return jsonResponse(releaseTag('v0.6.0'))
    }) as unknown as typeof fetch
    const recovered = await checkForUpdate({ ...baseOptions, now, fetchImpl: succeedingFetch })
    expect(recovered.status).toBe('update-available')
    expect(calls).toBe(3)
  })

  it('rejects invalid current versions before making a request', async () => {
    let calls = 0
    const fetchImpl = (async () => { calls += 1; return jsonResponse(releaseTag('v0.6.0')) }) as unknown as typeof fetch
    const result = await checkForUpdate({ currentVersion: 'dev', repo: DEFAULT_REPO, now, fetchImpl })
    expect(result.status).toBe('error')
    expect(result.error).toMatch(/not valid semver/)
    expect(calls).toBe(0)
  })
})

describe('update:open-release URL allowlist', () => {
  it('accepts only HTTPS URLs under the NOVA LAB GitHub Releases path', () => {
    expect(isAllowedReleaseUrl(RELEASES_PAGE_URL)).toBe(true)
    expect(isAllowedReleaseUrl('https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.5.2')).toBe(true)
    expect(isAllowedReleaseUrl('https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.5.2/SHA256SUMS.txt')).toBe(true)

    const rejected = [
      'http://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.5.2',
      'https://evil.example/abidsheraniabro-design/nova-lab/releases/tag/v0.5.2',
      'https://github.com/abidsheraniabro-design/nova-lab/releases-evil/tag/v0.5.2',
      'https://github.com/abidsheraniabro-design/other/releases/tag/v0.5.2',
      'https://github.com/abidsheraniabro-design/nova-lab/releases/../../evil/repo/releases/tag/v1.0.0',
      'https://github.com@evil.example/abidsheraniabro-design/nova-lab/releases/tag/v0.5.2',
      'https://github.com:444/abidsheraniabro-design/nova-lab/releases/tag/v0.5.2',
      'https://api.github.com/repos/abidsheraniabro-design/nova-lab/releases/latest',
      'javascript:alert(1)',
      'file:///C:/Windows/System32/calc.exe',
      'https://github.com/abidsheraniabro-design/nova-lab/releases%2F..%2Fevil',
      42,
      {},
    ]
    for (const url of rejected) {
      expect(isAllowedReleaseUrl(url)).toBe(false)
      expect(() => resolveOpenReleaseUrl(url)).toThrow(/Refusing to open a URL/)
    }
  })

  it('opens the fixed releases page when no URL is supplied and rejects a hostile response URL', async () => {
    expect(resolveOpenReleaseUrl()).toBe(RELEASES_PAGE_URL)
    expect(resolveOpenReleaseUrl('')).toBe(RELEASES_PAGE_URL)
    expect(resolveOpenReleaseUrl(null)).toBe(RELEASES_PAGE_URL)
    expect(resolveOpenReleaseUrl(`${RELEASES_PAGE_URL}/tag/v0.5.2`)).toBe(`${RELEASES_PAGE_URL}/tag/v0.5.2`)

    const result = await checkForUpdate({
      ...baseOptions,
      now,
      fetchImpl: mockFetch(releaseTag('v0.6.0', { html_url: 'https://attacker.example/nova-lab/releases/tag/v0.6.0' })),
    })
    expect(result.releaseUrl).toBe('https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.6.0')
    expect(resolveOpenReleaseUrl(result.releaseUrl)).toBe(result.releaseUrl)
    expect(() => resolveOpenReleaseUrl('https://attacker.example/nova-lab/releases/tag/v0.6.0')).toThrow(/Refusing to open a URL/)
  })
})
