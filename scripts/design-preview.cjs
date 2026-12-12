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
  setTimeout(() => app.exit(1), 45000).unref()
  app
    .whenReady()
    .then(async () => {
      const out = path.resolve('release/design-check')
      fs.mkdirSync(out, { recursive: true })
      const win = BrowserWindow.getAllWindows()[0]
      const wc = win.webContents
      let frame
      wc.on('paint', (_, __, img) => {
        frame = img
      })
      wc.setFrameRate(30)
      const js = (s) => wc.executeJavaScript(s)
      const run = (s) => js(s + ';true')
      const shot = async (name, ms = 650) => {
        await wait(ms)
        assert(frame && !frame.isEmpty())
        fs.writeFileSync(path.join(out, name + '.png'), frame.toPNG())
        const issues = await js(
          `[...document.querySelectorAll('.topbar,.sp-tools,.nav-tabs,.topbar-actions,.toolbar')].filter(el=>el.scrollWidth>el.clientWidth+1||el.getBoundingClientRect().right>innerWidth+1).map(el=>el.className)`
        )
        console.log(name, frame.getSize(), issues)
        if (issues.length) throw Error('clipped controls')
      }
      await shot('welcome', 1250)
      await run("document.querySelector('.brand-pai').click()")
      await run("document.querySelector('.welcome .empty-state-actions button:last-child').click()")
      await shot('practice')
      await run("document.querySelector('.practice-row button').click()")
      await run("document.querySelector('.lesson-actions .btn-primary').click()")
      await shot('practiced')
      assert.equal(await js('(async()=> (await window.studioApi.getSnapshot()).data.projects.length)()'), 0)
      await run("document.querySelector('.companion-dialog .btn-icon').click()")
      assert.equal(await js('(async()=> (await window.studioApi.loadDemoData()).ok)()'), true)
      await win.loadFile(path.resolve('out/renderer/index.html'))
      await shot('workspace', 950)
      assert(
        await js("document.querySelector('.topbar-actions').getBoundingClientRect().right<=innerWidth-138")
      )
      assert(await js("getComputedStyle(document.querySelector('.topbar')).webkitAppRegion==='drag'"))
      assert(await js("getComputedStyle(document.querySelector('.brand-pai')).webkitAppRegion==='no-drag'"))
      await run("document.querySelector('.topbar-actions button').click()")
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
          await js("document.querySelector('.topbar-actions').getBoundingClientRect().right<=innerWidth-138")
        )
      }
      win.setContentSize(1440, 880)
      await wait(400)
      for (const [i, name] of ['gantt', 'board', 'list'].entries()) {
        await run("document.querySelectorAll('.nav-tab')[" + (i + 1) + '].click()')
        await shot(name)
      }
      await run("document.querySelector('.sp-search').click()")
      await shot('search')
      await run("document.querySelector('.sp-modal button[aria-label=关闭]').click()")
      await run("document.querySelector('.topbar-actions .btn-primary').click()")
      await shot('editor')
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
