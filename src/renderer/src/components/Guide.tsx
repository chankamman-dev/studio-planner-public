import React, { useState, useEffect, useRef } from 'react'
import { ArrowRight, Check, GripVertical, Network, Play, Users, X } from 'lucide-react'
import { CalendarWelcome, Pai } from './Pai'
import { usePreference } from '../utils/preferences'

export function CompanionDialog({
  title,
  close,
  children,
  busy = false,
  className = ''
}: {
  title: string
  close: () => void
  children: React.ReactNode
  busy?: boolean
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="companion-dialog overlay"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (!busy && e.target === e.currentTarget) close()
      }}
    >
      <section className={'modal ' + className}>
        <header className="panel-header">
          <h3 className="panel-title">
            <Pai size={28} />
            {title}
          </h3>
          <button className="btn btn-ghost btn-icon" aria-label="关闭" disabled={busy} onClick={close}>
            <X size={17} />
          </button>
        </header>
        <div className="panel-body">{children}</div>
      </section>
    </dialog>
  )
}

interface StartProps {
  member?: boolean
  people: () => void
  team: () => void
  guide: () => void
  local: boolean
}
export function Start({ member, people, team, guide, local }: StartProps) {
  return (
    <div className="timeline-card">
      <div className="empty-state welcome">
        <div className="welcome-copy">
          <CalendarWelcome />
          <div className="empty-state-title">{member ? '等待团队添加成员' : '安排第一个手办项目'}</div>
          <p className="empty-state-desc">
            {member
              ? '请联系主机管理员添加排期成员。你可以先在练习区试试拖拽。'
              : '添加设计师、创建项目，再把项目拖到对应的日期。'}
          </p>
          <div className="empty-state-actions">
            {!member && (
              <button className="btn btn-primary" onClick={people}>
                <Users size={15} />
                添加第一位成员
              </button>
            )}
            <button className="btn" onClick={guide}>
              <Play size={14} />
              试排一个项目
            </button>
          </div>
          {local && (
            <button className="join-link" onClick={team}>
              <Network size={15} />
              已有团队邀请？加入工作区 <ArrowRight size={14} />
            </button>
          )}
        </div>
        <div className="welcome-schedule" aria-hidden="true">
          <div className="welcome-head">
            <strong>人员时间轴</strong>示例排期
          </div>
          <div className="sample-grid">
            {['成员', '周一', '周二', '周三', '周四', '周五'].map((day) => (
              <span key={day}>{day}</span>
            ))}
            <b>小禾</b>
            <i>头雕建模</i>
            <b>林川</b>
            <i>服装拆件</i>
            <b>阿岚</b>
            <i>地台精修</i>
          </div>
        </div>
      </div>
    </div>
  )
}

export function FirstTip({
  empty,
  create,
  guide
}: {
  empty: boolean
  create: () => void
  guide: () => void
}) {
  const [skip, dismiss] = usePreference('dismissTip', false)
  if (skip) return null
  return (
    <div className="first-tip">
      <Pai size={24} />
      <strong>{empty ? '下一步 · 新建项目' : '最后一步 · 安排工时'}</strong>
      <span>
        {empty
          ? '填好项目名称、负责人和预计工时，保存后就能排期。'
          : '将待排卡片拖到成员对应的日期，或打开项目添加分工。'}
      </span>
      <button className="btn btn-sm" onClick={empty ? create : guide}>
        {empty ? '新建项目' : '练习拖拽'}
      </button>
      <button className="btn btn-icon btn-ghost" aria-label="不再提示" onClick={() => dismiss(true)}>
        <X size={15} />
      </button>
    </div>
  )
}

export function Practice({ close, start, label }: { close: () => void; start: () => void; label: string }) {
  const [day, choose] = useState(-1)
  const [hours, set] = useState(8)
  const [hover, over] = useState(-1)
  const step = day < 0 ? 0 : hours === 8 ? 1 : 2
  const copy = [
    ['把项目放到时间轴', '将下方卡片拖到周一至周四，或直接点击日期。每人每天可用 8 小时。'],
    ['给精修多留一天', '这项工作需要 12 小时。点「补齐 4 小时」，把剩余工时分配到下一天。'],
    [
      '第一份排期完成了',
      '蓝色条显示已占用的日期。正式排期中可拖动项目条改期，拉动两端调整工期，点击查看分工。'
    ]
  ]
  return (
    <CompanionDialog title="上手练习" close={close}>
      <div className="lesson">
        <div className="lesson-progress">
          {['放置项目', '补齐工时', '查看结果'].map((name, i) => (
            <span key={name} className={i <= step ? 'lit' : ''}>
              {i < step ? <Check size={14} /> : i + 1} {name}
            </span>
          ))}
        </div>
        <div aria-live="polite">
          <h2>{copy[step][0]}</h2>
          <p>{copy[step][1]}</p>
        </div>
        <section className="practice-board">
          <div
            className="practice-project"
            draggable={step === 0}
            onDragStart={(e) => e.dataTransfer.setData('text/plain', 'practice')}
            onDragEnd={() => over(-1)}
          >
            {step === 0 ? <GripVertical size={16} /> : <Check size={16} />}森林兔 · 头雕精修{' '}
            <b>{day < 0 ? 0 : hours} / 12h</b>
          </div>
          <div className="practice-row">
            <strong>小林</strong>
            {['周一', '周二', '周三', '周四', '周五'].map((d, i) => {
              const used = day < 0 ? 0 : i === day ? 8 : i === day + 1 ? hours - 8 : 0
              return (
                <button
                  key={d}
                  className={hover === i ? 'drop' : ''}
                  disabled={step > 0 || i === 4}
                  onClick={() => choose(i)}
                  onDragOver={(e) => {
                    if (i < 4 && step === 0) {
                      e.preventDefault()
                      over(i)
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    over(-1)
                    if (i < 4 && step === 0 && e.dataTransfer.getData('text/plain') === 'practice') choose(i)
                  }}
                >
                  {d}
                  <span className={used ? 'placed' : ''}>{used ? used + 'h' : i === 4 ? '预留' : '＋'}</span>
                </button>
              )
            })}
          </div>
        </section>
        <small>独立练习 · 不写入工作区。正式项目请在编辑器中检查分工并保存。</small>
        <div className="lesson-actions">
          <button
            className="btn btn-ghost"
            onClick={
              step === 2
                ? () => {
                    choose(-1)
                    set(8)
                  }
                : close
            }
          >
            {step === 2 ? '再练一次' : '跳过练习'}
          </button>
          {step === 1 ? (
            <button className="btn btn-primary" onClick={() => set(12)}>
              补齐 4 小时
            </button>
          ) : step === 2 ? (
            <button className="btn btn-primary" onClick={start}>
              {label}
              <ArrowRight size={15} />
            </button>
          ) : (
            <span>选择周一至周四开始</span>
          )}
        </div>
      </div>
    </CompanionDialog>
  )
}
