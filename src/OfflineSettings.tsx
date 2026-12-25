import { useEffect, useState } from 'react'
import { offlineReady } from './firebase'
import { enableOfflineCache } from './offlineAccess'

export default function OfflineSettings() {
  const [status, setStatus] = useState<'checking' | 'disabled' | 'persistent' | 'memory'>('checking')
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    offlineReady.then(value => { if (!cancelled) setStatus(value) })
    return () => { cancelled = true }
  }, [])

  function enable() {
    try {
      enableOfflineCache()
      window.location.reload()
    } catch {
      setError('Browser storage is unavailable. Check your browser settings to enable offline access.')
    }
  }

  return (
    <details className="offline-settings">
      <summary>Offline access on this device</summary>
      {status === 'checking' && <p role="status">Checking offline storage…</p>}
      {status === 'disabled' && (
        <>
          <p>Enable saved household data on a trusted device. Cached data stays in this browser after
            sign-out. To erase saved copies, clear this site's data in your browser settings.</p>
          <p>Finish saving any open forms first. Enabling offline access reloads this page.</p>
          <button type="button" onClick={enable}>Enable on this trusted device and reload</button>
        </>
      )}
      {status === 'persistent' && <p>Offline data storage is enabled. Previously loaded data is saved on this device.
        Clear this site's browser data to remove saved copies and turn this setting off.</p>}
      {status === 'memory' && <p role="status">Persistent storage is unavailable in this browser.
        Cached data is available only in the current tab while it stays open.</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  )
}
