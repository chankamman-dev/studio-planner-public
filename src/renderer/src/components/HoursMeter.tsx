import { dayNumber, daysLabel } from '../utils/effort'

export function HoursMeter({ scheduled, planned }: { scheduled: number; planned: number }) {
  if (!planned)
    return (
      <span className="field-hint">{scheduled ? '已排 ' + daysLabel(scheduled) + ' · ' : ''}工作量待定</span>
    )
  const delta = planned - scheduled
  const label = delta > 0 ? '缺 ' + daysLabel(delta) : delta < 0 ? '超计划 ' + daysLabel(-delta) : '已排满'
  return (
    <div className="hours-meter tabular" data-state={delta > 0 ? 'gap' : delta < 0 ? 'extra' : 'full'}>
      <span aria-label={'已排 ' + daysLabel(scheduled) + '，计划 ' + daysLabel(planned)}>
        {dayNumber(scheduled)} / {daysLabel(planned)}
      </span>
      <strong>{label}</strong>
      <div aria-hidden="true">
        <i style={{ width: Math.min(100, (scheduled / planned) * 100) + '%' }} />
      </div>
    </div>
  )
}
