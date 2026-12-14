// Small fictional workspace for the guide. The parent controls the temporary Electron profile.
const assert = require('node:assert/strict')
const path = require('node:path')
if (require.main === module) {
  process.env.STUDIO_SHOWCASE_ONLY = '1'
  require('./design-preview.cjs')
}
module.exports = async function ({ js, wait, run, shot, click, win, profile }) {
  const api = async (method, payload) => {
    const response = await js(
      'window.studioApi.' + method + '(' + (payload ? JSON.stringify(payload) : '') + ')'
    )
    if (!response.ok) throw Error(response.error)
    return response.data
  }
  const { meta, people, projects } = await api('getSnapshot')
  assert(!people.length && !projects.length && meta.dbPath.startsWith(profile + path.sep))
  const date = new Date(meta.today + 'T00:00:00Z')
  const d = (offset) =>
    new Date(date.getTime() + (offset - ((date.getUTCDay() + 6) % 7)) * 86400000)
      .toISOString()
      .substring(0, 10)
  const names = ['小禾', '林川', '阿岚', '苏遥', '言一']
  for (const name of names) await api('savePerson', { name, dailyCapacityMinutes: 480 })
  const team = (await api('getSnapshot')).people
  const seeds = [
    [0, 0, 4, '森系盲盒 · 主角头雕', '#5466ee', '建模中', '森之邮局'],
    [0, 7, 10, '精修与拆件', '#18a891', '模型R2修改中', '森之邮局'],
    [1, 1, 4, '星际邮差 · 服装造型', '#078fbc', '建模中', '轨道旅行'],
    [1, 8, 11, '背包与道具', '#ef9265', '等待启动', '轨道旅行'],
    [2, 0, 2, '海岛灯塔 · 地台', '#ea8063', '模型已完成', '夏日航线'],
    [2, 3, 9, '灯塔守望者 · 素体精修', '#8d59da', '模型R2修改中', '夏日航线'],
    [3, 2, 8, '月球车 · 结构设计', '#13a390', '建模中', '轨道旅行'],
    [3, 9, 11, '关节调试', '#6370db', '等待启动', '轨道旅行'],
    [4, 0, 3, '眠兔 · 原型设计', '#b05cb8', '已发红蜡', '森之邮局'],
    [4, 7, 11, '花房场景 · 配件建模', '#347fdb', '建模中', '森之邮局'],
    [0, null, null, '云端信使 · 隐藏款', '#6961eb', '等待启动', '森之邮局'],
    [1, null, null, '夏日航线 · 船舱配件', '#12a491', '插画绘制中', '夏日航线'],
    [3, null, null, '星球漫游 · 展示底座', '#e47753', '模型R1送审中', '轨道旅行'],
    [4, null, null, '森林邮局 · 角色色彩方案', '#1386bd', '色板R1送审中', '森之邮局'],
    [2, null, null, '小水獭 · 换装配件', '#9b55c9', 'IP签约中', '夏日航线']
  ]
  for (const [i, [who, start, end, name, color, status, ip]] of seeds.entries()) {
    const allocations = []
    if (start !== null)
      for (let n = start; n <= end; n++)
        if (n % 7 < 5) allocations.push({ personId: team[who].id, date: d(n), minutes: 480 })
    await api('saveProject', {
      ownerId: team[who].id,
      name,
      ip,
      color,
      status,
      notes: '',
      grade: ['S', 'A', 'B'][i % 3],
      code: 'SP-' + (201 + i),
      sku: i % 2 ? '6+1' : '8+1',
      plannedMinutes: allocations.length * 480 || 1440,
      startDate: allocations.length ? d(start) : '',
      endDate: allocations.length ? d(end) : '',
      deadlineDate: d(14 + i),
      milestones: [{ id: 'stage' + i, label: i % 2 ? '模型送审' : '红蜡下放', date: d(9 + i) }],
      allocations
    })
  }

  win.setContentSize(1400, 810)
  await win.loadFile(path.resolve('out/renderer/index.html'))
  if (process.env.STUDIO_TIMELINE_CHECK) {
    await wait(850)
    return require('./timeline-check.cjs')({ js, wait, run, shot, click, win, d, api })
  }
  await shot('sample-timeline', 910)
  for (const [i, name] of ['gantt', 'board', 'projects'].entries()) {
    await run("document.querySelectorAll('.nav-tab')[" + (i + 1) + '].click()')
    await wait(240)
    if (i === 0) await run("document.querySelector('.timeline-card').scrollLeft=240")
    await shot('sample-' + name, 450)
  }
  await click('.nav-tab')
  await wait(300)
  await click('[data-team-control]')
  await shot('sample-collaboration', 410)
  await click('.team-modal .btn-icon')
  await click('.tool-assistant')
  await shot('sample-assistant', 440)
  await click('.companion-dialog .btn-icon')
  await click('.topbar [aria-label=设置]')
  await click('.settings-layout nav button:nth-child(3)')
  await click('[data-sample=dark]')
  await click('.color-options [data-accent=lagoon]')
  await click('.settings-modal .btn-icon')
  await shot('sample-dark', 560)
}
