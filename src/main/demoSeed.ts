import { addDays, getTodayShanghai, getWeekStartMonday } from '../shared/dateUtils'
import { StudioDatabase } from './database'

/**
 * Loads optional fictional demo data (3 members, 4 projects) covering:
 * - 8h standard workday capacity
 * - multi-person collaboration on one project
 * - multi-project stacking on the same day
 * - unscheduled backlog project + insufficient capacity
 */
export function loadDemoData(db: StudioDatabase): void {
  if (!db.isEmpty()) {
    throw new Error('当前工作区已有人员或项目数据，为避免覆盖正式数据，不能重复导入示例。')
  }

  const monday = getWeekStartMonday(getTodayShanghai())
  const d = (offset: number): string => addDays(monday, offset)

  const lin = db.savePerson({ name: '林小川', dailyCapacityMinutes: 480 }) // 8h
  const zhou = db.savePerson({ name: '周念', dailyCapacityMinutes: 480 }) // 8h
  const chen = db.savePerson({ name: '陈屿', dailyCapacityMinutes: 480 }) // 8h

  // 项目 1：多人协作项目（林小川 + 周念共同参与）
  db.saveProject({
    name: '森系盲盒·主款头雕与素体精修',
    ownerId: lin.id,
    plannedMinutes: 2400, // 40h
    startDate: d(0),
    endDate: d(4),
    color: '#2563EB',
    status: '建模中',
    grade: 'S',
    ip: '森系原创',
    sku: '8+1',
    projectType: '雕像化盲盒',
    notes: '林小川负责主款头雕，周念协同推进底座与替换手型。',
    allocations: [
      { personId: lin.id, date: d(0), minutes: 360 },
      { personId: lin.id, date: d(1), minutes: 480 },
      { personId: lin.id, date: d(2), minutes: 360 },
      { personId: zhou.id, date: d(1), minutes: 480 },
      { personId: zhou.id, date: d(2), minutes: 480 },
      { personId: zhou.id, date: d(3), minutes: 240 }
    ]
  })

  // 项目 2：同日多项目叠加
  db.saveProject({
    name: '隐藏款特典地台拆件',
    ownerId: lin.id,
    plannedMinutes: 720, // 12h
    startDate: d(0),
    endDate: d(4),
    color: '#0D9488',
    status: '模型R1送审中',
    grade: 'A',
    ip: '森系原创',
    sku: '1',
    projectType: '雕像化盲盒',
    notes: '插槽公差按 0.15mm 预留。',
    allocations: [
      { personId: lin.id, date: d(0), minutes: 120 },
      { personId: lin.id, date: d(2), minutes: 120 },
      { personId: lin.id, date: d(3), minutes: 480 }
    ]
  })

  // 项目 3：容量不足示例
  db.saveProject({
    name: '机甲潮玩·关节结构出图',
    ownerId: chen.id,
    plannedMinutes: 1200, // 20h
    startDate: d(0),
    endDate: d(1),
    color: '#D97706',
    status: '模型R2修改中',
    grade: 'SS',
    ip: '机甲系列',
    sku: '6+1',
    projectType: '长型体盲盒',
    notes: '急单演示：2天共16h容量，仍有4h未排。',
    allocations: [
      { personId: chen.id, date: d(0), minutes: 480 },
      { personId: chen.id, date: d(1), minutes: 480 }
    ]
  })

  // 项目 4：待排池项目（未填工时/日期，演示直接拖入时间轴）
  db.saveProject({
    name: 'Q版手办·配件小道具建模',
    ownerId: chen.id,
    plannedMinutes: 0,
    startDate: '',
    endDate: '',
    color: '#7C3AED',
    status: '等待启动',
    grade: 'B',
    ip: 'Q版原创',
    sku: '6+1',
    projectType: '可爱捏盲盒',
    notes: '从左侧待排池直接拖拽到任意成员日期格即可开始排期。',
    allocations: []
  })
}
