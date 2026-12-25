import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { readingStatistics } from './statisticsModel.ts'
import type { Reading } from './readingModel'

const formatNumber = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 3 })

export default function ReadingStatistics({ readings }: { readings: Reading[] }) {
  const { intervals, months } = readingStatistics(readings)
  const units = [...new Set(intervals.map(interval => interval.unit))]

  if (intervals.length === 0) {
    return <p>Add at least two readings to see consumption statistics.</p>
  }

  return (
    <section aria-label="Consumption statistics" className="statistics">
      <h4>Consumption statistics</h4>
      <p>Each bar shows consumption between two readings. Interval lengths may differ.</p>
      {units.map(unit => {
        const data = intervals.filter(interval => interval.unit === unit)
          .map(interval => ({ ...interval, range: interval.from + ' – ' + interval.to }))
        return (
          <div key={unit}>
            <h5>Consumption ({unit})</h5>
            {data.some(interval => interval.value !== null) ? (
              <div className="consumption-chart" aria-label={`Consumption chart in ${unit}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data} accessibilityLayer margin={{ top: 10, right: 12, bottom: 10, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="range" tick={false} />
                    <YAxis width={65} />
                    <Tooltip
                      formatter={value => [typeof value === 'number' ? formatNumber(value) + ' ' + unit : 'Unavailable', 'Consumption']}
                      contentStyle={{ background: 'Canvas', color: 'CanvasText' }}
                    />
                    <Bar dataKey="value" name={unit} fill="#3281ba" isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : <p>No calculable intervals for this unit.</p>}
            <details>
              <summary>Interval data ({unit})</summary>
              <div className="table-scroll">
                <table>
                  <caption>Consumption between readings ({unit})</caption>
                  <thead><tr><th scope="col">From</th><th scope="col">To</th><th scope="col">Consumption</th></tr></thead>
                  <tbody>{data.map(interval => (
                    <tr key={interval.id}>
                      <td>{interval.from}</td><td>{interval.to}</td>
                      <td>{interval.value === null ? interval.explanation : formatNumber(interval.value)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </details>
          </div>
        )
      })}
      <h5>Estimated monthly consumption</h5>
      <p>We assume constant daily consumption between readings and divide each interval at calendar-month
        boundaries. Dates represent the start of the chosen day. We estimate only days between recorded
        readings, with no extrapolation before the first or after the last reading.</p>
      <p>Covered days show how much of each month can be estimated. Resets, replacements, decreases and
        unit changes leave gaps. Same-day changes are excluded from monthly estimates and flagged.
        Different units are reported separately.</p>
      <div className="table-scroll">
        <table>
          <caption>Monthly estimates for covered days only</caption>
          <thead><tr>
            <th scope="col">Month</th><th scope="col">Estimate</th>
            <th scope="col">Unit</th><th scope="col">Coverage</th>
          </tr></thead>
          <tbody>{months.map(month => (
            <tr key={month.month + '|' + month.unit}>
              <td>{month.month}</td>
              <td>{month.value === null ? 'Unavailable' : formatNumber(month.value)}</td>
              <td>{month.unit}</td>
              <td>{month.coveredDays}/{month.calendarDays} days
                {month.coveredDays < month.calendarDays || month.omittedChanges > 0 ? ' · Partial' : ' · Full month'}
                {month.omittedChanges > 0 && ` · ${month.omittedChanges} same-day change(s) excluded`}
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  )
}
