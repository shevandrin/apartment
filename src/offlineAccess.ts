const preferenceKey = 'apartment.offline-cache'

export function offlineCacheEnabled() {
  try {
    return localStorage.getItem(preferenceKey) === 'enabled'
  } catch {
    return false
  }
}

export function enableOfflineCache() {
  localStorage.setItem(preferenceKey, 'enabled')
}

function receiptKey(projectId: string, uid: string) {
  return `apartment.verified-household.${projectId}.${uid}`
}

export function rememberHouseholdAccess(projectId: string, uid: string) {
  if (!offlineCacheEnabled()) return
  try {
    localStorage.setItem(receiptKey(projectId, uid), String(Date.now()))
  } catch {
    // Online access continues if browser storage is unavailable.
  }
}

export function lastVerifiedAccess(projectId: string, uid: string) {
  if (!offlineCacheEnabled()) return null
  try {
    const value = Number(localStorage.getItem(receiptKey(projectId, uid)))
    return Number.isFinite(value) && value > 0 ? value : null
  } catch {
    return null
  }
}

export function forgetHouseholdAccess(projectId: string, uid: string) {
  try {
    localStorage.removeItem(receiptKey(projectId, uid))
  } catch {
    // Signing out must still work when browser storage is unavailable.
  }
}
