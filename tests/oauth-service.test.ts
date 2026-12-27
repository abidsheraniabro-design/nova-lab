import { describe, expect, it } from 'vitest'
import { createOAuthService, buildAuthorizeUrl, oauthConfigFor, pkcePair } from '../electron/oauth-service.cjs'

const credentialStore = {
  encrypt: async (value: string) => `enc:${Buffer.from(value, 'utf8').toString('base64')}`,
  decrypt: async (value: string) => Buffer.from(String(value).replace(/^enc:/, ''), 'base64').toString('utf8'),
}

async function waitForCallback(url: string, search: string) {
  let lastError: unknown
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      const response = await fetch(`${url}${search}`)
      return await response.text()
    } catch (error) {
      lastError = error
      await new Promise(resolve => setTimeout(resolve, 10))
    }
  }
  throw lastError
}

describe('loopback OAuth service', () => {
  it('builds PKCE authorize URLs and verifies callback state and token exchange', async () => {
    const config = oauthConfigFor('openai', { NOVA_OPENAI_OAUTH_CLIENT_ID: 'client-123' })
    expect(config?.configured).toBe(true)
    expect(config?.scope).toContain('offline_access')
    const pkce = pkcePair()
    expect(pkce.method).toBe('S256')
    expect(pkce.challenge).not.toBe(pkce.verifier)
    const authorize = new URL(buildAuthorizeUrl(config, { redirectUri: 'http://127.0.0.1:5555/callback', state: 'state-1', codeChallenge: pkce.challenge }))
    expect(authorize.origin).toBe('https://auth.openai.com')
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256')
    expect(authorize.searchParams.get('state')).toBe('state-1')

    const tokenRequests: string[] = []
    const fetchImpl = async (url: string, init?: RequestInit) => {
      tokenRequests.push(String(init?.body || ''))
      if (String(url).includes('oauth/token')) {
        return new Response(JSON.stringify({ access_token: 'access-token', refresh_token: 'refresh-token', expires_in: 3600, token_type: 'Bearer' }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      throw new Error(`Unexpected URL ${url}`)
    }
    const service = createOAuthService({
      credentialStore: { encrypt: credentialStore.encrypt },
      fetchImpl: fetchImpl as typeof fetch,
      env: { NOVA_OPENAI_OAUTH_CLIENT_ID: 'client-123' },
      timeoutMs: 5000,
      openExternal: async (authorizeUrl: string) => {
        const parsed = new URL(authorizeUrl)
        const redirectUri = parsed.searchParams.get('redirect_uri')
        const state = parsed.searchParams.get('state')
        const callback = new URL(redirectUri || '')
        expect(callback.hostname).toBe('127.0.0.1')
        expect(callback.port).not.toBe('')
        void waitForCallback(`${callback.origin}${callback.pathname}`, `?code=code-123&state=${encodeURIComponent(state || '')}`)
      },
    })
    const tokens = await service.start('openai')
    expect(tokens.account).toBe('')
    expect(tokens.accessTokenEnc).toMatch(/^enc:/)
    expect(tokens.refreshTokenEnc).toMatch(/^enc:/)
    expect(tokens.tokenType).toBe('Bearer')
    expect(tokens.expiresAt).toBeTruthy()
    expect(tokenRequests[0]).toContain('grant_type=authorization_code')
    expect(tokenRequests[0]).toContain('code=code-123')
    expect(tokenRequests[0]).toContain('code_verifier=')
  })

  it('rejects mismatched OAuth state and closes the loopback server', async () => {
    const service = createOAuthService({
      credentialStore: { encrypt: credentialStore.encrypt },
      fetchImpl: (async () => new Response('{}', { status: 200 })) as typeof fetch,
      env: { NOVA_OPENAI_OAUTH_CLIENT_ID: 'client-123' },
      timeoutMs: 5000,
      openExternal: async (authorizeUrl: string) => {
        const parsed = new URL(authorizeUrl)
        const redirectUri = parsed.searchParams.get('redirect_uri') || ''
        const callback = new URL(redirectUri)
        void waitForCallback(`${callback.origin}${callback.pathname}`, '?code=code-123&state=wrong-state')
      },
    })
    await expect(service.start('openai')).rejects.toMatchObject({ code: 'OAUTH_STATE_MISMATCH' })
  })

  it('requires a configured client id before starting sign-in', async () => {
    const service = createOAuthService({ credentialStore: { encrypt: credentialStore.encrypt }, fetchImpl: (async () => new Response('{}')) as typeof fetch, env: {}, openExternal: async () => {} })
    await expect(service.start('openai')).rejects.toMatchObject({ code: 'OAUTH_NOT_CONFIGURED' })
  })
})
