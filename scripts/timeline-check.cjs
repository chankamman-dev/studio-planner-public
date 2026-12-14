// Exercise day annotations and clip editing in a disposable workspace.
const assert = require('node:assert/strict')
const path = require('node:path')
if (require.main === module) {
  process.env.STUDIO_SHOWCASE_ONLY = '1'
  process.env.STUDIO_TIMELINE_CHECK = '1'
  require('./design-preview.cjs')
}
module.exports = async function ({ js, wait, run, shot, click, win, d, api }) {
  const wc = win.webContents
  const snapshot = () => api('getSnapshot')
  const exists = (selector) => js('!!document.querySelector(' + JSON.stringify(selector) + ')')
  const until = async (check, description) => {
    for (let i = 0; i < 50; i++) {
      if (await check()) return
      await wait(48)
    }
    throw Error('Timeout: ' + description)
  }
  const point = async (selector, ratio = 0.5) =>
    js(
      '(()=>{const node=document.querySelector(' +
        JSON.stringify(selector) +
        ");if(!node)throw Error('missing target');const b=node.getBoundingClientRect();return {x:Math.floor(b.left+b.width*" +
        ratio +
        '),y:Math.floor(b.top+b.height/2)}})()'
    )
  const hover = async (target) => {
    wc.sendInputEvent({ type: 'mouseMove', ...target })
    await wait(100)
  }
  const tap = async (target, button = 'left') => {
    await hover(target)
    for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, button, clickCount: 1, ...target })
    await wait(130)
  }
  const type = async (selector, text) => {
    await run(
      '{const el=document.querySelector(' +
        JSON.stringify(selector) +
        ");Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el," +
        JSON.stringify(text) +
        ");el.dispatchEvent(new Event('input',{bubbles:true}))}"
    )
    await wait(60)
  }
  const key = async (key, modifiers = []) => {
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode: key, modifiers })
    await wait(130)
  }

  const checkZoom = () =>
    require('./zoom-check.cjs')({
      js,
      run,
      wait,
      win,
      wc,
      key,
      point,
      hover,
      tap,
      shot,
      click,
      until,
      exists
    })
  if (process.env.STUDIO_ZOOM_ONLY) return checkZoom()
  const data = await snapshot()
  const project = (code, model = data) => model.projects.find((p) => p.code === 'SP-' + code)
  const bar = (code) => '.tl-bar[data-project="' + project(code).id + '"]'
  const marker = (code) => bar(code) + ' [data-project-marker="' + d(2) + '"]'
  const marks = async (code) => project(code, await snapshot()).markers ?? []
  const nBars = (code) => js('document.querySelectorAll(' + JSON.stringify(bar(code)) + ').length')
  const text = (selector) => js('document.querySelector(' + JSON.stringify(selector) + ')?.textContent')
  const dateAt = async (selector, n) =>
    js(
      '(()=>{const el=document.querySelector(' +
        JSON.stringify(selector) +
        "),row=el.closest('.tl-lanes-area, .tl-track'),box=el.getBoundingClientRect(),rect=row.getBoundingClientRect(),delta=(Date.parse('" +
        d(n) +
        "')-Date.parse(row.dataset.start))/86400000;return {x:Math.floor(rect.left+(delta+.5)*rect.width/Number(row.dataset.days)),y:Math.floor(box.top+box.height/2)}})()"
    )
  const attrs = (sel) => js('({...document.querySelector(' + JSON.stringify(sel) + ')?.dataset})')
  const note = '模型 R1 送审\n下午三点前汇总反馈'
  const second = '确认服装配色'
  const assertScope = async () => {
    assert.equal((await marks(201))[0]?.note, note)
    assert.equal((await marks(203))[0]?.note, second)
    assert((await marks(201))[0]?.color !== (await marks(203))[0]?.color)
    assert.equal((await marks(205)).length, 0)
    assert(!(await exists(bar(205) + ' .project-date-pin')))
    assert(!(await exists('.tl-marker-guide,.tl-days-row .project-date-pin')))
    assert.equal(await js("document.querySelectorAll('.tl-bar .project-date-pin').length"), 2)
  }
  await key('M')
  assert(await exists('.marker-btn[aria-pressed="true"]'))
  const firstDay = await dateAt(bar(201), 2)
  await hover(firstDay)
  assert.equal((await attrs('.mark-guide'))?.markDate, d(2))
  await tap(firstDay)
  await until(() => exists('.marker-field textarea'), 'date editor')
  assert((await text('.marker-panel header')).includes(project(201).name))
  await click('.marker-palette [aria-label=莓红]')
  await type('.marker-field textarea', note)
  await shot('marker-editor', 280)
  await key('Enter', ['control'])
  await until(() => exists(marker(201)), 'saved marker')
  assert.equal((await marks(201))[0].note, note)
  assert(!(await exists(marker(203))))
  await tap(await dateAt(bar(203), 2), 'right')
  assert.match(await text('[data-action=mark]'), /添加标记/)
  await click('[data-action=mark]')
  assert((await text('.marker-panel header')).includes(project(203).name))
  await click('.marker-palette [aria-label=青绿]')
  await type('.marker-field textarea', second)
  await click('[data-save-marker]')
  await until(() => exists(marker(203)), 'second marker')
  await assertScope()
  await hover(await point(marker(201)))
  await shot('marker-hover', 360)
  assert((await text('.marker-peek'))?.includes('汇总反馈'))
  await tap(await point(marker(201)))
  assert.equal(await js("document.querySelector('.marker-field textarea')?.value"), note)
  await type('.marker-field textarea', '未保存的新备注')
  await key('Escape')
  assert(await exists('[data-continue]'))
  await click('[data-continue]')
  await click('[data-remove-marker]')
  await until(async () => !(await exists(marker(201))), 'delete')
  assert.equal((await marks(203))[0].note, second)
  await click('.toast-undo-btn')
  await until(() => exists(marker(201)), 'undo marker removal')
  await assertScope()
  await tap(await point('.marker-list-button'))
  assert.equal(await js("document.querySelectorAll('[data-mark-project]').length"), 2)
  await type('.marker-panel input', '服装配色')
  assert.equal((await attrs('[data-mark-project]')).markProject, project(203).id)
  assert.equal(await js("document.querySelectorAll('[data-mark-project]').length"), 1)
  await key('Escape')
  await run("document.querySelectorAll('.nav-tab')[1].click()")
  await wait(340)
  const gantt = '.tl-row[data-project="' + project(201).id + '"] .pg-main-bar'
  assert(await exists(gantt + ' .project-date-pin'))
  await run(
    'document.querySelector(' + JSON.stringify(gantt) + ").scrollIntoView({block:'center',inline:'center'})"
  )
  await wait(300)
  await tap(await dateAt(gantt, 3), 'right')
  assert.match(await text('[data-action=mark]'), /添加标记/)
  await click('[data-action=mark]')
  assert((await text('.marker-panel header')).includes(project(201).name))
  assert((await text('.marker-panel header')).includes(d(3)))
  await click('[data-save-marker]')
  await until(async () => (await marks(201)).length === 2, 'gantt mark')
  assert.equal((await marks(201))[1].note, '')
  await click('.toast-undo-btn')
  await until(async () => (await marks(201)).length === 1, 'gantt undo')
  await click('.nav-tab')
  await wait(310)
  await win.loadFile(path.resolve('out/renderer/index.html'))
  await wait(750)
  await assertScope()
  assert.deepEqual(
    (await snapshot()).allocations.map((a) => [a.personId, a.projectId, a.date, a.minutes]).sort(),
    data.allocations.map((a) => [a.personId, a.projectId, a.date, a.minutes]).sort()
  )
  await tap(await point('.marker-list-button'))
  await shot('marker-list', 240)
  await key('Escape')
  await key('C')
  await hover(await dateAt(bar(201), 2))
  await shot('clip-preview', 270)
  await key('Escape')
  await checkZoom()
  await assertScope()
  // After a continuous zoom, the pins and both tools should still hit the same date.
  await hover(await point('.zoom-drum'))
  wc.sendInputEvent({
    type: 'mouseWheel',
    ...(await point('.zoom-drum')),
    deltaX: 0,
    deltaY: 85,
    canScroll: true
  })
  await wait(340)
  assert(!Number.isInteger(Number((await attrs('.tl-lanes-area')).step)))
  const target = await dateAt(bar(201), 2)
  assert(Math.abs((await point(marker(201))).x - target.x) < 2)
  for (const [tool, guide, prop] of [
    ['M', '.mark-guide', 'markDate'],
    ['C', '.cut-guide', 'cutDate']
  ]) {
    await key(tool)
    await hover(target)
    assert.equal((await attrs(guide))[prop], d(2))
    await key('Escape')
  }
  await click('.timeline-toolbar .segmented-btn:nth-of-type(2)')
  await wait(250)
  console.log('PASS independent project pins, notes, palette, discard, undo, search, Gantt and reload')
  await tap(await dateAt(bar(201), 2), 'right')
  assert.match(await text('[data-action=mark]'), /编辑标记/)
  await click('[data-action=cut]')
  assert.equal(await js("document.querySelector('.cut-dialog input')?.value"), d(2))
  await shot('clip-confirm', 260)
  await click('.modal .btn-primary')
  await until(async () => (await nBars(201)) === 2, 'split')
  await assertScope()
  await shot('clip-result', 300)
  await click('.toast-undo-btn')
  await until(async () => (await nBars(201)) === 1, 'undo split')
  console.log('PASS context cut')

  const total = async (code) =>
    (await snapshot()).allocations
      .filter((a) => a.projectId === project(code).id)
      .reduce((s, a) => s + a.minutes, 0)
  const days = async (code, right) =>
    (await snapshot()).allocations
      .filter((a) => a.projectId === project(code).id && !!a.segmentId === right)
      .map((a) => a.date)
      .sort()
  const right = bar(201) + '[data-segment-id]'
  const preset = async (n) => {
    await run("document.querySelectorAll('.timeline-toolbar .segmented-btn')[" + n + '].click()')
    await wait(400)
  }
  const drag = async (from, to) => {
    await hover(from)
    wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...from })
    await wait(55)
    wc.sendInputEvent({ type: 'mouseMove', modifiers: ['leftButtonDown'], ...to })
    await wait(145)
    wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...to })
    await wait(300)
  }
  await preset(3)
  await key('C')
  assert(await exists('.clip-tool[aria-pressed=true]'))
  await tap(await dateAt(bar(201), 0))
  assert.equal(await nBars(201), 1)
  const atCut = await dateAt(bar(201), 2)
  await hover(atCut)
  assert.equal((await attrs('.cut-guide')).cutDate, d(2))
  assert.match(await text('.cut-guide'), /2 人天.*3 人天/)
  await shot('clip-preview-quarter', 230)
  await tap(atCut)
  await until(async () => (await nBars(201)) === 2, 'click-to-slice')
  assert.equal(await total(201), 2400)
  assert.deepEqual(await days(201, false), [d(0), d(1)])
  assert.deepEqual(await days(201, true), [d(2), d(3), d(4)])
  assert.equal(await nBars(203), 1)
  assert(await exists(right + ' .project-date-pin'))
  await tap(await dateAt(right, 3))
  await until(async () => (await nBars(201)) === 3, 'second cut')
  assert.equal(await total(201), 2400)
  await key('Escape')
  assert(!(await exists('.is-editing-track')))
  await shot('clip-quarter', 250)
  await key('Z', ['control'])
  await until(async () => (await nBars(201)) === 2, 'undo second cut')
  await key('Y', ['control'])
  await until(async () => (await nBars(201)) === 3, 'redo second cut')
  await key('Z', ['control'])
  await until(async () => (await nBars(201)) === 2, 'undo redo')
  await preset(1)
  await tap(await dateAt(right, 3), 'right')
  await click('[data-action=join]')
  await until(async () => (await nBars(201)) === 1, 'join previous clip')
  await assertScope()
  await key('C')
  await hover(await dateAt(bar(201), 2))
  await tap(await dateAt(bar(201), 2))
  await key('V')
  await until(async () => (await nBars(201)) === 2, 'second split after join')
  assert(!(await exists('.is-editing-track')))
  await drag(await dateAt(right, 3), await dateAt(right, 4))
  if (await exists('.modal .btn-primary')) await click('.modal .btn-primary')
  await until(async () => (await days(201, true))[0] === d(3), 'drag only right segment')
  assert.deepEqual(await days(201, false), [d(0), d(1)])
  assert.deepEqual(await days(201, true), [d(3), d(4), d(5)])
  assert.equal(await total(201), 2400)
  assert(!(await exists(marker(201))))
  assert.equal((await marks(201))[0].date, d(2))
  assert(await exists(marker(203)))
  await key('Z', ['control'])
  await until(() => exists(marker(201)), 'marker back on original day')
  await assertScope()
  console.log('PASS quarter preview, consecutive cuts, keyboard undo/redo, join and dragging just one clip')
  await win.loadFile(path.resolve('out/renderer/index.html'))
  await wait(780)
  assert.equal(await nBars(201), 2)
  await assertScope()
  for (const width of [1440, 1281, 1131, 1024]) {
    win.setContentSize(width, 720)
    await shot('markers-' + width, 300)
    const heights = await js(
      "Array.from(document.querySelectorAll('.timeline-toolbar,.timeline-toolbar .toolbar-group'),e=>e.offsetHeight)"
    )
    assert(Math.max(...heights) <= 40, 'toolbar wraps at ' + width)
  }
  await run("document.documentElement.dataset.theme='dark';document.documentElement.dataset.motion='off'")
  await tap(await point(marker(201)))
  assert.equal(await js("document.querySelector('.marker-field textarea')?.value"), note)
  assert.equal(
    await js(
      'getComputedStyle(document.querySelector(' +
        JSON.stringify(marker(201)) +
        "),'::before').backgroundColor"
    ),
    'rgb(236, 69, 106)'
  )
  await shot('marker-dark', 240)
  await key('Escape')
  await tap(await point('.marker-list-button'))
  await tap(await point('[data-mark-project="' + project(203).id + '"]'))
  await wait(400)
  assert.equal(await js("document.querySelectorAll('.timeline-toolbar select')[1].value"), project(203).id)
  assert(!(await exists(marker(201))))
  assert(await exists(marker(203)))
  await shot('marker-located', 300)
  assert(await js("document.querySelector('.timeline-toolbar').offsetHeight<=40"))
  // Active filters and a long marker count must leave room for the roller at every breakpoint.
  await run(
    "document.querySelector('.marker-list-button small').textContent='153';document.querySelector('.timeline-toolbar select option').textContent='全部人员（100）'"
  )
  for (const width of [
    1024, 1110, 1111, 1131, 1210, 1211, 1281, 1370, 1371, 1380, 1381, 1395, 1400, 1420, 1430, 1431, 1440,
    1441, 1470, 1471, 1490, 1491, 1540
  ]) {
    win.setContentSize(width, 720)
    await wait(90)
    const layout = await js(
      "(()=>{const toolbar=document.querySelector('.timeline-toolbar'),wheel=document.querySelector('.zoom-drum');return {w:innerWidth,height:toolbar.offsetHeight,over:toolbar.scrollWidth-toolbar.clientWidth,drum:wheel.offsetWidth}})()"
    )
    assert(
      layout.height <= 40 && layout.over <= 1 && layout.drum >= 70,
      'toolbar at ' + width + ' ' + JSON.stringify(layout)
    )
  }
  console.log('PASS project-only navigation and responsive tools')
}
