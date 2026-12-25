import type { Auth } from 'firebase/auth'
import {
  collection, doc, getDocFromServer, getDocsFromServer, getFirestore,
  runTransaction, serverTimestamp, Timestamp,
} from 'firebase/firestore'
import { backupJson, importPlan, meterData, parseBackup, sameMeter, sameReading, type Backup } from './backupModel.ts'
import { readMeter, type Meter } from './meterModel.ts'
import { readReading, type Reading } from './readingModel.ts'

export async function loadBackup(auth: Auth): Promise<Backup> {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Sign in before exporting.')
  const db = getFirestore(auth.app)
  const root = doc(db, 'households', 'apartment')
  // Meters cannot be deleted by clients. Fetching them after readings includes
  // any newly created meter referenced by the exported readings.
  const readings = await getDocsFromServer(collection(root, 'readings'))
  const meters = await getDocsFromServer(collection(root, 'meters'))
  const household = await getDocFromServer(root)
  if (auth.currentUser?.uid !== uid) throw new Error('Your account changed. Try again after signing in.')
  if (!household.exists()) throw new Error('Household not found.')
  const data = household.data()
  const backup: Backup = {
    format: 'apartment-backup', version: 1, exportedAt: new Date().toISOString(),
    household: {
      id: 'apartment', name: typeof data.name === 'string' ? data.name : 'Our apartment',
      ...(data.createdAt instanceof Timestamp ? { createdAt: data.createdAt } : {}),
    },
    meters: meters.docs.map(item => readMeter(item.id, item.data())),
    readings: readings.docs.map(item => readReading(item.id, item.data())),
  }
  return parseBackup(backupJson(backup))
}

export type ImportProgress = { meters: number; readings: number }

// Five records keep rule-document lookups within transaction limits even
// without relying on repeated membership/meter lookups being cached.
const importBatchSize = 5

export async function importBackup(
  auth: Auth, backup: Backup, signal: AbortSignal, onProgress: (progress: ImportProgress) => void,
) {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Sign in before importing.')
  const progress: ImportProgress = { meters: 0, readings: 0 }
  const db = getFirestore(auth.app)
  const root = doc(db, 'households', 'apartment')

  function checkSession() {
    signal.throwIfAborted()
    if (auth.currentUser?.uid !== uid) throw new Error('Your account changed. Sign in and retry the same file.')
  }

  async function addBatch(items: Meter[] | Reading[], kind: 'meters' | 'readings') {
    checkSession()
    const references = items.map(item => doc(collection(root, kind), item.id))
    const added = await runTransaction(db, async transaction => {
      const snapshots = await Promise.all(references.map(reference => transaction.get(reference)))
      checkSession()
      let count = 0
      snapshots.forEach((snapshot, index) => {
        const item = items[index]
        if (snapshot.exists()) {
          const matches = kind === 'meters'
            ? sameMeter(item as Meter, readMeter(snapshot.id, snapshot.data()))
            : sameReading(item as Reading, readReading(snapshot.id, snapshot.data()))
          if (!matches) throw new Error(`Conflicting ${kind} record ${item.id}. Review the backup and current data.`)
          return
        }
        if (kind === 'meters') {
          transaction.set(references[index], meterData(item as Meter))
        } else {
          const reading = item as Reading
          transaction.set(references[index], {
            meterId: reading.meterId, readingDate: reading.readingDate, value: reading.value,
            unit: reading.unit, kind: reading.kind,
            createdBy: uid, updatedBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
            source: reading.source ?? {
              createdBy: reading.createdBy, updatedBy: reading.updatedBy,
              createdAt: reading.createdAt, updatedAt: reading.updatedAt,
            },
          })
        }
        count += 1
      })
      return count
    })
    progress[kind] += added
    onProgress({ ...progress })
  }

  try {
    checkSession()
    // Refresh the preview before any writes. Each batch also rechecks conflicts
    // transactionally, including changes made after this initial preview.
    const current = await loadBackup(auth)
    checkSession()
    const plan = importPlan(backup, current.meters, current.readings)
    if (plan.conflicts.length) throw new Error('Import conflicts detected. Review the preview again.')
    for (let index = 0; index < plan.missingMeters.length; index += importBatchSize) {
      await addBatch(plan.missingMeters.slice(index, index + importBatchSize), 'meters')
    }
    for (let index = 0; index < plan.missingReadings.length; index += importBatchSize) {
      await addBatch(plan.missingReadings.slice(index, index + importBatchSize), 'readings')
    }
    return progress
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Check your connection and permissions.'
    throw new Error(`Import stopped. Confirmed additions: ${progress.meters} meters and ${progress.readings} readings. ${message} Retry the same file to resume.`, { cause: error })
  }
}
