// Capture the real renderer with an isolated workspace populated only by the built-in demo.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { setTimeout: wait } = require('node:timers/promises')
const electron = require('electron')
const assert = require('node:assert/strict')
if (!process.versions.electron) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-design-'))
  const result = spawnSync(electron, [__filename], {
    windowsHide: true,
    stdio: 'inherit',
    env: { ...process.env, ELECTRON_RENDERER_URL: '', STUDIO_PREVIEW_ROOT: root }
  })
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  process.exitCode = result.status ?? 1
} else {
  const { app, BrowserWindow } = electron
  // Exercise the IPC link targets without launching a browser in the test.
  const opened = []
  electron.shell.openExternal = async (url) => {
    opened.push(url)
  }
  app.getVersion = () => require('../package.json').version
  const profile = process.env.STUDIO_PREVIEW_ROOT
  assert(profile)
  app.setPath('appData', profile)
  app.setPath('userData', profile)
  app.disableHardwareAcceleration()
  app.commandLine.appendSwitch('force-device-scale-factor', '1')
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
  app.on('browser-window-created', (_, win) => {
    win.show = () => {}
  })
  os.networkInterfaces = () => ({
    'vEthernet (WSL)': [{ address: '172.17.144.1', internal: false }],
    'Wi-Fi': [{ address: '192.168.1.34', internal: false }]
  })
  require('../out/main/index.js')
  setTimeout(() => app.exit(1), 180000).unref()
  app
    .whenReady()
    .then(async () => {
      const out = path.resolve('release/design-check')
      fs.mkdirSync(out, { recursive: true })
      const win = BrowserWindow.getAllWindows()[0]
      const wc = win.webContents
      wc.setAudioMuted(true) // Never play the test wheel through the user's speakers.
      wc.on('console-message', (e) => {
        if (e.level === 'error' || e.level === 'warning')
          console.error(e.message?.slice(0, 360), e.sourceId?.slice(-40), e.lineNumber)
      })
      let frame
      wc.on('paint', (_, __, img) => {
        frame = img
      })
      wc.setFrameRate(30)
      const js = (s) =>
        wc.executeJavaScript(s).catch((err) => {
          console.error('UI check failed', s.slice(0, 130))
          throw err
        })
      const run = (s) => js(s + ';true')
      const shot = async (name, ms = 650) => {
        await wait(ms)
        assert(frame && !frame.isEmpty())
        fs.writeFileSync(path.join(out, name + '.png'), frame.toPNG())
        if (name === 'zoom-idle') {
          const bounds = await js(
            "(()=>{const b=document.querySelector('.timeline-toolbar .segmented').getBoundingClientRect(),right=document.querySelector('.timeline-options-btn').getBoundingClientRect().right;return {x:Math.floor(b.left)-3,y:Math.round(b.top-8),width:Math.ceil(right-b.left)+11,height:48}})()"
          )
          fs.writeFileSync(path.join(out, 'wheel-detail.png'), frame.crop(bounds).toPNG())
        }
        const issues = await js(
          `[...document.querySelectorAll('.topbar,.sp-tools,.nav-tabs,.topbar-actions,.toolbar,.settings-content,.settings-footer,.project-rail,.project-content section:not([hidden]),.project-editor .panel-footer')].filter(el=>el.scrollWidth>el.clientWidth+1||el.getBoundingClientRect().right>innerWidth+1).map(el=>el.className)`
        )
        console.log(name, frame.getSize(), issues)
        if (issues.length) throw Error('clipped controls')
      }
      const click = async (selector) => {
        await run('document.querySelector(' + JSON.stringify(selector) + ').click()')
        await wait(75)
      }
      const openSettings = () => click('.topbar [aria-label=设置]')
      const page = (n) => click('.settings-layout nav button:nth-child(' + n + ')')
      for (let i = 0; i < 70 && !(await js("!!document.querySelector('.welcome')")); i++) await wait(90)
      if (process.env.STUDIO_SHOWCASE_ONLY) {
        await require('./showcase.cjs')({ js, wait, run, shot, click, win, profile })
        return app.exit(0)
      }
      await shot('welcome', 800)
      await run("document.querySelector('.brand-pai').click()")
      await run("document.querySelector('.welcome .empty-state-actions button:last-child').click()")
      await shot('practice')
      await run("document.querySelector('.practice-row button').click()")
      await run("document.querySelector('.lesson-actions .btn-primary').click()")
      await shot('practiced')
      assert.equal(await js('(async()=> (await window.studioApi.getSnapshot()).data.projects.length)()'), 0)
      await run("document.querySelector('.companion-dialog .btn-icon').click()")
      await openSettings()
      await page(2)
      await click('.demo-row button')
      await wait(250)
      assert.equal(await js('(async()=> (await window.studioApi.getSnapshot()).data.projects.length)()'), 4)
      await win.loadFile(path.resolve('out/renderer/index.html'))
      await shot('workspace', 950)
      if (process.env.STUDIO_SCALE_ONLY) {
        await require('./scale-check.cjs')({ js, run, shot, wait, click, win })
        return app.exit(0)
      }
      const checkTheme = async () =>
        require('./theme-check.cjs')({ js, run, shot, wait, click, openSettings, page, win })
      if (process.env.STUDIO_DARK_ONLY) {
        await checkTheme()
        return app.exit(0)
      }
      assert(await js("!!document.querySelector('.nav-tabs .sliding-thumb')"))
      const range = () => js("document.querySelector('.tl-corner-sub').innerText")
      const before = await range()
      const left = await js("document.querySelector('#person-timeline').scrollLeft")
      await run("document.querySelector('#person-timeline').scrollLeft += 1600")
      await wait(350)
      assert.notEqual(await range(), before)
      assert(
        await js(
          "[...document.querySelectorAll('.person-cell-meta')].every(x=>x.innerText.includes('已排 0 人天'))"
        )
      )
      await run("document.querySelector('#person-timeline').scrollLeft = " + left)
      await wait(350)
      assert.equal(await range(), before)
      await require('./interaction-check.cjs')({ js, run, shot, wait, click, wc })
      if (process.env.STUDIO_INTERACTION_ONLY) return app.exit(0)
      await run(`{
        const input = document.querySelector('.pool-dock input')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'__no_matching_project__')
        input.dispatchEvent(new Event('input',{bubbles:true}))
      }`)
      await wait(200)
      assert(await js("document.querySelector('.pool-empty')?.innerText.includes('清除筛选')"))
      await run("document.querySelector('.pool-empty button').click()")
      await wait(150)
      assert(await js("!!document.querySelector('.pool-card')"))
      assert(
        await js("document.querySelector('.topbar-actions').getBoundingClientRect().right<=innerWidth-138")
      )
      assert(await js("getComputedStyle(document.querySelector('.topbar')).webkitAppRegion==='drag'"))
      assert(await js("getComputedStyle(document.querySelector('.brand-pai')).webkitAppRegion==='no-drag'"))
      await run("document.querySelector('[data-team-control]').click()")
      await shot('collaboration')
      await run("document.querySelector('.role-choices button').click()")
      await shot('hosting')
      assert.equal(await js("document.querySelector('.team-modal select').value"), '192.168.1.34')
      await run("document.querySelector('.back-role').click()")
      await run("document.querySelector('.role-choices button:last-child').click()")
      await shot('joining')
      await run("document.querySelector('.team-modal .btn-icon').click()")
      await run("document.querySelector('.timeline-options-btn').click()")
      await shot('view-options')
      await run("document.querySelector('#timeline-options button:last-child').click()")
      await run("document.querySelector('#timeline-options button:last-child').click()")
      await run("document.querySelector('.timeline-options-btn').click()")
      await run("document.querySelector('.tool-assistant').click()")
      await shot('assistant')
      assert.equal(await js("document.querySelector('.companion-dialog [role=alert]')?.innerText || ''"), '')
      await run("document.querySelectorAll('.assistant-pages button')[3].click()")
      await shot('agent')
      await run("document.querySelectorAll('.assistant-pages button')[2].click()")
      await shot('model')
      await run("document.querySelector('.companion-dialog .btn-icon').click()")
      await run("document.querySelector('.tools-more').click()")
      await shot('more')
      await run("document.querySelector('.tools-more').click()")
      for (const width of [1024, 1131, 1281]) {
        win.setContentSize(width, 660)
        await shot('compact-' + width, 460)
        assert(
          await js("document.querySelector('.tool-assistant').getBoundingClientRect().bottom <= innerHeight")
        )
        assert(
          await js("document.querySelector('.topbar-actions').getBoundingClientRect().right<=innerWidth-138")
        )
      }
      win.setContentSize(1440, 880)
      await wait(400)
      for (const [i, name] of ['gantt', 'board', 'list'].entries()) {
        await run("document.querySelectorAll('.nav-tab')[" + (i + 1) + '].click()')
        await shot(name)
        if (name === 'board') {
          assert(
            await js(
              "document.querySelector('.kanban-board').scrollWidth <= document.querySelector('.kanban-board').clientWidth"
            )
          )
          assert(await js("!!document.querySelector('.hours-meter')"))
        }
      }
      await run("document.querySelector('.sp-search').click()")
      await shot('search')
      await run("document.querySelector('.sp-modal button[aria-label=关闭]').click()")
      await run("document.querySelector('.topbar-actions .btn-primary').click()")
      await shot('editor')
      const editorPage = (key) => click('.project-rail [data-page=' + key + ']')
      const input = (selector, value) =>
        run(
          `{const el=document.querySelector('${selector}');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'${value}');el.dispatchEvent(new Event('input',{bubbles:true}))}`
        )
      await input('.drawer-identity-block input', '星际漫游系列盲盒')
      await input('.basic-pair input[type=number]', '15')
      win.setContentSize(1024, 660)
      await shot('editor-small')
      await editorPage('team')
      await click('.assignment-title .btn')
      await shot('editor-assign')
      await click('.participant-add-box .btn-primary')
      await shot('editor-team')
      assert.equal(await js("document.querySelectorAll('.stage-card').length"), 1)
      await click('.adjust-stage')
      await input('.participant-add-box input[type=number]', '3')
      await click('.participant-add-box .btn-primary')
      assert.equal(await js("document.querySelectorAll('.stage-card').length"), 1)
      assert(await js("document.querySelector('.stage-info').innerText.includes('3 人天')"))
      await click('.assignment-title .btn')
      await click('.participant-add-box .btn-primary')
      assert.equal(await js("document.querySelectorAll('.stage-card').length"), 2)
      await shot('editor-split')
      await editorPage('details')
      await shot('editor-details')
      await editorPage('media')
      await shot('editor-media')
      await editorPage('basic')
      assert.equal(
        await js("document.querySelector('.drawer-identity-block input').value"),
        '星际漫游系列盲盒'
      )
      await click('.project-editor .panel-footer .btn-primary')
      await wait(350)
      const savedRows = () =>
        js(`window.studioApi.getSnapshot().then(({data})=>{
        const id=data.projects.find(p=>p.name==='星际漫游系列盲盒').id
        return data.allocations.filter(a=>a.projectId===id).map(({personId,date,minutes,note})=>[personId,date,minutes,note]).sort()
      })`)
      const beforeEdit = await savedRows()
      assert.equal(
        beforeEdit.reduce((total, r) => total + r[2], 0),
        7200
      )
      assert.equal(new Set(beforeEdit.map((r) => r[0])).size, 2)
      const reopen = () =>
        run(
          "[...document.querySelectorAll('.project-open')].find(b=>b.textContent==='星际漫游系列盲盒').click()"
        )
      await reopen()
      await shot('overview')
      await input('.drawer-identity-block input', '临时修改')
      await click('.project-head button')
      await click('.modal .btn-danger-solid')
      await wait(270)
      await reopen()
      await click('.more-fields summary')
      await input('.basic-pair input[type=number]', '16')
      await click('.project-editor .panel-footer .btn-primary')
      await wait(300)
      assert.deepEqual(await savedRows(), beforeEdit)
      assert(await js("!document.querySelector('.project-editor')"))
      await win.loadFile(path.resolve('out/renderer/index.html'))
      await wait(700)
      win.setContentSize(1024, 660)
      await openSettings()
      await shot('settings')
      const checkSettings = async () => {
        assert(await js("document.querySelector('.settings-modal').clientWidth >= 760"))
        assert(
          await js(
            "document.querySelector('.settings-content').scrollHeight <= document.querySelector('.settings-content').clientHeight + 1"
          )
        )
      }
      await checkSettings()
      await page(3)
      await shot('appearance')
      await checkSettings()
      await page(4)
      await shot('about')
      await checkSettings()
      assert(
        await js(
          "document.querySelector('.about-banner h2 span').getBoundingClientRect().right < document.querySelector('.about-calendar .pai').getBoundingClientRect().left"
        )
      )
      await page(1)
      assert.equal(await js("document.querySelector('.week-capacity b').innerText"), '40 小时')
      for (let i = 1; i <= 5; i++) await click('.day-buttons button:nth-child(' + i + ')')
      assert(await js("document.querySelector('.settings-footer .btn-primary').disabled"))
      await click('.week-presets button:last-child')
      await click('[aria-label=减少半小时]')
      assert.equal(await js("document.querySelector('.week-capacity b').innerText"), '45 小时')
      await page(4)
      assert.equal(await js("document.querySelector('.credit-row strong').innerText"), 'chankamman')
      for (const id of ['author', 'x', 'project', 'issues']) await click('[data-link=' + id + ']')
      assert.deepEqual(opened, [
        'https://github.com/chankamman-dev',
        'https://x.com/chankamman1',
        'https://github.com/chankamman-dev/studio-planner-public',
        'https://github.com/chankamman-dev/studio-planner-public/issues'
      ])
      assert.equal(await js("window.studioApi.openAboutLink('other').then(r=>r.ok)"), false)
      await click('.settings-modal .btn-icon')
      assert(
        await js("document.querySelector('.settings-footer [role=alert]').innerText.includes('尚未保存')")
      )
      await click('.settings-footer .btn-primary')
      await page(1)
      await click('.rule-switch')
      await click('.settings-footer .btn-primary')
      await wait(400)
      const snapshot = await js('window.studioApi.getSnapshot().then(r=>r.data)')
      assert.deepEqual(snapshot.settings.workdays, [1, 2, 3, 4, 5, 6])
      assert.equal(snapshot.settings.defaultDailyCapacityMinutes, 450)
      assert.equal(snapshot.settings.showOverload, false)
      await openSettings()
      await page(2)
      await click('.backup-summary button')
      await shot('settings-data')
      assert(await js("document.querySelector('.settings-footer').innerText.includes('已备份')"))
      assert.equal(await js("document.querySelectorAll('.settings-path').length"), 3)
      await click('.settings-modal .btn-icon')
      await checkTheme()
      win.setMinimumSize(600, 300)
      win.setContentSize(864, 354)
      await win.loadFile(require('./pai-gallery.cjs')(out))
      await shot('paipai', 1050)
      for (const mood of ['happy', 'quiet', 'looking', 'loading', 'idle']) {
        await run("document.querySelector('[data-mood=" + mood + "]').click()")
        assert(await js("!!document.querySelector('.brand-pai .pai-" + mood + "')"))
      }
      app.exit(0)
    })
    .catch((err) => {
      console.error(err)
      app.exit(1)
    })
}
