import { consumption, dateInput, sortReadings, type Reading } from './readingModel.ts'

const day = 86400000

export type ConsumptionInterval = {
  id: string
  from: string
  to: string
  unit: string
  value: number | null
  explanation: string
}

export type MonthlyEstimate = {
  month: string
  unit: string
  value: number | null
  coveredDays: number
  calendarDays: number
  omittedChanges: number
}

export function readingStatistics(readings: Reading[]) {
  const ordered = sortReadings(readings)
  const intervals: ConsumptionInterval[] = []
  const months = new Map<string, MonthlyEstimate>()

  function monthRow(millis: number, unit: string) {
    const date = new Date(millis)
    const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)
    const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)
    const month = new Date(start).toISOString().slice(0, 7)
    const key = month + '|' + unit
    if (!months.has(key)) {
      months.set(key, {
        month, unit, value: null, coveredDays: 0,
        calendarDays: (end - start) / day, omittedChanges: 0,
      })
    }
    return { row: months.get(key)!, end }
  }

  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1]
    const current = ordered[index]
    const result = consumption(previous, current)
    const start = previous.readingDate.toMillis()
    const end = current.readingDate.toMillis()

    intervals.push({
      id: current.id, from: dateInput(previous.readingDate), to: dateInput(current.readingDate),
      unit: current.unit, ...result,
    })

    if (start === end) {
      // A calendar date alone cannot locate a same-day change within an elapsed interval.
      if (result.value !== 0) monthRow(start, current.unit).row.omittedChanges += 1
      continue
    }

    let cursor = start
    while (cursor < end) {
      const { row, end: monthEnd } = monthRow(cursor, current.unit)
      const segmentEnd = Math.min(monthEnd, end)
      if (result.value !== null) {
        row.value = (row.value ?? 0) + result.value * (segmentEnd - cursor) / (end - start)
        row.coveredDays += (segmentEnd - cursor) / day
      }
      cursor = segmentEnd
    }
  }

  return {
    intervals,
    months: [...months.values()].sort((a, b) =>
      a.month.localeCompare(b.month) || a.unit.localeCompare(b.unit)),
  }
}
