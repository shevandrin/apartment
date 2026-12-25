import { useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'

export default function PwaStatus() {
  const [error, setError] = useState('')
  const [updating, setUpdating] = useState(false)
  const {
    offlineReady: [offlineReady, setOfflineReady],
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError() {
      setError('Offline app files could not be prepared. Reconnect and reload the page to try again.')
    },
  })

  async function update() {
    if (!window.confirm('Save changes in every open Apartment tab first. Update and reload now?')) return
    setUpdating(true)
    setError('')
    try {
      await updateServiceWorker(true)
    } catch {
      setError('The update could not be applied. Reconnect and reload when your changes are saved.')
      setUpdating(false)
    }
  }

  return (
    <section className="pwa-status" aria-label="App installation and updates">
      {needRefresh && (
        <div role="status">
          <p>An Apartment update is ready. Save changes in all open tabs before updating.</p>
          <div className="actions">
            <button type="button" disabled={updating} onClick={update}>Update and reload</button>
            <button type="button" disabled={updating} onClick={() => setNeedRefresh(false)}>Later</button>
          </div>
        </div>
      )}
      {offlineReady && (
        <div role="status">
          <p>App files are ready for offline use. Enable Offline access on this device to save household data too.</p>
          <button type="button" onClick={() => setOfflineReady(false)}>Dismiss</button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <details>
        <summary>Install Apartment</summary>
        <p>On iPhone, open Apartment in Safari, choose Share, then Add to Home Screen.
          On Android, open your browser menu and choose Install app or Add to Home screen.</p>
        <p>Before going offline, sign in, enable offline access on this trusted device,
          and wait for household data to synchronize.</p>
      </details>
    </section>
  )
}
