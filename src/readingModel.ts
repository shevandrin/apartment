import { Timestamp } from 'firebase/firestore'

export type ReadingKind = 'regular' | 'reset' | 'replacement'

export type ReadingSource = {
  createdBy: string
  updatedBy: string
  createdAt: Timestamp
  updatedAt: Timestamp
}

export type Reading = {
  id: string
  meterId: string
  readingDate: Timestamp
  value: number
  unit: string
  kind: ReadingKind
  createdBy: string
  updatedBy: string
  createdAt: Timestamp
  updatedAt: Timestamp
  source?: ReadingSource
}

export function dateInput(timestamp: Timestamp) {
  return timestamp.toDate().toISOString().slice(0, 10)
}

export function parseDate(value: string) {
  const millis = Date.parse(value + 'T00:00:00.000Z')
  if (!Number.isFinite(millis) || millis < 0 || millis > 4102444800000 || new Date(millis).toISOString().slice(0, 10) !== value) {
    throw new Error('Choose a valid reading date.')
  }
  return Timestamp.fromMillis(millis)
}

export function todayInput() {
  const now = new Date()
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
}

export function readReadingSource(data: unknown): ReadingSource {
  if (
    !data || typeof data !== 'object' || Array.isArray(data)
    || Object.keys(data).length !== 4
    || !('createdBy' in data) || typeof data.createdBy !== 'string'
    || !data.createdBy.length || data.createdBy.length > 128
    || !('updatedBy' in data) || typeof data.updatedBy !== 'string'
    || !data.updatedBy.length || data.updatedBy.length > 128
    || !('createdAt' in data) || !(data.createdAt instanceof Timestamp)
    || !('updatedAt' in data) || !(data.updatedAt instanceof Timestamp)
  ) {
    throw new Error('Invalid imported attribution.')
  }
  return {
    createdBy: data.createdBy, updatedBy: data.updatedBy,
    createdAt: data.createdAt, updatedAt: data.updatedAt,
  }
}

export function readReading(id: string, data: Record<string, unknown>): Reading {
  if (
    typeof data.meterId !== 'string'
    || !(data.readingDate instanceof Timestamp)
    || data.readingDate.toMillis() % 86400000 !== 0
    || typeof data.value !== 'number' || !Number.isFinite(data.value)
    || data.value < 0 || data.value > 1e12
    || typeof data.unit !== 'string'
    || !['regular', 'reset', 'replacement'].includes(String(data.kind))
    || typeof data.createdBy !== 'string' || typeof data.updatedBy !== 'string'
    || !(data.createdAt instanceof Timestamp) || !(data.updatedAt instanceof Timestamp)
  ) {
    throw new Error('Invalid reading data.')
  }
  return {
    id, meterId: data.meterId, readingDate: data.readingDate, value: data.value,
    unit: data.unit, kind: data.kind as ReadingKind,
    createdBy: data.createdBy, updatedBy: data.updatedBy,
    createdAt: data.createdAt, updatedAt: data.updatedAt,
    ...(data.source === undefined ? {} : { source: readReadingSource(data.source) }),
  }
}

export function sortReadings(readings: Reading[]) {
  return [...readings].sort((a, b) =>
    a.readingDate.toMillis() - b.readingDate.toMillis()
    || a.createdAt.toMillis() - b.createdAt.toMillis()
    || a.id.localeCompare(b.id),
  )
}

export function consumption(previous: Reading | undefined, current: Reading) {
  if (!previous) return { value: null, explanation: 'First reading — baseline.' }
  if (current.kind !== 'regular') {
    return { value: null, explanation: current.kind === 'reset'
      ? 'Counter reset — new baseline.' : 'Meter replaced — new baseline.' }
  }
  if (previous.unit !== current.unit) {
    return { value: null, explanation: 'Units changed — consumption unavailable.' }
  }
  if (current.value < previous.value) {
    return { value: null, explanation: 'Value decreased. Correct the readings or mark a reset/replacement.' }
  }
  // Round display noise from floating-point subtraction.
  return { value: Number((current.value - previous.value).toPrecision(12)), explanation: '' }
}
