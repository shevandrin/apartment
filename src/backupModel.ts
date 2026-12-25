import { Timestamp } from 'firebase/firestore'
import { meterTypes, readMeter, type Meter } from './meterModel.ts'
import { dateInput, readReading, readReadingSource, type Reading, type ReadingSource } from './readingModel.ts'

export type Backup = {
  format: 'apartment-backup'
  version: 1
  exportedAt: string
  household: { id: 'apartment'; name: string; createdAt?: Timestamp }
  meters: Meter[]
  readings: Reading[]
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a JSON object.')
  return value as Record<string, unknown>
}

function fields(data: Record<string, unknown>, required: string[], optional: string[] = []) {
  if (required.some(key => !Object.hasOwn(data, key))
    || Object.keys(data).some(key => !required.includes(key) && !optional.includes(key))) {
    throw new Error('The backup contains missing or unexpected fields.')
  }
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
    && new TextEncoder().encode(value).length <= 1500
    && !value.includes('/') && value !== '.' && value !== '..' && !/^__.*__$/.test(value)
}

function timestamp(value: unknown) {
  const data = record(value)
  fields(data, ['seconds', 'nanoseconds'])
  if (!Number.isInteger(data.seconds) || !Number.isInteger(data.nanoseconds)) {
    throw new Error('Invalid timestamp in backup.')
  }
  return new Timestamp(data.seconds as number, data.nanoseconds as number)
}

function source(value: unknown): ReadingSource {
  const data = record(value)
  fields(data, ['createdBy', 'updatedBy', 'createdAt', 'updatedAt'])
  return readReadingSource({
    ...data, createdAt: timestamp(data.createdAt), updatedAt: timestamp(data.updatedAt),
  })
}

export function parseBackup(text: string): Backup {
  const data = record(JSON.parse(text.replace(/^\uFEFF/, '')))
  fields(data, ['format', 'version', 'exportedAt', 'household', 'meters', 'readings'])
  if (data.format !== 'apartment-backup' || data.version !== 1) throw new Error('Unsupported backup format or version.')
  if (typeof data.exportedAt !== 'string' || !Number.isFinite(Date.parse(data.exportedAt))) {
    throw new Error('Invalid export date.')
  }
  const household = record(data.household)
  fields(household, ['id', 'name'], ['createdAt'])
  if (household.id !== 'apartment' || typeof household.name !== 'string') {
    throw new Error('Choose a backup for household apartment.')
  }
  if (!Array.isArray(data.meters) || !Array.isArray(data.readings)) throw new Error('Expected meter and reading arrays.')
  const meters = data.meters.map(value => {
    const item = record(value)
    fields(item, ['id', 'name', 'type', 'unit', 'active'], ['location'])
    if (!validId(item.id)) throw new Error('Invalid meter ID.')
    const meter = readMeter(item.id, item)
    if (!meter.name.trim() || meter.name.length > 100 || !meter.unit.trim()
      || meter.unit.length > 30 || meter.location.length > 150
      || (meter.type === 'electricity' && meter.unit !== 'kWh')
      || (['coldWater', 'hotWater'].includes(meter.type) && meter.unit !== 'm³')) {
      throw new Error('Invalid meter name, unit or location.')
    }
    return meter
  })
  const meterIds = new Set(meters.map(meter => meter.id))
  if (meterIds.size !== meters.length) throw new Error('Duplicate meter IDs in backup.')
  const readings = data.readings.map(value => {
    const item = record(value)
    fields(item, ['id', 'meterId', 'readingDate', 'value', 'unit', 'kind', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt'], ['source'])
    if (!validId(item.id) || !validId(item.meterId) || !meterIds.has(item.meterId)) {
      throw new Error('Invalid reading ID or missing referenced meter.')
    }
    const reading = readReading(item.id, {
      ...item, readingDate: timestamp(item.readingDate),
      createdAt: timestamp(item.createdAt), updatedAt: timestamp(item.updatedAt),
      ...(item.source === undefined ? {} : { source: source(item.source) }),
    })
    if (reading.readingDate.seconds < 0 || reading.readingDate.toMillis() > 4102444800000
      || reading.readingDate.nanoseconds !== 0 || !reading.unit.trim() || reading.unit.length > 30
      || !reading.createdBy.length || reading.createdBy.length > 128
      || !reading.updatedBy.length || reading.updatedBy.length > 128) {
      throw new Error('Invalid reading date, unit or attribution.')
    }
    return reading
  })
  if (new Set(readings.map(reading => reading.id)).size !== readings.length) {
    throw new Error('Duplicate reading IDs in backup.')
  }
  return {
    format: 'apartment-backup', version: 1, exportedAt: data.exportedAt,
    household: {
      id: 'apartment', name: household.name,
      ...(household.createdAt === undefined ? {} : { createdAt: timestamp(household.createdAt) }),
    },
    meters, readings,
  }
}

function time(value: Timestamp) {
  return { seconds: value.seconds, nanoseconds: value.nanoseconds }
}

function sourceJson(value: ReadingSource) {
  return {
    createdBy: value.createdBy, updatedBy: value.updatedBy,
    createdAt: time(value.createdAt), updatedAt: time(value.updatedAt),
  }
}

export function backupJson(backup: Backup) {
  return JSON.stringify({
    ...backup,
    household: {
      ...backup.household,
      ...(backup.household.createdAt ? { createdAt: time(backup.household.createdAt) } : {}),
    },
    readings: backup.readings.map(reading => ({
      ...reading, readingDate: time(reading.readingDate),
      createdAt: time(reading.createdAt), updatedAt: time(reading.updatedAt),
      ...(reading.source ? { source: sourceJson(reading.source) } : {}),
    })),
  }, null, 2)
}

export function meterData(meter: Meter) {
  return { name: meter.name, type: meter.type, unit: meter.unit, location: meter.location, active: meter.active }
}

export function sameMeter(a: Meter, b: Meter) {
  return JSON.stringify(meterData(a)) === JSON.stringify(meterData(b))
}

export function sameReading(a: Reading, b: Reading) {
  return a.meterId === b.meterId && a.readingDate.isEqual(b.readingDate)
    && a.value === b.value && a.unit === b.unit && a.kind === b.kind
}

export function importPlan(backup: Backup, meters: Meter[], readings: Reading[]) {
  const existingMeters = new Map(meters.map(meter => [meter.id, meter]))
  const existingReadings = new Map(readings.map(reading => [reading.id, reading]))
  const missingMeters = backup.meters.filter(meter => !existingMeters.has(meter.id))
  const missingReadings = backup.readings.filter(reading => !existingReadings.has(reading.id))
  const conflicts = [
    ...backup.meters.filter(meter => {
      const existing = existingMeters.get(meter.id)
      return existing && !sameMeter(meter, existing)
    }).map(meter => 'Meter ' + meter.id),
    ...backup.readings.filter(reading => {
      const existing = existingReadings.get(reading.id)
      return existing && !sameReading(reading, existing)
    }).map(reading => 'Reading ' + reading.id),
  ]
  return {
    missingMeters, missingReadings, conflicts,
    skipped: backup.meters.length + backup.readings.length - missingMeters.length - missingReadings.length - conflicts.length,
  }
}

function csvCell(value: string) {
  const safe = /^[\s]*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value) ? "'" + value : value
  return '"' + safe.replace(/"/g, '""') + '"'
}

export function readingsCsv(backup: Backup) {
  const meters = new Map(backup.meters.map(meter => [meter.id, meter]))
  const rows = [
    ['reading_id', 'meter_id', 'meter_name', 'meter_type', 'date', 'value', 'unit', 'counter_event', 'created_by', 'created_at', 'updated_by', 'updated_at', 'source_created_by'],
    ...backup.readings.map(reading => [
      reading.id, reading.meterId, meters.get(reading.meterId)?.name ?? '',
      meterTypes[meters.get(reading.meterId)!.type], dateInput(reading.readingDate),
      String(reading.value), reading.unit, reading.kind, reading.createdBy,
      reading.createdAt.toDate().toISOString(), reading.updatedBy,
      reading.updatedAt.toDate().toISOString(), reading.source?.createdBy ?? '',
    ]),
  ]
  return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
