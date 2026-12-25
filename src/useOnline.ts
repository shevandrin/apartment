import { useSyncExternalStore } from 'react'

type FirebaseConnection = 'checking' | 'online' | 'offline'
let firebaseConnection: FirebaseConnection = 'checking'
const listeners = new Set<() => void>()

export function reportFirebaseConnection(status: FirebaseConnection) {
  if (firebaseConnection === status) return
  firebaseConnection = status
  listeners.forEach(callback => callback())
}

export function connectionStatus(browserOnline: boolean) {
  return browserOnline ? firebaseConnection : 'offline'
}

function subscribe(callback: () => void) {
  listeners.add(callback)
  window.addEventListener('online', callback)
  window.addEventListener('offline', callback)
  return () => {
    listeners.delete(callback)
    window.removeEventListener('online', callback)
    window.removeEventListener('offline', callback)
  }
}

export function useConnectionStatus() {
  return useSyncExternalStore(subscribe, () => connectionStatus(navigator.onLine), () => 'checking')
}

export function useBrowserOnline() {
  return useSyncExternalStore(subscribe, () => navigator.onLine, () => true)
}

export function useOnline() {
  return useConnectionStatus() === 'online'
}
