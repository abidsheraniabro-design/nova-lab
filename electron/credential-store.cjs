function createCredentialStore(safeStorage){
 async function encrypt(value){if(!String(value||'').trim())return null;try{if(typeof safeStorage.encryptStringAsync==='function'&&await safeStorage.isAsyncEncryptionAvailable())return(await safeStorage.encryptStringAsync(value)).toString('base64');if(typeof safeStorage.encryptString==='function'&&safeStorage.isEncryptionAvailable())return safeStorage.encryptString(value).toString('base64')}catch{}throw new Error('Secure credential storage is unavailable. NOVA LAB will not save this key on this device.')}
 async function decrypt(encoded){try{const bytes=Buffer.from(encoded,'base64');if(typeof safeStorage.decryptStringAsync==='function')return await safeStorage.decryptStringAsync(bytes);if(typeof safeStorage.decryptString==='function')return safeStorage.decryptString(bytes)}catch{}throw new Error('Credential decryption failed. Re-enter the provider key to reconnect.')}
 return{encrypt,decrypt}
}
module.exports={createCredentialStore}
