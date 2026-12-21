import {describe,expect,it,vi} from 'vitest'
import {createCredentialStore} from '../electron/credential-store.cjs'

describe('encrypted provider credentials',()=>{
 it('stores encrypted bytes and returns the plaintext only to the main-process caller',async()=>{
  const safeStorage={encryptStringAsync:vi.fn(async(value:string)=>Buffer.from(`cipher:${value}`)),decryptStringAsync:vi.fn(async(value:Buffer)=>value.toString().replace('cipher:','')),isAsyncEncryptionAvailable:vi.fn(async()=>true)}
  const vault=createCredentialStore(safeStorage),encoded=await vault.encrypt('private-api-key')
  expect(encoded).not.toContain('private-api-key');await expect(vault.decrypt(encoded!)).resolves.toBe('private-api-key')
 })
 it('refuses insecure fallback when OS encryption is unavailable',async()=>{
  const vault=createCredentialStore({isAsyncEncryptionAvailable:async()=>false,isEncryptionAvailable:()=>false})
  await expect(vault.encrypt('private')).rejects.toThrow(/will not save/)
 })
})
