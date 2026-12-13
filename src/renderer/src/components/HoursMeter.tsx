import { formatHoursWithUnit as hours } from '@shared/scheduler'

export function HoursMeter({ scheduled, planned }: { scheduled: number; planned: number }) {
  if (!planned)
    return <span className="field-hint">{scheduled ? '已排 ' + hours(scheduled) + ' · ' : ''}工时待定</span>
  const delta = planned - scheduled
  const label = delta > 0 ? '缺 ' + hours(delta) : delta < 0 ? '超计划 ' + hours(-delta) : '已排满'
  return (
    <div className="hours-meter tabular" data-state={delta > 0 ? 'gap' : delta < 0 ? 'extra' : 'full'}>
      <span aria-label={'已排 ' + hours(scheduled) + '，计划 ' + hours(planned)}>
        {hours(scheduled)} / {hours(planned)}
      </span>
      <strong>{label}</strong>
      <div aria-hidden="true">
        <i style={{ width: Math.min(100, (scheduled / planned) * 100) + '%' }} />
      </div>
    </div>
  )
}
