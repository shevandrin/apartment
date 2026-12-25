import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import { useOnline } from './useOnline'
import { FirebaseError } from 'firebase/app'
import type { Auth } from 'firebase/auth'
import {
  collection, doc, getFirestore, onSnapshot, query, runTransaction,
  serverTimestamp, where,
} from 'firebase/firestore'
import {
  consumption, dateInput, parseDate, readReading, sortReadings, todayInput,
  type Reading, type ReadingKind,
} from './readingModel'

const ReadingStatistics = lazy(() => import('./ReadingStatistics').catch(() => ({
  default: function StatisticsUnavailable() {
    return <p>Statistics could not be loaded. Reconnect and reload the page to try again.</p>
  },
})))

type Values = { date: string; value: number; kind: ReadingKind }

function ReadingForm({ reading, unit, busy, onSave, onCancel }: {
  reading: Reading | null
  unit: string
  busy: boolean
  onSave: (values: Values) => void
  onCancel: () => void
}) {
  const online = useOnline()
  const [date, setDate] = useState(reading ? dateInput(reading.readingDate) : todayInput())
  const [value, setValue] = useState(reading ? String(reading.value) : '')
  const [kind, setKind] = useState<ReadingKind>(reading?.kind ?? 'regular')
  const [error, setError] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const numeric = Number(value.replace(',', '.'))
    try {
      parseDate(date)
      if (!value.trim() || !Number.isFinite(numeric) || numeric < 0 || numeric > 1e12) {
        throw new Error('Enter a nonnegative number up to 1,000,000,000,000.')
      }
      setError('')
      onSave({ date, value: numeric, kind })
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Check the reading.')
    }
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <legend>{reading ? 'Edit reading' : 'Add reading'}</legend>
        <label>Date
          <input type="date" required min="1970-01-01" max="2100-01-01" value={date}
            onChange={event => setDate(event.target.value)} />
        </label>
        <label>Reading ({reading?.unit ?? unit})
          <input type="text" inputMode="decimal" required value={value}
            onChange={event => setValue(event.target.value)} />
        </label>
        <label>Counter event
          <select value={kind} onChange={event => setKind(event.target.value as ReadingKind)}>
            <option value="regular">Regular reading</option>
            <option value="reset">First reading after a counter reset</option>
            <option value="replacement">First reading on a replacement meter</option>
          </select>
        </label>
        <p>A reset or replacement starts a new baseline. Consumption across that boundary is unavailable.</p>
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button type="submit" disabled={!online}>Save reading</button>
          <button type="button" onClick={onCancel}>Cancel</button>
        </div>
      </fieldset>
    </form>
  )
}

function operationError(error: unknown) {
  if (error instanceof FirebaseError) {
    return error.code === 'permission-denied'
      ? 'Reading access was denied. Ask the administrator to check the published reading rules. (permission-denied)'
      : `Could not complete the request. Check your connection and try again. (${error.code})`
  }
  return error instanceof Error ? error.message : 'Could not complete the request.'
}

export default function Readings({ auth, meterId, unit, active, view = 'history' }: {
  auth: Auth; meterId: string; unit: string; active: boolean
  view?: 'summary' | 'history'
}) {
  const online = useOnline()
  const [readings, setReadings] = useState<Reading[]>([])
  const [loaded, setLoaded] = useState(false)
  const [cached, setCached] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [sync, setSync] = useState('Loading readings…')
  const [editing, setEditing] = useState<Reading | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Reading | null>(null)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const pending = useRef(false)
  const newId = useRef<string | null>(null)
  const db = getFirestore(auth.app)
  const readingsRef = collection(db, 'households', 'apartment', 'readings')

  useEffect(() => onSnapshot(
    query(collection(db, 'households', 'apartment', 'readings'), where('meterId', '==', meterId)),
    { includeMetadataChanges: true },
    snapshot => {
      try {
        setReadings(sortReadings(snapshot.docs.map(item =>
          readReading(item.id, item.data({ serverTimestamps: 'estimate' })),
        )))
        setLoaded(true)
        setCached(snapshot.metadata.fromCache)
        setLoadError('')
        setSync(snapshot.metadata.hasPendingWrites ? 'Changes pending synchronization.'
          : snapshot.metadata.fromCache ? 'Cached readings. Waiting for connection…' : 'Readings synchronized.')
      } catch {
        setReadings([])
        setLoaded(false)
        setLoadError('Stored reading data is invalid. Ask the administrator to check it.')
      }
    },
    error => {
      setReadings([])
      setLoaded(false)
      setLoadError(operationError(error))
      setSync('Loading readings stopped.')
    },
  ), [db, meterId, attempt])

  async function changeReading(values: Values | null, original: Reading | null) {
    if (pending.current) return
    if (!online) {
      setError('Reconnect to save or delete a reading.')
      return
    }
    const user = auth.currentUser
    if (!user) return
    pending.current = true
    setBusy(true)
    setError('')
    const id = original?.id ?? newId.current
    try {
      if (!id) throw new Error('Reopen the reading form and try again.')
      const reference = doc(readingsRef, id)
      await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(reference)
        if (original) {
          if (!snapshot.exists()
            || !readReading(snapshot.id, snapshot.data()).updatedAt.isEqual(original.updatedAt)) {
            throw new Error('This reading changed on another device. Cancel and reopen it before trying again.')
          }
        } else if (snapshot.exists()) {
          throw new Error('This reading already exists. Cancel to see the saved record.')
        }
        if (values === null) {
          transaction.delete(reference)
          return
        }
        const data = {
          meterId, readingDate: parseDate(values.date), value: values.value,
          kind: values.kind, unit: original?.unit ?? unit,
          updatedBy: user.uid, updatedAt: serverTimestamp(),
        }
        if (original) {
          transaction.update(reference, data)
        } else {
          transaction.set(reference, {
            ...data, createdBy: user.uid, createdAt: serverTimestamp(),
          })
        }
      })
      setEditing(null)
      setDeleting(null)
      newId.current = null
    } catch (error) {
      setError(operationError(error))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  const latest = readings.at(-1)
  const previous = readings.at(-2)
  const interval = latest ? consumption(previous, latest) : null

  return (
    <section aria-label={view === 'summary' ? 'Latest reading' : 'Reading history'}>
      {view === 'history' && <h4>Readings</h4>}
      {view === 'summary' && loaded && latest && interval && (
        <div className="reading-summary">
          <p>Latest reading</p>
          <p className="reading-value">{latest.value} <span>{latest.unit}</span></p>
          <p><time dateTime={dateInput(latest.readingDate)}>{dateInput(latest.readingDate)}</time></p>
          {interval.value === null ? <p>{interval.explanation}</p> : (
            <>
              <p>Consumption since previous reading</p>
              <p className="consumption-value">{interval.value} {latest.unit}</p>
              <p>{previous && dateInput(previous.readingDate)} – {dateInput(latest.readingDate)}</p>
            </>
          )}
        </div>
      )}
      <p role="status">{busy ? 'Waiting for server confirmation…' : sync}</p>
      {loadError && <p role="alert">{loadError}</p>}
      {loadError && <button type="button" onClick={() => setAttempt(attempt + 1)}>Retry readings</button>}
      {error && <p role="alert">{error}</p>}
      {loaded && readings.length === 0 && <p>{cached ? 'No cached readings available. Reconnect to load them.' : 'No readings yet.'}</p>}
      {view === 'history' && loaded && (
        <Suspense fallback={<p role="status">Loading statistics…</p>}>
          <ReadingStatistics readings={readings} />
        </Suspense>
      )}
      <ol className="readings" hidden={view !== 'history'}>
        {readings.map((reading, index) => {
          const interval = consumption(readings[index - 1], reading)
          return (
            <li key={reading.id}>
              <p><time dateTime={dateInput(reading.readingDate)}>{dateInput(reading.readingDate)}</time>
                {' · '}{reading.value} {reading.unit}</p>
              <p>{interval.value === null ? interval.explanation
                : `Consumption since ${dateInput(readings[index - 1].readingDate)}: ${interval.value} ${reading.unit}`}</p>
              <p><small>Created by {reading.createdBy}<br />Last modified by {reading.updatedBy}
                {reading.source && <><br />Source creator (from backup): {reading.source.createdBy}</>}
              </small></p>
              <div className="actions">
                <button type="button" disabled={editing !== null || deleting !== null || busy}
                  onClick={() => { setError(''); setEditing(reading) }}>Edit reading</button>
                <button type="button" disabled={editing !== null || deleting !== null || busy}
                  onClick={() => { setError(''); setDeleting(reading) }}>Delete reading</button>
              </div>
            </li>
          )
        })}
      </ol>
      {deleting && (
        <div role="group" aria-label="Confirm deletion">
          <p>Delete the reading from {dateInput(deleting.readingDate)} ({deleting.value} {deleting.unit})?
            This changes the consumption intervals around this reading.</p>
          <div className="actions">
            <button type="button" disabled={busy || !online} onClick={() => changeReading(null, deleting)}>Confirm delete</button>
            <button type="button" disabled={busy} onClick={() => { setDeleting(null); setError('') }}>Cancel</button>
          </div>
        </div>
      )}
      {loaded && active && editing === null && deleting === null && (
        <button type="button" disabled={busy} onClick={() => {
          newId.current = doc(readingsRef).id
          setError('')
          setEditing('new')
        }}>Add reading</button>
      )}
      {editing !== null && <ReadingForm
        key={editing === 'new' ? 'new' : editing.id}
        reading={editing === 'new' ? null : editing} unit={unit} busy={busy}
        onSave={values => changeReading(values, editing === 'new' ? null : editing)}
        onCancel={() => { setEditing(null); setError(''); newId.current = null }} />}
    </section>
  )
}
