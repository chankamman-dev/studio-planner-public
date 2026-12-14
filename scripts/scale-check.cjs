// Run after npm run build. Uses the disposable profile provided by design-preview.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

if (require.main === module) {
  process.env.STUDIO_SCALE_ONLY = '1'
  require('./design-preview.cjs')
}

// The same project size and assignment count as the working-day example.
// No imported customer data. All names, dates and artwork here are local fixtures.
async function populate(image) {
  const api = async (method, ...values) => {
    const result = await window.studioApi[method](...values)
    if (!result.ok) throw Error(result.error)
    return result.data
  }
  const { people, projects, meta } = await api('getSnapshot')
  if (projects.length !== 4 || people.length !== 3) throw Error('Expected a fresh demo')
  const one = await api('savePerson', { name: '许芽', dailyCapacityMinutes: 480 })
  const two = await api('savePerson', { name: '鹿青', dailyCapacityMinutes: 480 })
  const ref = await api('saveImageDataUrl', image, '小拍.png')
  const anchor = new Date(meta.today + 'T00:00:00Z')
  anchor.setUTCDate(anchor.getUTCDate() - ((anchor.getUTCDay() + 6) % 7))
  const day = (n) => new Date(anchor.getTime() + n * 86400000).toISOString().slice(0, 10)
  function working(person, start, count) {
    const rows = []
    for (let i = start; rows.length < count; i++)
      if (i % 7 < 5) rows.push({ personId: person.id, date: day(i), minutes: 480 })
    return rows
  }
  const def = {
    notes: '',
    startDate: '',
    endDate: '',
    allocations: [],
    color: '#7954db',
    ownerId: one.id,
    status: '等待启动',
    grade: 'A',
    plannedMinutes: 1440
  }
  const rows = [...working(one, 1, 39), ...working(two, 7, 35)]
  const end = rows
    .map((r) => r.date)
    .sort()
    .at(-1)
  const project = await api('saveProject', {
    ...def,
    name: '小拍的旅行日历 · 四季限定盲盒套组',
    code: 'SP-026',
    ip: '小拍',
    sku: '8+1',
    grade: 'S',
    status: '建模中',
    startDate: day(1),
    endDate: end,
    deadlineDate: day(56),
    plannedMinutes: 74 * 480,
    milestones: [
      { id: 'ms1', label: '模型 R1 送审', date: day(21) },
      { id: 'ms2', label: '红蜡下放', date: day(52) }
    ],
    images: [ref],
    notes: '确认春夏配色和两组隐藏款。',
    allocations: rows
  })
  for (const [person, start, count, name, color, status] of [
    [people[0], 7, 9, '甜心猫咖 · 隐藏款与替换手型', '#2581d5', '模型R2修改中'],
    [people[1], 4, 7, '雨林探险家 · 搪胶毛绒系列', '#cd5c39', '建模中'],
    [people[2], 3, 12, '星际漫游 · 太空站场景地台', '#0d9488', '模型R1送审中']
  ]) {
    const allocations = working(person, start, count)
    await api('saveProject', {
      ...def,
      name,
      ownerId: person.id,
      startDate: day(start),
      endDate: allocations.at(-1).date,
      color,
      status,
      sku: '6+1',
      plannedMinutes: count * 480,
      allocations
    })
  }
  const ips = [
    '云朵咖啡店',
    '海岛邮局',
    '雨林探险家',
    '星际漫游',
    '奶油布丁',
    '睡前故事',
    '流光车站',
    '苏打温泉',
    '时光胶囊',
    '雪山列车'
  ]
  const lines = [
    '夜游系列毛绒挂件',
    '桌面小夜灯',
    '单人场景地台',
    '限定版盲盒',
    '盒蛋第二弹',
    '假日系列',
    '搪胶毛绒挂件',
    '新春系列盲盒',
    '节日限定大娃',
    '午后茶会',
    '奇遇系列摆件',
    '睡衣派对挂件',
    '泡泡盲袋',
    '城市限定',
    '治愈系摆件'
  ]
  const statuses = ['模型R1送审中', '等待启动', '插画绘制中', '建模中', 'IP签约中']
  for (let i = 0; i < 146; i++) {
    const ip = ips[i % ips.length]
    const name = ip + ' · ' + lines[Math.floor(i / ips.length)]
    await api('saveProject', {
      ...def,
      ip,
      name,
      ownerId: people[i % 3].id,
      code: 'P-' + (1200 + i),
      color: ['#158b86', '#2e63ec', '#ce6b24', '#7c39d9', '#e35373'][i % 5],
      sku: i % 2 ? '6+1' : '4',
      modelGroup: ['一组', '二组', '三组'][i % 3],
      grade: ['A', 'B', 'C', 'S'][i % 4],
      status: statuses[i % 5],
      plannedMinutes: ((i % 7) + 2) * 480,
      milestones: [{ id: 'ms-' + i, label: i % 3 ? '模型 R1 送审' : '红蜡下放', date: day(7 + i) }]
    })
  }
  return project.id
}

module.exports = async ({ js, run, shot, wait, click, win }) => {
  const data = 'data:image/png;base64,' + fs.readFileSync('build/icon.png').toString('base64')
  const id = await js('(' + populate.toString() + ')(' + JSON.stringify(data) + ')')
  const snapshot = () => js('window.studioApi.getSnapshot().then(r=>r.data)')
  const seeded = await snapshot()
  assert.equal(seeded.projects.length, 154)
  assert.equal(seeded.people.length, 5)
  const cover = seeded.projects.find((p) => p.id === id).images[0]
  const thumbnail = path.join(seeded.meta.attachmentsDir, 'thumbs', cover.filename + '.thumb.png')
  const preview = require('electron').nativeImage.createFromPath(thumbnail)
  assert(
    !preview.isEmpty() && preview.getSize().width <= 360 && preview.toBitmap()[3] === 0,
    'transparent PNG thumbnail'
  )
  const allocations = (s) =>
    s.allocations
      .filter((r) => r.projectId === id)
      .map(({ date, personId, minutes }) => [date, personId, minutes])
      .sort()
  assert.equal(allocations(seeded).length, 74)
  const open = '[data-project="' + id + '"].tl-bar'
  win.setContentSize(1620, 990)
  await win.loadFile(path.resolve('out/renderer/index.html'))
  await shot('studio', 950)
  assert.equal(await js("document.querySelectorAll('.pool-card').length"), 147)
  assert(await js('!!document.querySelector(' + JSON.stringify(open) + ')'))
  // Feed high-frequency touchpad events through the real roller in the large workspace.
  const scrub = await js(
    '(' +
      async function () {
        const drum = document.querySelector('.zoom-drum')
        const track = document.querySelector('.timeline-inner')
        const view = document.querySelector('#person-timeline')
        const width = () => parseFloat(track.style.getPropertyValue('--dw'))
        const start = width()
        const left = view.scrollLeft
        const frames = []
        const next = () => new Promise(requestAnimationFrame)
        for (const direction of [-1, 1]) {
          for (let i = 0; i < 20; i++) {
            for (let n = 0; n < 4; n++) {
              drum.dispatchEvent(
                new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: direction * 6 })
              )
            }
            await next()
            frames.push(width())
          }
          await new Promise((resolve) => setTimeout(resolve, 310))
        }
        return {
          start,
          peak: Math.max(...frames),
          end: width(),
          drift: Math.abs(view.scrollLeft - left),
          frames: new Set(frames).size
        }
      }.toString() +
      ')()'
  )
  assert(scrub.peak > scrub.start * 1.5 && scrub.frames >= 15, 'continuous wheel output')
  assert.equal(scrub.end, scrub.start, 'reversing a full gesture restores the scale')
  assert(scrub.drift <= 1, 'same left date after the round trip')
  console.log('PASS 154 projects, 160 wheel events including touchpad bursts', scrub)
  await click(open + ' .tl-bar-actions .stage-more')
  await wait(100)
  assert(await js("!!document.querySelector('.project-context')"))
  await click('.project-context [role=menuitem]')
  await shot('studio-detail', 450)
  assert(await js("document.querySelector('.summary-team').innerText.includes('39 人天')"))
  assert(await js("document.querySelector('.summary-team').innerText.includes('35 人天')"))
  assert(await js("document.querySelector('.summary-cover img').naturalWidth > 0"))
  win.setContentSize(1024, 660)
  await click('.summary-team')
  await shot('studio-team', 420)
  assert.equal(await js("document.querySelectorAll('.stage-card').length"), 2)
  assert.equal(
    await js("document.querySelectorAll('.project-editor section:not([hidden]) input[type=number]').length"),
    0
  )
  await click('[data-page=basic]')
  await wait(300)
  await run(
    "{const el=document.querySelector('.overview-name');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,el.value+'（样品）');el.dispatchEvent(new Event('input',{bubbles:true}))}"
  )
  await wait(140)
  await run(
    "document.querySelector('.overview-name').dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,key:'s',bubbles:true,cancelable:true}))"
  )
  await wait(530)
  assert(await js("!document.querySelector('.project-editor')"))
  const after = await snapshot()
  assert.deepEqual(allocations(after), allocations(seeded))
  assert(after.projects.find((p) => p.id === id).name.endsWith('（样品）'))
  await click('.sp-search')
  await wait(300)
  await run(
    "{const el=document.querySelector('.command-input input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'P-1345');el.dispatchEvent(new Event('input',{bubbles:true}))}"
  )
  await wait(150)
  assert(await js("document.querySelector('#command-options').innerText.includes('治愈系摆件')"))
  await click('.sp-modal button[aria-label=关闭]')
  for (const [i, name] of ['gantt', 'board', 'list'].entries()) {
    await run("document.querySelectorAll('.nav-tab')[" + (i + 1) + '].click()')
    await shot('studio-small-' + name, 450)
  }
  // Both assignees see one project note. Cutting just one bar keeps the second
  // assignment intact through an ordinary project editor save.
  const rows = after.allocations.filter((a) => a.projectId === id)
  const date = rows.find((r) =>
    rows.some((other) => other.date === r.date && other.personId !== r.personId)
  ).date
  const mark = {
    kind: 'marker',
    projectId: id,
    date,
    expectedVersion: null,
    value: { note: '核对隐藏款', color: '#8b5cf6' }
  }
  assert(await js('window.studioApi.work(' + JSON.stringify(mark) + ').then(r=>r.ok)'))
  await win.loadFile(path.resolve('out/renderer/index.html'))
  await wait(840)
  await click('.nav-tab')
  await wait(240)
  const count = (selector) => js('document.querySelectorAll(' + JSON.stringify(selector) + ').length')
  const pin = open + ' [data-project-marker]'
  assert.equal(await count(pin), 2)
  assert.equal(await count('.tl-bar [data-project-marker]'), 2)
  assert.equal(await js("document.querySelector('.marker-list-button small')?.textContent"), '1')
  await click('.marker-list-button')
  await click('.marker-list [data-locate]')
  await wait(500)
  assert(await js("document.activeElement.matches('.project-date-pin')"))
  assert(
    await js(
      "document.activeElement.getBoundingClientRect().bottom < document.querySelector('.tl-team-footer-track').getBoundingClientRect().top"
    )
  )
  await click(open + ' .stage-more')
  await click('.project-context [data-action=cut]')
  await click('.modal .btn-primary')
  await wait(420)
  assert.equal(await count(open), 3)
  assert.equal(await count(pin), 2)
  const cut = await snapshot()
  const segmentData = (s) =>
    s.allocations
      .filter((a) => a.projectId === id)
      .map((a) => [a.personId, a.date, a.minutes, a.segmentId])
      .sort()
  assert.deepEqual(allocations(cut), allocations(seeded))
  assert.equal(new Set(cut.allocations.map((a) => a.segmentId).filter(Boolean)).size, 1)
  await click(open + ' .stage-more')
  await click('.project-context [role=menuitem]')
  await wait(340)
  await click('.summary-team')
  await wait(200)
  assert.equal(await count('.stage-card'), 3)
  await run(
    "document.querySelector('.project-editor').dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,key:'s',bubbles:true,cancelable:true}))"
  )
  await wait(520)
  assert.equal(await count('.project-editor'), 0)
  const saved = await snapshot()
  assert.deepEqual(segmentData(saved), segmentData(cut))
  assert.equal(saved.projects.find((p) => p.id === id).markers[0].note, mark.value.note)
  assert.equal(await count(pin), 2)
  console.log('PASS: two assignments share one marker, one split, three clips through Ctrl+S')
  console.log(
    'PASS: 154 projects, 147 backlog, 5 members, 74 person-days, two assignments, cover, Ctrl+S, all allocations preserved, code search, compact views'
  )
}
