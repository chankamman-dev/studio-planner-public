// Runs inside the isolated demo from design-preview.cjs, never against a live workspace.
const assert = require('node:assert/strict')
module.exports = async ({ js, run, shot, wait, click, wc }) => {
  const snapshot = () => js('(async()=> (await window.studioApi.getSnapshot()).data)()')
  const data = await snapshot()
  const before = data.meta.revision
  const rows = (s) =>
    s.allocations.map((a) => [a.projectId, a.personId, a.date, a.minutes, a.note || ''].join('|')).sort()
  const waitFor = async (selector) => {
    for (let i = 0; i < 60; i++) {
      if (await js('!!document.querySelector(' + JSON.stringify(selector) + ')')) return
      await wait(50)
    }
    throw Error('Did not appear ' + selector)
  }
  await run(`{
    window.probe = {}
    const p = window.probe
    const scroller = document.querySelector('#person-timeline')
    const bar = scroller.querySelector('.tl-bar')
    const box = bar.getBoundingClientRect()
    p.scroll = scroller.scrollLeft
    p.dw = parseFloat(getComputedStyle(bar).getPropertyValue('--dw'))
    p.source = [box.left+box.width/2,box.top+box.height/2]
    const target = scroller.querySelectorAll('.tl-row')[2].getBoundingClientRect()
    p.to = [p.source[0]+5*p.dw,target.top+target.height/2]
    p.edge = [scroller.getBoundingClientRect().right-15,p.source[1]]
    p.send = (point,type,element=window)=>element.dispatchEvent(new PointerEvent(type,{pointerId:37,button:0,bubbles:true,clientX:point[0],clientY:point[1]}))
    p.begin = () => p.send(p.source,'pointerdown',bar)
    p.escape = () => window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
  }`)
  await run("probe.begin();probe.send(probe.to,'pointermove')")
  await shot('transfer', 300)
  assert(await js("!!document.querySelectorAll('.tl-row')[2].querySelector('.tl-drop-ghost')"))
  assert(await js("document.querySelector('.drag-hud')?.innerText.includes('休息日')"))
  await run("probe.send(probe.to,'pointerup')")
  await waitFor('.drop-confirm')
  await click('.modal .panel-footer button:first-child')
  assert.equal((await snapshot()).meta.revision, before)
  await run("probe.begin();probe.send(probe.edge,'pointermove')")
  await wait(280)
  assert(await js("document.querySelector('#person-timeline').scrollLeft > probe.scroll + 20"))
  await run("probe.escape();document.querySelector('#person-timeline').scrollLeft=probe.scroll")
  await wait(140)
  assert(await js("!document.querySelector('.drag-hud,.tl-drop-ghost')"))
  assert.equal((await snapshot()).meta.revision, before)
  await run("probe.begin();probe.send([2,80],'pointermove');probe.send([2,80],'pointerup')")
  await wait(80)
  assert.equal((await snapshot()).meta.revision, before)
  await run(`{
    const p=probe
    const next=[p.source[0]+7*p.dw,p.source[1]]
    p.begin()
    p.send(next,'pointermove')
    p.send(next,'pointerup')
  }`)
  await wait(170)
  if (await js("!!document.querySelector('.drop-confirm')")) await click('.modal .panel-footer .btn-primary')
  await waitFor('.toast-undo-btn')
  assert.notDeepEqual(rows(await snapshot()), rows(data))
  await click('.toast-undo-btn')
  for (let i = 0; i < 40 && (await js("!!document.querySelector('.toast-undo-btn')")); i++) await wait(50)
  await wait(220)
  assert.deepEqual(rows(await snapshot()), rows(data))
  console.log('Checked transfer preview, conflict, edge scroll, cancellation, save and undo')
  await run(
    "document.querySelector('.tl-bar').dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:670,clientY:275,pointerType:'mouse'}))"
  )
  await waitFor('.project-tip')
  await shot('peek', 240)
  const context = async (selector) => {
    await run(
      'document.querySelector(' +
        JSON.stringify(selector) +
        ").dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:680,clientY:292}))"
    )
    await waitFor('.project-context')
  }
  // Use the native pointer path to exercise Chromium's :hover and hit testing.
  const point = async (selector) =>
    js(
      '(()=>{const b=document.querySelector(' +
        JSON.stringify(selector) +
        ').getBoundingClientRect();return {x:Math.floor(b.left+b.width/2),y:Math.floor(b.top+b.height/2)}})()'
    )
  wc.sendInputEvent({ type: 'mouseMove', ...(await point('.tl-bar')) })
  await wait(180)
  const more = '.tl-bar:hover .stage-more'
  await waitFor(more)
  assert(await js('document.querySelector(' + JSON.stringify(more) + ').checkVisibility()'))
  assert(
    await js("!document.querySelector('.tl-bar:hover .tl-bar-collab-btn:not(.stage-more)').checkVisibility()")
  )
  const coords = await point(more)
  wc.sendInputEvent({ type: 'mouseMove', ...coords })
  await wait(120)
  await shot('short-actions', 70)
  wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...coords })
  wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...coords })
  await waitFor('.project-context')
  await click('.project-context [data-action=note]')
  await waitFor('.stage-note-edit')
  await click('.stage-note-edit .preset-chip')
  await run(
    "document.querySelector('.stage-note-edit input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}))"
  )
  assert(await js("!!document.querySelector('.stage-note-edit input')"))
  await click('.modal .panel-footer .btn-primary')
  await waitFor('.toast-undo-btn')
  const noted = await snapshot()
  const workload = (s) =>
    s.allocations.map((a) => [a.projectId, a.personId, a.date, a.minutes].join('|')).sort()
  assert.deepEqual(workload(noted), workload(data))
  assert(noted.allocations.some((a) => a.note === '模型R1反馈修改'))
  await click('.toast-undo-btn')
  await wait(300)
  assert.deepEqual(rows(await snapshot()), rows(data))
  await run(
    "document.querySelector('.tl-bar').dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true}))"
  )
  await waitFor('.project-context')
  await run(
    "document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true}))"
  )
  assert(await js("document.activeElement.dataset.action==='remove'"))
  await run('probe.escape()')
  await wait(100)
  assert(await js("!document.querySelector('.project-context')"))
  wc.sendInputEvent({ type: 'mouseMove', x: 20, y: 80 })
  console.log('Checked short-bar menu, stage label without rescheduling, IME, keyboard navigation and undo')
  await context('.tl-bar')
  await shot('context', 200)
  await click('.project-context [data-action=transfer]')
  await waitFor('.participant-add-box')
  assert(await js("document.activeElement.matches('.participant-add-box select')"))
  await wait(240)
  await click('.project-editor [aria-label=关闭]')
  await wait(260)
  assert(await js("!document.querySelector('.project-editor')"))
  await context('.tl-lanes-area')
  await click('.project-context [data-action=new]')
  await waitFor('.project-editor')
  await wait(250)
  await click('.project-editor [aria-label=关闭]')
  await wait(250)
  // Sweep three free working days next week with Chromium pointer events.
  const start = await js(
    "(()=>{const cell=document.querySelector('.tl-lanes-area').getBoundingClientRect();const left=document.querySelector('.tl-corner').getBoundingClientRect().right;return {x:Math.round(left+probe.dw*7.5),y:Math.round(cell.bottom-9)}})()"
  )
  const end = { x: start.x + 2 * (await js('probe.dw')), y: start.y }
  wc.sendInputEvent({ type: 'mouseMove', ...start })
  wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...start })
  await wait(150)
  wc.sendInputEvent({ type: 'mouseMove', button: 'left', modifiers: ['leftButtonDown'], ...end })
  await wait(140)
  wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...end })
  await waitFor('.range-plan')
  await run(
    "{const el=document.querySelector('.drawer-identity-block input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'旅行日历 · 隐藏款底座拆件');el.dispatchEvent(new Event('input',{bubbles:true}))}"
  )
  await shot('quick-range', 350)
  assert(await js("document.querySelector('.range-plan').innerText.includes('可排 3 人天')"))
  await click('.range-plan button')
  assert.equal(await js("document.querySelector('[aria-label=预计人天]').value"), '3')
  assert.equal((await snapshot()).projects.length, data.projects.length)
  await click('.project-editor .panel-footer .btn-primary')
  await wait(460)
  const ranged = await snapshot()
  const id = ranged.projects.find((p) => p.name.startsWith('旅行日历')).id
  assert.equal(ranged.allocations.filter((a) => a.projectId === id).length, 3)
  await run(
    "window.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true,cancelable:true}))"
  )
  await wait(350)
  assert.deepEqual(rows(await snapshot()), rows(data))
  console.log('Checked native range selection, preview, apply, save and undo')
  await context('.tl-bar')
  await click('.project-context [data-action=remove]')
  await waitFor('.modal .btn-danger-solid')
  await click('.modal .btn-danger-solid')
  await waitFor('.toast-undo-btn')
  const smaller = await snapshot()
  assert(smaller.allocations.length < data.allocations.length)
  assert.equal(smaller.projects.length, data.projects.length)
  await click('.toast-undo-btn')
  await wait(240)
  assert.deepEqual(rows(await snapshot()), rows(data))
  await context('.pool-card')
  await click('.project-context [data-action=status]')
  await click('.project-context [role=menuitemradio]:not([aria-checked=true])')
  await waitFor('.toast-undo-btn')
  await click('.toast-undo-btn')
  await wait(200)
  assert.deepEqual(
    (await snapshot()).projects.map((p) => p.status).sort(),
    data.projects.map((p) => p.status).sort()
  )
  console.log('Checked hover, context actions, transfer editor, empty space, remove and update')
  const hot = (key) =>
    run(
      "window.dispatchEvent(new KeyboardEvent('keydown',{key:" +
        JSON.stringify(key) +
        ',ctrlKey:' +
        String(key === 'k') +
        ',bubbles:true}))'
    )
  const type = async (value) => {
    await run(
      "probe.input=document.querySelector('.command-input input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(probe.input," +
        JSON.stringify(value) +
        ");probe.input.dispatchEvent(new Event('input',{bubbles:true}))"
    )
    await wait(80)
  }
  const keypress = async (key, composing = false) => {
    await run(
      "probe.input.dispatchEvent(new KeyboardEvent('keydown',{key:" +
        JSON.stringify(key) +
        ',isComposing:' +
        String(composing) +
        ',bubbles:true,cancelable:true}))'
    )
    await wait(95)
  }
  await hot('k')
  await waitFor('.command-input')
  await shot('commands', 310)
  assert(await js("document.activeElement.matches('.command-input input')"))
  await type('本周')
  await keypress('Enter', true)
  assert(await js("!document.querySelector('.command-period')"))
  await keypress('Enter')
  await waitFor('.command-period')
  await keypress('Escape')
  assert(
    await js("!!document.querySelector('.command-input input')&&!document.querySelector('.command-period')")
  )
  await type('切换')
  await keypress('ArrowDown')
  await keypress('Enter')
  await waitFor('.gantt-calendar')
  await click('.nav-tab')
  await wait(270)
  await run("document.querySelector('#person-timeline').scrollLeft=1500")
  await wait(150)
  await run("document.querySelectorAll('.nav-tab')[2].click()")
  await wait(160)
  await click('.nav-tab')
  await wait(270)
  assert.equal(await js("document.querySelector('#person-timeline').scrollLeft"), 1500)
  await run("document.querySelector('#person-timeline').scrollLeft=probe.scroll")
  await click('.workspace-focus')
  await shot('focus', 430)
  assert(
    await js(
      "document.querySelector('.pool-dock').offsetWidth===0&&document.querySelector('.timeline-card').offsetWidth>innerWidth-50"
    )
  )
  await hot('Escape')
  await wait(160)
  assert(await js("document.querySelector('.pool-dock').offsetWidth>0"))
  await hot('F8')
  await wait(100)
  assert(await js("document.querySelector('.workspace-focus').getAttribute('aria-pressed')==='true'"))
  await hot('F8')
  await wait(120)
  assert(await js("document.querySelectorAll('.sp-bell svg').length===1"))
  console.log('Checked command results, IME guard, keyboard, view memory and focus mode')
}
