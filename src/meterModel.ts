export const meterTypes = {
  electricity: 'Electricity',
  coldWater: 'Cold water',
  hotWater: 'Hot water',
  heating: 'Heating',
}

export type Meter = {
  id: string
  name: string
  type: keyof typeof meterTypes
  unit: string
  location: string
  active: boolean
}

export function readMeter(id: string, data: Record<string, unknown>): Meter {
  if (
    typeof data.name !== 'string'
    || typeof data.type !== 'string'
    || !Object.hasOwn(meterTypes, data.type)
    || typeof data.unit !== 'string'
    || typeof data.active !== 'boolean'
    || (data.location !== undefined && typeof data.location !== 'string')
  ) {
    throw new Error('Invalid meter data')
  }
  return {
    id, name: data.name, type: data.type as Meter['type'], unit: data.unit,
    location: typeof data.location === 'string' ? data.location : '', active: data.active,
  }
}

