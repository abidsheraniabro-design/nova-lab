function authError(code, message) {
  return Object.assign(new Error(message), { code })
}

function parseTime(value) {
  const time = Date.parse(value || '')
  return Number.isFinite(time) ? time : null
}

class ProviderAuthService {
  constructor({
    oauth,
    credentialStore,
    store,
    now = () => Date.now(),
    refreshWindowMs = 2 * 60 * 1000,
  } = {}) {
    if (!oauth || typeof oauth.start !== 'function' || typeof oauth.refresh !== 'function') throw new Error('An OAuth service is required.')
    if (!credentialStore || typeof credentialStore.encrypt !== 'function' || typeof credentialStore.decrypt !== 'function') throw new Error('A credential store is required.')
    if (!store || typeof store.get !== 'function' || typeof store.upsert !== 'function') throw new Error('A provider auth store is required.')
    this.oauth = oauth
    this.credentialStore = credentialStore
    this.store = store
    this.now = now
    this.refreshWindowMs = refreshWindowMs
    this.refreshing = new Map()
  }

  toPublic(row) {
    if (!row) return { providerType: null, status: 'not_connected', signedIn: false, account: '', expiresAt: null, scope: '', message: 'Not signed in.', updatedAt: null }
    const expired = Boolean(row.expires_at && parseTime(row.expires_at) !== null && parseTime(row.expires_at) <= this.now())
    const status = row.status === 'signed_in' && expired ? 'expired' : row.status
    return {
      providerType: row.provider_type,
      status,
      signedIn: status === 'signed_in',
      account: row.account || '',
      expiresAt: row.expires_at || null,
      scope: row.scope || '',
      message: row.status_message || (status === 'signed_in' ? 'Signed in.' : 'Not signed in.'),
      updatedAt: row.updated_at,
      encrypted: Boolean(row.access_token_enc || row.refresh_token_enc),
    }
  }

  async get(providerType) {
    const row = await this.store.get(String(providerType || ''))
    return this.toPublic(row)
  }

  async list() {
    const rows = await this.store.list()
    return rows.map(row => this.toPublic(row))
  }

  async startSignIn(providerType, { signal } = {}) {
    const type = String(providerType || '')
    const existing = await this.store.get(type)
    const tokens = await this.oauth.start(type, { signal })
    const nowIso = new Date(this.now()).toISOString()
    const row = {
      provider_type: type,
      access_token_enc: tokens.accessTokenEnc,
      refresh_token_enc: tokens.refreshTokenEnc || existing?.refresh_token_enc || null,
      token_type: tokens.tokenType || 'Bearer',
      scope: tokens.scope || '',
      expires_at: tokens.expiresAt || null,
      account: tokens.account || existing?.account || '',
      status: 'signed_in',
      status_message: tokens.account ? `Signed in as ${tokens.account}.` : 'Signed in.',
      created_at: existing?.created_at || nowIso,
      updated_at: nowIso,
    }
    await this.store.upsert(row)
    return this.toPublic(row)
  }

  async refresh(providerType, { signal } = {}) {
    const type = String(providerType || '')
    if (this.refreshing.has(type)) return this.refreshing.get(type)
    const task = (async () => {
      const row = await this.store.get(type)
      if (!row) throw authError('AUTH_NOT_SIGNED_IN', 'No saved sign-in was found for this provider.')
      if (!row.refresh_token_enc) throw authError('AUTH_NO_REFRESH_TOKEN', 'No refresh token is stored for this provider.')
      let refreshToken
      try {
        refreshToken = await this.credentialStore.decrypt(row.refresh_token_enc)
      } catch {
        throw authError('AUTH_REFRESH_FAILED', 'The stored refresh token could not be decrypted.')
      }
      try {
        const tokens = await this.oauth.refresh(type, refreshToken, { signal })
        const nowIso = new Date(this.now()).toISOString()
        const next = {
          ...row,
          access_token_enc: tokens.accessTokenEnc,
          refresh_token_enc: tokens.refreshTokenEnc || row.refresh_token_enc,
          token_type: tokens.tokenType || row.token_type || 'Bearer',
          scope: tokens.scope || row.scope || '',
          expires_at: tokens.expiresAt || null,
          account: tokens.account || row.account || '',
          status: 'signed_in',
          status_message: tokens.account ? `Signed in as ${tokens.account}.` : 'Signed in.',
          updated_at: nowIso,
        }
        await this.store.upsert(next)
        return this.toPublic(next)
      } catch (error) {
        if (error?.code === 'OAUTH_CANCELLED' || signal?.aborted) throw error
        const failed = { ...row, status: 'error', status_message: String(error?.message || error).slice(0, 400), updated_at: new Date(this.now()).toISOString() }
        await this.store.upsert(failed).catch(() => {})
        throw error
      }
    })()
    this.refreshing.set(type, task)
    try {
      return await task
    } finally {
      if (this.refreshing.get(type) === task) this.refreshing.delete(type)
    }
  }

  async accessToken(providerType) {
    const type = String(providerType || '')
    let row = await this.store.get(type)
    if (!row) throw authError('AUTH_NOT_SIGNED_IN', 'Sign in to this provider first.')
    if (!row.access_token_enc) throw authError('AUTH_NOT_SIGNED_IN', 'No access token is stored. Sign in again.')
    const expiresAt = parseTime(row.expires_at)
    if (expiresAt !== null && expiresAt - this.now() <= this.refreshWindowMs) {
      if (row.refresh_token_enc) {
        try {
          await this.refresh(type)
          row = await this.store.get(type)
        } catch (error) {
          if (expiresAt > this.now()) {
            // The current token has not expired yet; keep using it.
          } else {
            throw authError('AUTH_REFRESH_FAILED', `Silent token refresh failed: ${String(error?.message || error).slice(0, 300)}`)
          }
        }
      } else if (expiresAt <= this.now()) {
        throw authError('AUTH_EXPIRED', 'The provider session expired and no refresh token is available. Sign in again.')
      }
    }
    try {
      return await this.credentialStore.decrypt(row.access_token_enc)
    } catch {
      throw authError('AUTH_DECRYPT_FAILED', 'The stored access token could not be decrypted.')
    }
  }

  async disconnect(providerType) {
    const type = String(providerType || '')
    await this.store.delete(type)
    return this.get(type)
  }

  async refreshExpiredOnStartup() {
    const rows = await this.store.list()
    const results = []
    for (const row of rows) {
      if (row.status !== 'signed_in' || !row.refresh_token_enc) continue
      const expiresAt = parseTime(row.expires_at)
      const needsRefresh = expiresAt === null ? true : expiresAt - this.now() <= this.refreshWindowMs
      if (!needsRefresh) continue
      try {
        results.push({ providerType: row.provider_type, ok: true, state: await this.refresh(row.provider_type) })
      } catch (error) {
        results.push({ providerType: row.provider_type, ok: false, message: String(error?.message || error) })
      }
    }
    return results
  }
}

module.exports = { ProviderAuthService, authError }
