// Real Electron pointer capture, wheel and keyboard checks using the timeline fixtures.
const assert = require('node:assert/strict')
const path = require('node:path')
if (require.main === module) {
  process.env.STUDIO_SHOWCASE_ONLY = '1'
  process.env.STUDIO_TIMELINE_CHECK = '1'
  process.env.STUDIO_ZOOM_ONLY = '1'
  require('./design-preview.cjs')
}

module.exports = async ({ js, run, wait, win, wc, key, point, hover, tap, shot, click, until, exists }) => {
  const inspect = () =>
    js(
      '(' +
        function () {
          const control = document.querySelector('.zoom-drum')
          const grid = document.querySelector('#person-timeline')
          const live = parseFloat(grid.querySelector('.timeline-inner').style.getPropertyValue('--dw'))
          const left = grid.querySelector('.tl-corner').getBoundingClientRect().right
          const right = grid.getBoundingClientRect().left + grid.clientLeft + grid.clientWidth
          const headers = Array.from(grid.querySelectorAll('.tl-day-header')).filter((n) => {
            const r = n.getBoundingClientRect(),
              center = (r.left + r.right) / 2
            return center >= left && center < right
          })
          return {
            live,
            aria: Number(control.ariaValueNow),
            left: grid.scrollLeft,
            days: Number(document.querySelector('.zoom-readout b').textContent.match(/(\d+) 天/)?.[1]),
            text: control.ariaValueText,
            corner: grid.querySelector('.tl-corner-sub').textContent,
            shown: headers.length,
            angle: control.querySelector('.zoom-spindle').style.transform,
            size: control.offsetWidth,
            top: document.querySelector('.timeline-toolbar').offsetHeight
          }
        }.toString() +
        ')()'
    )
  const frame = async () => {
    const f = await inspect()
    assert.equal(f.live, f.aria, 'displayed scale must match the grid')
    assert.equal(f.days, f.shown, 'readout must count visible dates')
    assert(f.text.includes(f.days + ' 天'))
    assert(f.corner && f.text.includes(f.corner), 'corner and drum have the same live range')
    assert(f.top <= 40 && f.size >= 70, 'zoom is visible on the toolbar')
    return f
  }
  assert(!(await exists('#timeline-options [role=slider],#timeline-options input[type=range]')))
  assert(!(await exists('.zoom-drum svg,.zoom-calendar,.zoom-readout .pai')))
  // Observe real Web Audio nodes in this muted window. We do not record device audio.
  const spy = () =>
    run(
      '(' +
        function () {
          window.sampleLog = []
          const Audio = window.AudioContext
          window.AudioContext = class extends Audio {
            createBufferSource() {
              const node = super.createBufferSource()
              let amp
              const connect = node.connect.bind(node)
              node.connect = (out) => {
                amp = out.gain
                return connect(out)
              }
              const start = node.start.bind(node)
              node.start = () => {
                window.sampleLog.push({
                  duration: Math.round(node.buffer.duration * 1000),
                  volume: amp.value,
                  rate: node.playbackRate.value,
                  at: performance.now()
                })
                start()
              }
              return node
            }
          }
        }.toString() +
        ')()'
    )
  await spy()
  const sound = () => js('window.sampleLog')
  const showAudio = async () => {
    await click('.topbar [aria-label=设置]')
    await click('.settings-layout nav button:nth-child(3)')
    await wait(230)
  }
  const closeAudio = async () => {
    await click('.settings-modal .btn-icon')
    await wait(250)
  }
  const start = await frame()
  assert.equal(start.live, 56)
  const pos = await point('.zoom-drum')
  await shot('zoom-idle', 150)
  await hover(pos)
  await shot('zoom-wheel', 590)
  assert(await js("getComputedStyle(document.querySelector('.zoom-readout')).visibility==='visible'"))
  assert.equal((await sound()).length, 0, 'hover should be silent')
  const pointer = (type, dx = 0, modifiers = [], count = 1) =>
    wc.sendInputEvent({ type, x: pos.x + dx, y: pos.y, modifiers, button: 'left', clickCount: count })
  pointer('mouseDown')
  await wait(80)
  pointer('mouseMove', 45, ['leftButtonDown'])
  await wait(80)
  const dragged = await frame()
  assert(dragged.live > 80 && dragged.days < start.days && start.angle !== dragged.angle)
  assert(Math.abs(dragged.left / dragged.live - start.left / start.live) < 0.025)
  await shot('zoom-drag', 180)
  assert.equal((await sound()).length, 1, 'drag starts a tick')
  assert.equal((await sound())[0].duration, 30)
  await key('Escape')
  pointer('mouseUp', 45)
  await wait(200)
  assert.equal((await frame()).live, 56)
  // Cancel after the view has clamped to the very last visible day.
  await run("document.querySelector('#person-timeline').scrollLeft=50000")
  await wait(240)
  const far = await frame()
  await hover(pos)
  pointer('mouseDown')
  pointer('mouseMove', -140, ['leftButtonDown'])
  await wait(180)
  assert.equal((await frame()).live, 20)
  await key('Escape')
  pointer('mouseUp', -140)
  await wait(250)
  assert.equal((await frame()).left, far.left, 'cancel restores the viewport even at the far edge')
  await run("document.querySelector('#person-timeline').scrollLeft=" + start.left)
  await wait(260)
  await hover(pos)
  pointer('mouseDown')
  await wait(40)
  for (let dx = 2; dx <= 44; dx += 2) pointer('mouseMove', dx, ['leftButtonDown', 'shift'])
  pointer('mouseUp', 44, ['shift'])
  await wait(200)
  const fine = await frame()
  assert(fine.live > 56 && fine.live < 65)
  assert(Math.abs(fine.left / fine.live - start.left / start.live) < 0.025)
  await key('Right')
  await wait(150)
  assert.equal((await frame()).live, fine.live + 1)
  await key('Home')
  await wait(140)
  assert.equal((await frame()).live, 20)
  assert(await exists('button[aria-label=缩小时间轴]:disabled'))
  await key('End')
  await wait(140)
  assert.equal((await frame()).live, 130)
  assert(await exists('button[aria-label=放大时间轴]:disabled'))
  assert.equal((await sound()).at(-1).duration, 44, 'end stop uses a deeper sound')
  const endCount = (await sound()).length
  await key('End')
  assert.equal((await sound()).length, endCount, 'pushing against a stop is silent')
  await tap(await point('button[aria-label=缩小时间轴]'))
  assert((await frame()).live < 130)
  await tap(await point('button[aria-label=放大时间轴]'))
  assert.equal((await frame()).live, 130)
  await hover(pos)
  for (const n of [1, 2]) {
    pointer('mouseDown', 0, [], n)
    pointer('mouseUp', 0, [], n)
    await wait(48)
  }
  await wait(540)
  const fitted = await frame()
  assert.equal(fitted.days, 21, 'double click fits 21 days')
  wc.sendInputEvent({ type: 'mouseWheel', ...pos, deltaX: 0, deltaY: 120, canScroll: true })
  await wait(350)
  const wheeled = await frame()
  assert(wheeled.live > fitted.live, 'wheel zooms in')
  await run(
    "document.querySelector('.zoom-drum').dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaX:-80}))"
  )
  await wait(265)
  const horizontal = await frame()
  assert(horizontal.live < wheeled.live, 'horizontal touchpad scroll zooms out')
  const cursor = await point('.tl-lanes-area', 0.2)
  const rel = await js(
    JSON.stringify(cursor.x) +
      " - document.querySelector('#person-timeline .tl-corner').getBoundingClientRect().right"
  )
  const day = (horizontal.left + rel) / horizontal.live
  await run(
    "for(let i=0;i<8;i++)document.querySelector('#person-timeline').dispatchEvent(new WheelEvent('wheel',{clientX:" +
      cursor.x +
      ',bubbles:true,cancelable:true,ctrlKey:true,deltaY:-28}))'
  )
  await wait(300)
  const anchored = await frame()
  assert(anchored.live > horizontal.live)
  assert(
    Math.abs((anchored.left + rel) / anchored.live - day) < 0.03,
    'Ctrl+wheel keeps cursor date during bursts'
  )
  const notes = await sound()
  assert(notes.some((n) => n.volume < 0.15 && n.volume > 0))
  assert(notes.some((n) => n.rate !== 1))
  await showAudio()
  assert(await exists('[data-wheel-sound=soft][aria-pressed=true]'))
  await shot('wheel-sound', 120)
  await click('[data-wheel-sound=clear]')
  assert((await sound()).at(-1).volume > notes[0].volume, 'sound preview')
  await click('[data-wheel-sound=off]')
  assert.equal((await sound()).length, notes.length + 1)
  await closeAudio()
  await win.loadFile(path.resolve('out/renderer/index.html'))
  await until(() => exists('.timeline-zoom'), 'zoom reload')
  await wait(620)
  assert.equal((await frame()).live, anchored.live)
  await spy()
  await tap(await point('button[aria-label=缩小时间轴]'))
  assert((await frame()).live < anchored.live)
  assert.equal((await sound()).length, 0, 'mute survives reload')
  await showAudio()
  assert(await exists('[data-wheel-sound=off][aria-pressed=true]'))
  await click('[data-wheel-sound=soft]')
  assert.equal((await sound()).length, 1)
  await closeAudio()
  await tap(await point('button[aria-label=放大时间轴]'))
  assert.equal((await sound()).length, 2, 'sound resumes after unmute')
  console.log('PASS wheel audio: hover, dry tick, end stop, blocked input, audition, mute and persistence')
  await click('.timeline-toolbar .segmented-btn:nth-of-type(2)')
  await wait(260)
  await run("document.querySelector('#person-timeline').scrollLeft=" + start.left)
  await wait(270)
  assert.equal((await frame()).live, 56)
  console.log(
    'PASS zoom: visible dates, drag, Esc, Shift precision, keys, wheel, trackpad, cursor anchor, fit, reload'
  )
}
