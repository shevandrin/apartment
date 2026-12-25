import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { enableMultiTabIndexedDbPersistence, getFirestore } from 'firebase/firestore'
import { offlineCacheEnabled } from './offlineAccess'

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim(),
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim(),
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim(),
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim(),
}

export const auth = config.apiKey && config.authDomain && config.projectId && config.appId
  ? getAuth(initializeApp(config))
  : null

// Finish persistence setup before starting household queries.
async function configureOfflineStorage(): Promise<'disabled' | 'persistent' | 'memory'> {
  if (!auth || !offlineCacheEnabled()) return 'disabled'
  try {
    await enableMultiTabIndexedDbPersistence(getFirestore(auth.app))
    return 'persistent'
  } catch {
    return 'memory'
  }
}

export const offlineReady = configureOfflineStorage()
