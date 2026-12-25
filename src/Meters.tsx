import { useEffect, useState, type FormEvent } from 'react'
import Readings from './Readings'
import { useOnline } from './useOnline'
import type { Auth } from 'firebase/auth'
import {
  collection, doc, getFirestore, onSnapshot, setDoc, updateDoc,
} from 'firebase/firestore'

import { meterTypes as types, readMeter, type Meter } from './meterModel'

type MeterValues = Omit<Meter, 'id'>

const emptyMeter: MeterValues = {
  name: '', type: 'electricity', unit: 'kWh', location: '', active: true,
}

function defaultUnit(type: Meter['type']) {
  return type === 'electricity' ? 'kWh' : type === 'heating' ? 'units' : 'm³'
}

function MeterForm({ meter, busy, onSave, onCancel }: {
  meter: MeterValues
  busy: boolean
  onSave: (values: MeterValues) => void
  onCancel: () => void
}) {
  const online = useOnline()
  const [values, setValues] = useState(meter)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cleaned = {
      name: values.name.trim(),
      type: values.type,
      unit: values.unit.trim(),
      location: values.location.trim(),
      active: values.active,
    }
    if (cleaned.name && cleaned.unit) onSave(cleaned)
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <legend>Meter details</legend>
        <label>Name
          <input required maxLength={100} value={values.name}
            onChange={event => setValues({ ...values, name: event.target.value })} />
        </label>
        <label>Type
          <select value={values.type} onChange={event => {
            const type = event.target.value as Meter['type']
            setValues({ ...values, type, unit: defaultUnit(type) })
          }}>
            {Object.entries(types).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <label>Unit
          <input required maxLength={30} readOnly={values.type !== 'heating'} value={values.unit}
            onChange={event => setValues({ ...values, unit: event.target.value })} />
        </label>
        <label>Location (optional)
          <input maxLength={150} value={values.location}
            onChange={event => setValues({ ...values, location: event.target.value })} />
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={values.active}
            onChange={event => setValues({ ...values, active: event.target.checked })} />
          Active
        </label>
        <div className="actions">
          <button type="submit" disabled={!online}>Save meter</button>
          <button type="button" onClick={onCancel}>Cancel</button>
        </div>
      </fieldset>
    </form>
  )
}

export default function Meters({ auth }: { auth: Auth }) {
  const online = useOnline()
  const [view, setView] = useState<'dashboard' | 'manage'>('dashboard')
  const [meters, setMeters] = useState<Meter[]>([])
  const [loaded, setLoaded] = useState(false)
  const [cached, setCached] = useState(true)
  const [error, setError] = useState('')
  const [sync, setSync] = useState('Connecting…')
  const [editing, setEditing] = useState<Meter | 'new' | null>(null)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => onSnapshot(
    collection(getFirestore(auth.app), 'households', 'apartment', 'meters'),
    { includeMetadataChanges: true },
    snapshot => {
      try {
        setMeters(snapshot.docs.map(item => readMeter(item.id, item.data()))
          .sort((a, b) => a.name.localeCompare(b.name)))
      } catch {
        setMeters([])
        setLoaded(false)
        setError('Some meter data is invalid. Ask the administrator to check the stored meters.')
        return
      }
      setLoaded(true)
      setCached(snapshot.metadata.fromCache)
      setSync(snapshot.metadata.hasPendingWrites
        ? 'Changes pending synchronization.'
        : snapshot.metadata.fromCache ? 'Cached data. Waiting for connection…' : 'Synchronized.')
      setError('')
    },
    error => {
      setMeters([])
      setLoaded(false)
      setSync('Meter loading stopped.')
      setError(error.code === 'permission-denied'
        ? 'Access to meters was denied. Ask the administrator to check the published meter access rules. (permission-denied)'
        : `Could not load meters. Check your connection and try again. (${error.code})`)
    },
  ), [auth, attempt])

  async function save(values: MeterValues) {
    if (busy || editing === null) return
    if (!online) {
      setError('Reconnect to save this meter.')
      return
    }
    const metersRef = collection(getFirestore(auth.app), 'households', 'apartment', 'meters')
    const reference = editing === 'new' ? doc(metersRef) : doc(metersRef, editing.id)
    setBusy(true)
    setError('')
    try {
      if (editing === 'new') {
        await setDoc(reference, values)
      } else {
        await updateDoc(reference, values)
      }
      setEditing(null)
    } catch {
      setError('Could not save this meter. Check your connection and permissions, then try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="meters-heading">
      <nav className="actions section-nav" aria-label="Household sections">
        <button type="button" aria-pressed={view === 'dashboard'} disabled={editing !== null}
          onClick={() => setView('dashboard')}>Dashboard</button>
        <button type="button" aria-pressed={view === 'manage'} disabled={editing !== null}
          onClick={() => setView('manage')}>Meters &amp; history</button>
      </nav>
      <h2 id="meters-heading">{view === 'dashboard' ? 'Dashboard' : 'Meters & history'}</h2>
      <p role="status">{busy ? 'Saving meter. Waiting for server confirmation…' : sync}</p>
      {error && <p role="alert">{error}</p>}
      {!loaded && <button type="button" onClick={() => setAttempt(attempt + 1)}>Retry loading meters</button>}
      {loaded && meters.length === 0 && <p>{cached ? 'No cached meters available. Reconnect to load them.' : 'No meters yet. Add your first meter in Meters & history.'}</p>}
      {loaded && meters.length > 0 && view === 'dashboard' && !meters.some(meter => meter.active)
        && <p>No active meters. Activate a meter in Meters &amp; history.</p>}
      <ul className="meters">
        {meters.map(meter => (
          <li key={meter.id} hidden={view === 'dashboard' && !meter.active}>
            <h3>{meter.name}</h3>
            <p>{types[meter.type]} · {meter.unit} · {meter.active ? 'Active' : 'Inactive'}</p>
            {meter.location && <p>{meter.location}</p>}
            {view === 'manage' && <button type="button" disabled={editing !== null}
              onClick={() => setEditing(meter)}>Edit meter</button>}
            <Readings auth={auth} meterId={meter.id} unit={meter.unit} active={meter.active}
              view={view === 'dashboard' ? 'summary' : 'history'} />
          </li>
        ))}
      </ul>
      {view === 'manage' && editing === null && <button type="button" disabled={!loaded} onClick={() => setEditing('new')}>Add meter</button>}
      {editing !== null && <MeterForm
        key={editing === 'new' ? 'new' : editing.id}
        meter={editing === 'new' ? emptyMeter : editing}
        busy={busy} onSave={save} onCancel={() => setEditing(null)} />}
    </section>
  )
}
