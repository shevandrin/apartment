import assert from 'node:assert/strict'
import test from 'node:test'
import { Timestamp } from 'firebase/firestore'
import { consumption, dateInput, parseDate, readReading, sortReadings, type Reading } from '../src/readingModel.ts'

function reading(overrides: Partial<Reading> = {}): Reading {
  return {
    id: 'a', meterId: 'meter', readingDate: parseDate('2026-12-01'),
    value: 100, unit: 'm³', kind: 'regular', createdBy: 'member',
    updatedBy: 'member', createdAt: Timestamp.fromMillis(1),
    updatedAt: Timestamp.fromMillis(1), ...overrides,
  }
}

test('date-only input round trips independently of device timezone and rejects invalid dates', () => {
  assert.equal(dateInput(parseDate('2026-03-29')), '2026-03-29')
  for (const date of ['2026-02-30', '', '2026-2-1', '1969-12-31', '2101-01-01']) {
    assert.throws(() => parseDate(date))
  }
})

test('consumption is calculated in chronological order, including backdated edits', () => {
  const values = sortReadings([
    reading({ id: 'b', readingDate: parseDate('2026-12-15'), value: 112.3 }),
    reading(),
  ])
  assert.equal(values[0].id, 'a')
  assert.equal(consumption(values[0], values[1]).value, 12.3)
  assert.equal(consumption(undefined, values[0]).value, null)
})

test('reset and replacement establish a baseline and the next interval uses that baseline', () => {
  for (const kind of ['reset', 'replacement'] as const) {
    const baseline = reading({ value: 5, kind })
    assert.equal(consumption(reading(), baseline).value, null)
    assert.equal(consumption(baseline, reading({ value: 8 })).value, 3)
  }
})

test('unmarked decreases and unit changes never produce a consumption value', () => {
  assert.equal(consumption(reading(), reading({ value: 99 })).value, null)
  assert.equal(consumption(reading(), reading({ value: 120, unit: 'kWh' })).value, null)
})

test('same-day readings use creation order, with stable IDs breaking ties', () => {
  const ordered = sortReadings([
    reading({ id: 'c', createdAt: Timestamp.fromMillis(2) }),
    reading({ id: 'b' }), reading(),
  ])
  assert.deepEqual(ordered.map(item => item.id), ['a', 'b', 'c'])
})

test('stored records reject invalid numbers, missing attribution and non-day timestamps', () => {
  const { id, ...data } = reading()
  assert.equal(readReading(id, data).value, 100)
  assert.throws(() => readReading(id, { ...data, value: NaN }))
  assert.throws(() => readReading(id, { ...data, value: -1 }))
  assert.throws(() => readReading(id, { ...data, createdBy: undefined }))
  assert.throws(() => readReading(id, { ...data, readingDate: Timestamp.fromMillis(1) }))
})
