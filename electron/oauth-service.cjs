const http = require('node:http')
const crypto = require('node:crypto')

const OAUTH_CALLBACK_PATH = '/callback'

const OAUTH_PROVIDER_DEFINITIONS = Object.freeze({
  openai: Object.freeze({
    label: 'OpenAI',
    clientIdEnv: 'NOVA_OPENAI_OAUTH_CLIENT_ID',
    clientSecretEnv: 'NOVA_OPENAI_OAUTH_CLIENT_SECRET',
    authorizeUrl: 'https://auth.openai.com/oauth/authorize',
    tokenUrl: 'https://auth.openai.com/oauth/token',
    scope: 'openid profile email offline_access',
    extraAuthorizeParams: Object.freeze({ id_token_add_organizations: 'true', codex_cli_simplified_flow: 'true' }),
  }),
  anthropic: Object.freeze({
    label: 'Anthropic',
    clientIdEnv: 'NOVA_ANTHROPIC_OAUTH_CLIENT_ID',
    clientSecretEnv: 'NOVA_ANTHROPIC_OAUTH_CLIENT_SECRET',
    authorizeUrl: 'https://claude.ai/oauth/authorize',
    tokenUrl: 'https://console.anthropic.com/v1/oauth/token',
    scope: 'org:create_api_key user:profile user:inference',
    extraAuthorizeParams: Object.freeze({}),
  }),
  google: Object.freeze({
    label: 'Google Gemini',
    clientIdEnv: 'NOVA_GOOGLE_OAUTH_CLIENT_ID',
    clientSecretEnv: 'NOVA_GOOGLE_OAUTH_CLIENT_SECRET',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile https://www.googleapis.com/auth/generative-language',
    extraAuthorizeParams: Object.freeze({ access_type: 'offline', prompt: 'consent' }),
  }),
  antigravity: Object.freeze({
    label: 'Google Antigravity',
    clientIdEnv: 'NOVA_ANTIGRAVITY_OAUTH_CLIENT_ID',
    clientSecretEnv: 'NOVA_ANTIGRAVITY_OAUTH_CLIENT_SECRET',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
    extraAuthorizeParams: Object.freeze({ access_type: 'offline', prompt: 'consent' }),
  }),
})

function oauthConfigFor(providerType, env = process.env) {
  const definition = OAUTH_PROVIDER_DEFINITIONS[String(providerType || '')]
  if (!definition) return null
  const clientId = String(env?.[definition.clientIdEnv] || '').trim()
  const clientSecret = String(env?.[definition.clientSecretEnv] || '').trim()
  return {
    providerType: String(providerType),
    label: definition.label,
    configured: Boolean(clientId),
    clientId,
    clientSecret,
    clientIdEnv: definition.clientIdEnv,
    authorizeUrl: definition.authorizeUrl,
    tokenUrl: definition.tokenUrl,
    scope: definition.scope,
    extraAuthorizeParams: { ...(definition.extraAuthorizeParams || {}) },
  }
}

function describeOAuthProviders(env = process.env) {
  return Object.values(OAUTH_PROVIDER_DEFINITIONS).map(definition => {
    const config = oauthConfigFor(Object.keys(OAUTH_PROVIDER_DEFINITIONS).find(key => OAUTH_PROVIDER_DEFINITIONS[key] === definition), env)
    return { providerType: config.providerType, label: config.label, configured: config.configured, clientIdEnv: config.clientIdEnv }
  })
}

function base64url(buffer) {
  return Buffer.from(buffer).toString('base64url')
}

function pkcePair() {
  const verifier = base64url(crypto.randomBytes(32))
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest())
  return { verifier, challenge, method: 'S256' }
}

function buildAuthorizeUrl(config, { redirectUri, state, codeChallenge }) {
  if (!config?.authorizeUrl) throw new Error('OAuth authorization endpoint is not configured.')
  const url = new URL(config.authorizeUrl)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', config.clientId)
  url.searchParams.set('redirect_uri', redirectUri)
  url.searchParams.set('scope', config.scope || '')
  url.searchParams.set('state', state)
  url.searchParams.set('code_challenge', codeChallenge)
  url.searchParams.set('code_challenge_method', 'S256')
  for (const [key, value] of Object.entries(config.extraAuthorizeParams || {})) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value))
  }
  return url.toString()
}

function decodeJwtPayload(token) {
  try {
    const parts = String(token || '').split('.')
    if (parts.length < 2) return null
    const payload = Buffer.from(parts[1].replaceAll('-', '+').replaceAll('_', '/'), 'base64').toString('utf8')
    const parsed = JSON.parse(payload)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function accountFromTokens(tokens) {
  if (typeof tokens?.account === 'string' && tokens.account) return tokens.account.slice(0, 200)
  if (typeof tokens?.email === 'string' && tokens.email) return tokens.email.slice(0, 200)
  const payload = decodeJwtPayload(tokens?.id_token)
  const candidate = payload?.email || payload?.preferred_username || payload?.sub
  return typeof candidate === 'string' ? candidate.slice(0, 200) : ''
}

function sanitizeOAuthError(body, status) {
  const code = typeof body?.error === 'string' ? body.error : ''
  const description = typeof body?.error_description === 'string' ? body.error_description : ''
  const message = [code, description].filter(Boolean).join(': ')
  return `OAuth token request failed (HTTP ${status})${message ? `: ${message.slice(0, 300)}` : '.'}`
}

function oauthError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra })
}

function createOAuthService({
  credentialStore,
  fetchImpl = fetch,
  openExternal,
  env = process.env,
  timeoutMs = 180000,
  now = () => Date.now(),
  callbackPath = OAUTH_CALLBACK_PATH,
} = {}) {
  if (!credentialStore || typeof credentialStore.encrypt !== 'function') throw new Error('A credential store is required for OAuth.')
  if (typeof openExternal !== 'function') throw new Error('openExternal is required for browser OAuth.')
  const active = new Set()

  async function requestTokens(config, params, { signal } = {}) {
    const body = new URLSearchParams({ ...params, client_id: config.clientId })
    if (config.clientSecret) body.set('client_secret', config.clientSecret)
    let response
    try {
      response = await fetchImpl(config.tokenUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: body.toString(),
        signal,
      })
    } catch (error) {
      if (signal?.aborted) throw oauthError('OAUTH_CANCELLED', 'OAuth sign-in was cancelled.')
      throw oauthError('OAUTH_NETWORK_ERROR', `Could not reach the OAuth token endpoint: ${String(error?.message || error).slice(0, 200)}`)
    }
    let payload = null
    try {
      payload = await response.json()
    } catch {
      payload = null
    }
    if (!response.ok) throw oauthError('OAUTH_TOKEN_FAILED', sanitizeOAuthError(payload, response.status))
    if (!payload || typeof payload.access_token !== 'string' || !payload.access_token) {
      throw oauthError('OAUTH_TOKEN_INVALID', 'The OAuth token response did not include an access token.')
    }
    const expiresIn = Number(payload.expires_in)
    const expiresAt = Number.isFinite(expiresIn) && expiresIn > 0 ? new Date(now() + expiresIn * 1000).toISOString() : null
    return {
      accessTokenEnc: await credentialStore.encrypt(payload.access_token),
      refreshTokenEnc: payload.refresh_token ? await credentialStore.encrypt(payload.refresh_token) : null,
      tokenType: String(payload.token_type || 'Bearer').slice(0, 40),
      scope: String(payload.scope || config.scope || '').slice(0, 500),
      expiresAt,
      account: accountFromTokens(payload),
    }
  }

  async function start(providerType, { signal } = {}) {
    const config = oauthConfigFor(providerType, env)
    if (!config) throw oauthError('OAUTH_UNSUPPORTED', `${providerType} does not have an OAuth configuration.`)
    if (!config.configured) throw oauthError('OAUTH_NOT_CONFIGURED', `OAuth client ID is not configured. Set ${config.clientIdEnv} before starting browser sign-in.`)
    const pkce = pkcePair()
    const state = base64url(crypto.randomBytes(24))
    let redirectUri = ''
    let settleCallback
    const callbackPromise = new Promise((resolve, reject) => { settleCallback = { resolve, reject } })
    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      fn(value)
    }

    const server = http.createServer((request, response) => {
      const requestUrl = new URL(request.url || '/', 'http://127.0.0.1')
      if (requestUrl.pathname !== callbackPath) {
        response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' })
        response.end('Not found')
        return
      }
      const html = (title, message, status) => {
        response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', connection: 'close', 'cache-control': 'no-store' })
        response.end(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:system-ui,sans-serif;background:#0b0b10;color:#e8e6f0;display:grid;place-items:center;min-height:100vh;margin:0}main{max-width:460px;padding:28px;border:1px solid #2d2a3f;border-radius:12px;background:#13121d}h1{font-size:20px;margin:0 0 10px}p{font-size:13px;line-height:1.6;color:#a9a5bb}</style></head><body><main><h1>${title}</h1><p>${message}</p></main></body></html>`)
      }
      const returnedState = requestUrl.searchParams.get('state') || ''
      const stateMatches = returnedState.length === state.length && crypto.timingSafeEqual(Buffer.from(returnedState), Buffer.from(state))
      if (!stateMatches) {
        html('Sign-in rejected', 'The OAuth state value did not match this sign-in request. Return to NOVA LAB and try again.', 400)
        finish(settleCallback.reject, oauthError('OAUTH_STATE_MISMATCH', 'OAuth state verification failed.'))
        return
      }
      const error = requestUrl.searchParams.get('error')
      if (error) {
        const description = requestUrl.searchParams.get('error_description') || ''
        html('Sign-in cancelled', 'The provider did not authorize this sign-in. You can close this tab and return to NOVA LAB.', 400)
        finish(settleCallback.reject, oauthError('OAUTH_DENIED', `OAuth authorization was not granted: ${error}${description ? ` (${description.slice(0, 200)})` : ''}`))
        return
      }
      const code = requestUrl.searchParams.get('code') || ''
      if (!code) {
        html('Sign-in failed', 'No authorization code was returned. Return to NOVA LAB and try again.', 400)
        finish(settleCallback.reject, oauthError('OAUTH_NO_CODE', 'OAuth callback did not include an authorization code.'))
        return
      }
      html('Sign-in received', 'Authorization received. You can close this tab and return to NOVA LAB.', 200)
      finish(settleCallback.resolve, code)
    })

    active.add(server)
    let abortListener = null
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', resolve)
      })
      const address = server.address()
      if (!address || typeof address === 'string') throw oauthError('OAUTH_SERVER_FAILED', 'The OAuth loopback server did not return a port.')
      redirectUri = `http://127.0.0.1:${address.port}${callbackPath}`
      const authorizeUrl = buildAuthorizeUrl(config, { redirectUri, state, codeChallenge: pkce.challenge })
      let timer = null
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => finish(settleCallback.reject, oauthError('OAUTH_TIMEOUT', 'OAuth sign-in timed out.')), Math.max(1000, timeoutMs))
        timer.unref?.()
      })
      if (signal) {
        abortListener = () => finish(settleCallback.reject, oauthError('OAUTH_CANCELLED', 'OAuth sign-in was cancelled.'))
        if (signal.aborted) abortListener()
        else signal.addEventListener('abort', abortListener, { once: true })
      }
      await Promise.resolve(openExternal(authorizeUrl)).catch(error => { throw oauthError('OAUTH_BROWSER_FAILED', `Could not open the browser for sign-in: ${String(error?.message || error).slice(0, 200)}`) })
      try {
        const code = await Promise.race([callbackPromise, timeoutPromise])
        return await requestTokens(config, {
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          code_verifier: pkce.verifier,
        }, { signal })
      } finally {
        clearTimeout(timer)
      }
    } finally {
      if (signal && abortListener) signal.removeEventListener('abort', abortListener)
      active.delete(server)
      await new Promise(resolve => {
        try {
          server.close(() => resolve())
          server.closeAllConnections?.()
        } catch {
          resolve()
        }
      })
    }
  }

  async function refresh(providerType, refreshToken, { signal } = {}) {
    const config = oauthConfigFor(providerType, env)
    if (!config) throw oauthError('OAUTH_UNSUPPORTED', `${providerType} does not have an OAuth configuration.`)
    if (!config.configured) throw oauthError('OAUTH_NOT_CONFIGURED', `OAuth client ID is not configured. Set ${config.clientIdEnv}.`)
    if (!refreshToken) throw oauthError('OAUTH_NO_REFRESH_TOKEN', 'No refresh token is stored for this provider.')
    return requestTokens(config, { grant_type: 'refresh_token', refresh_token: refreshToken }, { signal })
  }

  async function cancelAll() {
    for (const server of [...active]) {
      try { server.close() } catch { /* ignore */ }
      try { server.closeAllConnections?.() } catch { /* ignore */ }
    }
    active.clear()
  }

  return { start, refresh, cancelAll, describe: providerType => oauthConfigFor(providerType, env) }
}

module.exports = {
  OAUTH_CALLBACK_PATH,
  OAUTH_PROVIDER_DEFINITIONS,
  accountFromTokens,
  buildAuthorizeUrl,
  createOAuthService,
  decodeJwtPayload,
  describeOAuthProviders,
  oauthConfigFor,
  pkcePair,
}
