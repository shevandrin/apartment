import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import type { Auth } from 'firebase/auth'
import { backupJson, importPlan, parseBackup, readingsCsv, type Backup } from './backupModel'
import { importBackup, loadBackup } from './backupStore'
import { useOnline } from './useOnline'

type Preview = { backup: Backup; plan: ReturnType<typeof importPlan> }

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function Backups({ auth }: { auth: Auth }) {
  const online = useOnline()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const operation = useRef<AbortController | null>(null)

  useEffect(() => () => operation.current?.abort(), [])

  function start() {
    if (operation.current) return null
    const controller = new AbortController()
    operation.current = controller
    setBusy(true)
    setMessage('')
    setError('')
    return controller
  }

  function finish() {
    operation.current = null
    setBusy(false)
  }

  async function exportData(format: 'json' | 'csv') {
    const controller = start()
    if (!controller) return
    try {
      const backup = await loadBackup(auth)
      controller.signal.throwIfAborted()
      const date = backup.exportedAt.slice(0, 10)
      download(`apartment-${date}.${format}`,
        format === 'json' ? backupJson(backup) : readingsCsv(backup),
        format === 'json' ? 'application/json' : 'text/csv;charset=utf-8')
      setMessage('Export prepared. Check your browser downloads.')
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Export failed.')
    } finally {
      finish()
    }
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const controller = start()
    if (!controller) return
    setPreview(null)
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('Choose a JSON backup smaller than 20 MB.')
      const backup = parseBackup(await file.text())
      const current = await loadBackup(auth)
      controller.signal.throwIfAborted()
      setPreview({ backup, plan: importPlan(backup, current.meters, current.readings) })
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Could not validate this backup.')
    } finally {
      finish()
    }
  }

  async function restore() {
    if (!preview) return
    const controller = start()
    if (!controller) return
    try {
      const added = await importBackup(auth, preview.backup, controller.signal, progress => {
        if (!controller.signal.aborted) setMessage(`Imported ${progress.meters} meters and ${progress.readings} readings…`)
      })
      controller.signal.throwIfAborted()
      setMessage(`Import complete. Added ${added.meters} meters and ${added.readings} readings.`)
      setPreview(null)
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Import failed. Retry the same file to resume.')
    } finally {
      finish()
    }
  }

  return (
    <details className="backup-settings">
      <summary>Backups and export</summary>
      <p>Exports download the household profile, meters and readings from Firebase.
        Membership is managed in Firebase Console. Store backups privately because they contain account IDs.</p>
      <div className="actions">
        <button type="button" disabled={busy || !online} onClick={() => exportData('json')}>Export JSON backup</button>
        <button type="button" disabled={busy || !online} onClick={() => exportData('csv')}>Export readings CSV</button>
      </div>
      <label>Choose JSON backup to preview
        <input type="file" accept=".json,application/json" disabled={busy || !online} onChange={chooseFile} />
      </label>
      <p>Import adds missing meters and readings using their saved IDs. Matching records are skipped.
        Conflicting records require review. The household profile and membership are managed in Firebase Console.</p>
      {preview && (
        <section aria-label="Import preview">
          <h3>Import preview</h3>
          <p>Household in file: {preview.backup.household.name}</p>
          <p>Exported on {preview.backup.exportedAt}</p>
          <p>Add {preview.plan.missingMeters.length} meters and {preview.plan.missingReadings.length} readings.
            Skip {preview.plan.skipped} matching records.</p>
          <p>Restored readings record your account as the importer. Source attribution from the file is retained separately.</p>
          {preview.plan.conflicts.length > 0 && (
            <>
              <p role="alert">{preview.plan.conflicts.length} conflicting IDs. Review the backup before importing.</p>
              <ul>{preview.plan.conflicts.slice(0, 10).map(conflict => <li key={conflict}>{conflict}</li>)}</ul>
            </>
          )}
          <div className="actions">
            <button type="button"
              disabled={busy || !online || preview.plan.conflicts.length > 0
                || preview.plan.missingMeters.length + preview.plan.missingReadings.length === 0}
              onClick={restore}>Import missing records</button>
            <button type="button" disabled={busy} onClick={() => setPreview(null)}>Cancel preview</button>
          </div>
        </section>
      )}
      {busy && <p role="status">Waiting for Firebase. Keep this page open until the operation completes.</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  )
}
