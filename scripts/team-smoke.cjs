// Run after npm run build. Two independent, hidden Electron instances on loopback only.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { setTimeout: wait } = require('node:timers/promises')
const electron = require('electron')
const { role, root } = process.env

async function launch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-planner-smoke-'))
  const children = ['host', 'guest'].map((role) =>
    spawn(electron, [__filename, ...process.argv.slice(2)], {
      windowsHide: true,
      stdio: 'inherit',
      env: { ...process.env, ELECTRON_RENDERER_URL: '', role, root: dir }
    })
  )
  const codes = await Promise.all(children.map((c) => new Promise((resolve) => c.on('exit', resolve))))
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  if (!codes.every((code) => code === 0)) throw Error('Electron smoke test failed: ' + codes)
  console.log(
    'PASS: two Electron windows, project pins, clips, live cursor, edit notice, SKU, conflict, backup, cache, reconnect, revocation, multi-select, undo/redo, history, XLSX/PNG/PDF'
  )
}

// Exercise the actual preload, protected storage and provider HTTP path with fake data only.
async function checkAssistant(api, js) {
  const { createServer } = require('node:http')
  const ask = (action, extra) => api('assistant', { action, ...extra })
  const model = 'test-only'
  let body = '',
    auth = ''
  const server = createServer(async (req, res) => {
    auth = req.headers.authorization
    for await (const chunk of req) body += chunk.toString()
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '本机模拟答复' } }] }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const endpoint = 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions'
    const settings = await ask('save', { endpoint, model, key: 'fake-key' })
    assert.equal(settings.hasKey, true)
    assert.equal(settings.key, undefined)
    assert.equal((await ask('ask', { endpoint, model, question: '查询七天产能' })).text, '本机模拟答复')
    assert.equal(auth, 'Bearer fake-key')
    assert(!body.includes('主机人员') && body.includes('availableMinutes'))
    assert.equal((await ask('clear')).model, '')
    const wco = await js('navigator.windowControlsOverlay?.visible')
    console.log('Window controls overlay visible:', wco)
    if (process.platform === 'win32') assert.equal(wco, true)
  } finally {
    server.close()
  }
}

async function run(win) {
  const js = (source) => win.webContents.executeJavaScript(source)
  win.webContents.setBackgroundThrottling(false)
  const until = async (fn, what) => {
    for (let n = 0; n < 120; n++) {
      const value = await fn()
      if (value) return value
      await wait(100)
    }
    throw Error(
      'Timeout: ' + what + ' ' + (await js("document.querySelector('[role=alert]')?.innerText || ''"))
    )
  }
  const signal = (name, data = 'ok') => fs.writeFileSync(path.join(root, name), data)
  const read = (name) =>
    until(() => fs.existsSync(path.join(root, name)) && fs.readFileSync(path.join(root, name), 'utf8'), name)
  const api = async (key, ...args) => {
    const result = await js('window.studioApi.' + key + '(...' + JSON.stringify(args) + ')')
    if (!result.ok) throw Error(key + ' ' + result.error)
    return result.data
  }
  const cmd = (action, extra) => api('team', { action, ...extra })
  // The compact rail uses shorter labels, with full accessible names.
  const clickTool = (name) =>
    until(
      () =>
        js(`!![...document.querySelectorAll('.sp-tools > button')].find(b =>
      b.checkVisibility() && !b.disabled && b.getAttribute('aria-label') === ${JSON.stringify(name)} && (b.click(), true))`),
      name
    )
  const click = (label) =>
    until(
      () =>
        js(
          "!![...document.querySelectorAll('button')].find(b => !b.disabled && b.innerText.trim() === " +
            JSON.stringify(label) +
            ' && (b.click(), true))'
        ),
      label
    )
  const fill = (selector, value) =>
    js(
      '(() => { const input = document.querySelector(' +
        JSON.stringify(selector) +
        "); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input," +
        JSON.stringify(value) +
        "); input.dispatchEvent(new Event('input', { bubbles: true })) })()"
    )
  const visible = (text) =>
    until(() => js('document.body.innerText.includes(' + JSON.stringify(text) + ')'), text)
  await visible('协作')
  if (role === 'host') {
    await api('savePerson', { name: '主机人员', dailyCapacityMinutes: 480 })
    await checkAssistant(api, js)
    if (process.argv.includes('--check-mcp')) {
      await api('assistant', { action: 'enable' })
      try {
        const cfg = await api('assistant', { action: 'config' })
        await require('./check-mcp.cjs')(cfg.text)
      } finally {
        await api('assistant', { action: 'disable' })
      }
    }
    await click('协作')
    await visible('邀请同事')
    await js("document.querySelector('.role-choices button:first-child').click()")
    await click('开启共享')
    await visible('生成邀请')
    await fill('.team-modal input[maxlength]', '撤回测试')
    await click('生成邀请')
    await visible('等待 撤回测试 加入')
    await click('取消这条邀请')
    await visible('邀请新成员')
    await fill('.team-modal input[maxlength]', '成员甲')
    await click('生成邀请')
    const code = await until(
      () => js("document.querySelector('.team-modal input[readonly]')?.value"),
      'invite'
    )
    await click('完成')
    await click('共享中')
    await visible('等待 成员甲 加入')
    assert.equal(await js("document.querySelector('.team-modal input[readonly]').value"), code)
    signal('invite', code)
    await click('完成')
    await read('point')
    await until(
      () => js("document.querySelector('.sp-cursor')?.innerText.includes('成员甲')"),
      'guest cursor'
    )
    signal('seen')
    await read('saved')
    await visible('共同项目')
    await visible('成员甲 正在编辑')
    await visible('2 人在线')

    const data = await api('getSnapshot')
    const p = data.projects[0]
    assert.equal(p.name, '共同项目')
    assert.equal(p.images.length, 1)
    await api('saveProject', {
      ...p,
      name: '主机已更新',
      allocations: data.allocations,
      expectedUpdatedAt: p.updatedAt
    })
    signal('edited')
    await read('checked')
    const marked = await api('getSnapshot')
    assert.equal(marked.projects[0].markers[0].note, '成员标记')
    assert.equal(marked.projects[0].markers[0].date, '2026-12-10')
    await until(
      () => js("document.querySelector('.marker-list-button small')?.innerText === '1'"),
      'guest pin appears on host'
    )
    await api('work', {
      kind: 'marker',
      projectId: p.id,
      date: '2026-12-10',
      expectedVersion: marked.projects[0].markers[0].version,
      value: { note: '主机已核对', color: '#0d9488' }
    })
    signal('reviewed')
    const otherId = await read('split')
    const checked = await api('getSnapshot')
    assert.equal(checked.projects.find((x) => x.id === p.id).markers[0].note, '主机已核对')
    assert.equal(checked.projects.find((x) => x.id === otherId).markers[0].note, '仅第二个项目')
    assert.deepEqual(
      checked.allocations.filter((a) => a.projectId === otherId).map((a) => a.segmentId || ''),
      ['', 'clip_2']
    )
    await until(
      () => js("document.querySelector('.marker-list-button small')?.innerText === '2'"),
      'two synced pins on one date'
    )
    signal('splitChecked')
    await read('cleaned')
    assert.equal((await api('getSnapshot')).projects.length, 1)
    await api('work', { kind: 'backup' })
    const saved = await api('work', { kind: 'backups' })
    assert(saved.backups.length > 0)
    await cmd('stop')
    await cmd('host', { address: '127.0.0.1' })
    signal('restarted')
    await read('resumed')
    const info = await cmd('status')
    assert.equal(info.members.length, 1)
    await cmd('revoke', { id: info.members[0].id })
    signal('removed')
    await read('finished')
    await cmd('stop')
    await click('多选')
    await until(() => js("!!document.querySelector('[data-select-bar]')"), 'timeline')
    await js(
      "document.querySelector('[data-select-bar]').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,ctrlKey:true}))"
    )
    await visible('1 条排期')
    await fill('input[aria-label=偏移天数]', '1')
    await click('移动或改派')
    await visible('已更新 1 个项目')
    assert.equal((await api('getSnapshot')).allocations[0].date, '2026-12-11')
    await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true}))")
    await visible('已撤销')
    assert.equal((await api('getSnapshot')).allocations[0].date, '2026-12-10')
    await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'y',ctrlKey:true}))")
    await visible('已重做')
    await clickTool('更多工具')
    await click('操作历史')
    await visible('恢复到操作前')
    await click('完成')
    await clickTool('我的工作台')
    await until(() => js(`!!document.querySelector('[aria-label=我的排期身份]')`), 'my view')
    await click('完成')
    await clickTool('全局搜索')
    await fill('.sp-modal input', '主机已更新')
    await visible('1 个项目')
    await click('完成')
    await clickTool('更多工具')
    await click('导入与导出')
    await js(
      'window.spExports=[]; const make=URL.createObjectURL.bind(URL); URL.createObjectURL=blob=>{window.spBlob=blob;return make(blob)}; HTMLAnchorElement.prototype.click=async function(){const data=await window.spBlob.arrayBuffer();window.spExports.push([this.download,...new Uint8Array(data).slice(0,4)])};true'
    )
    for (const label of ['导出 Excel', '导出 PNG 长图', '导出 PDF']) await click(label)
    await until(() => js('window.spExports.length===3'), 'exports')
    const exports = await js('window.spExports')
    assert.equal(exports.find((v) => v[0].endsWith('.png'))[1], 137)
    assert.equal(exports.find((v) => v[0].endsWith('.xlsx'))[1], 80)
    assert.equal(exports.find((v) => v[0].endsWith('.pdf'))[1], 37)
  } else {
    const invite = await read('invite')
    await click('协作')
    await visible('我有邀请')
    await js("document.querySelector('.role-choices button:last-child').click()")
    await visible('加入同事的工作区')
    await fill('.team-modal textarea', 'SP1:broken')
    await visible('请粘贴主机生成的完整邀请')
    await fill('.team-modal textarea', invite)
    await visible('目标主机 127.0.0.1')
    await click('加入工作区')
    await visible('团队协作')
    await click('关于')
    await visible('chankamman')
    assert(
      await js(
        "!!document.querySelector('.credit-row') && document.querySelectorAll('.settings-layout nav button').length===2 && !document.querySelector('.settings-layout nav').innerText.includes('排期规则')"
      )
    )
    await click('完成')
    assert.equal(await js("window.studioApi.assistant({action:'enable'}).then(r=>r.ok)"), false)
    await visible('2 人在线')
    await wait(150)
    await js("window.dispatchEvent(new PointerEvent('pointermove',{clientX:60,clientY:200}))")
    signal('point')
    await read('seen')
    const data = await api('getSnapshot')
    assert.equal(data.meta.mode, 'member')
    const ownerId = data.people[0].id
    await assert.rejects(api('savePerson', { name: '拒绝', dailyCapacityMinutes: 480 }), /管理员/)
    const img = await api(
      'saveImageDataUrl',
      'data:image/png;base64,' +
        fs.readFileSync(path.join(__dirname, '../build/icon.png')).toString('base64'),
      'icon.png'
    )
    const draft = {
      name: '共同项目',
      ownerId,
      color: '#336699',
      notes: '',
      plannedMinutes: 480,
      images: [img],
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      allocations: [{ date: '2026-12-10', minutes: 480 }]
    }
    const p = await api('saveProject', draft)
    await visible('共同项目')
    await js(
      "new Promise((resolve,reject) => {const i = new Image(); i.onload=()=>resolve(i.width); i.onerror=()=>reject(Error('image')); i.src='sp-media://local/thumb/" +
        img.filename +
        "'})"
    )
    await js("document.querySelectorAll('.nav-tab')[3].click()")
    await click('编辑')
    await js("document.querySelector('[data-page=media]').click()")
    if (!(await js("document.body.innerText.includes('添加款式')")))
      await js(
        "[...document.querySelectorAll('.drawer-collapse-trigger')].find(e=>e.innerText.includes('款式与送审')).click()"
      )
    await click('添加款式')
    await click('新增送审')
    await click('新增送审')
    await click('版本对比')
    await visible('收起对比')

    await js("document.querySelector('[data-page=basic]').click()")
    await fill('.drawer-identity-block input.input', '我的未保存草稿')
    signal('saved')
    await read('edited')
    await visible('主机已更新')
    await visible('复制草稿文本')
    assert.equal(
      await js("document.querySelector('.drawer-identity-block input.input').value"),
      '我的未保存草稿'
    )
    await click('取消')
    await click('放弃修改')
    await until(() => js("!document.querySelector('.project-editor')"), 'discard')
    await assert.rejects(api('saveProject', { ...draft, id: p.id, expectedUpdatedAt: p.updatedAt }), /修改/)
    const mark = {
      kind: 'marker',
      projectId: p.id,
      date: '2026-12-10',
      expectedVersion: null,
      value: { note: '成员标记', color: '#ec456a' }
    }
    assert.equal((await api('getSnapshot')).meta.timelineTools, true)
    await api('work', mark)
    const previous = (await api('getSnapshot')).projects[0].markers[0]
    signal('checked')
    await read('reviewed')
    await assert.rejects(api('work', { ...mark, expectedVersion: previous.version }), /已变化/)
    await assert.rejects(api('work', { kind: 'undo' }), /已被修改/)
    const other = await api('saveProject', {
      ...draft,
      images: [],
      name: '另一项',
      plannedMinutes: 960,
      endDate: '2026-12-11',
      allocations: [...draft.allocations, { date: '2026-12-11', minutes: 480 }]
    })
    await api('work', { ...mark, projectId: other.id, value: { note: '仅第二个项目', color: '#f97316' } })
    const forSplit = await api('getSnapshot')
    const target = forSplit.projects.find((x) => x.id === other.id)
    const pieces = forSplit.allocations.filter((a) => a.projectId === other.id)
    await api('saveProject', {
      ...target,
      expectedUpdatedAt: target.updatedAt,
      allocations: [pieces[0], { ...pieces[1], segmentId: 'clip_2' }]
    })
    signal('split', other.id)
    await read('splitChecked')
    await api('work', { kind: 'undo' })
    assert(!(await api('getSnapshot')).allocations.some((a) => a.segmentId))
    await api('work', { kind: 'redo' })
    const redone = await api('getSnapshot')
    assert(redone.allocations.some((a) => a.segmentId === 'clip_2'))
    await api('deleteProject', other.id, redone.projects.find((x) => x.id === other.id).updatedAt)
    assert.equal((await api('getSnapshot')).projects[0].markers[0].note, '主机已核对')
    signal('cleaned')
    await read('restarted')
    await cmd('leave')
    assert.equal((await api('getSnapshot')).people.length, 0)
    await cmd('cache')
    const cached = await api('getSnapshot')
    assert(cached.meta.cachedAt)
    assert.equal(cached.projects[0].name, '主机已更新')
    assert.equal(cached.projects[0].markers[0].note, '主机已核对')
    await assert.rejects(api('work', mark), /离线/)
    await assert.rejects(api('saveProject', draft), /离线/)
    // Load the cache in the real UI. Inspecting a project should never enable edits.
    const shown = new Promise((resolve) => win.webContents.once('did-finish-load', resolve))
    win.webContents.reload()
    await shown
    await visible('离线')
    await js("document.querySelector('.nav-tabs .nav-tab').click()")
    await until(() => js("!!document.querySelector('.marker-list-button')"), 'cached pin list')
    assert(await js("!document.querySelector('.clip-tool,.marker-btn[aria-pressed]')"))
    await js("document.querySelector('.marker-list-button').click()")
    await visible('主机已核对')
    await js("document.querySelector('.marker-list .btn-icon').click()")
    await until(
      () =>
        js(
          "document.querySelector('.marker-field textarea')?.readOnly && !document.querySelector('[data-save-marker]')"
        ),
      'cached pins are read-only'
    )
    await js("document.querySelector('.marker-panel header button').click()")
    await js("document.querySelectorAll('.nav-tab')[3].click()")
    await until(() => js("!!document.querySelector('.project-open')"), 'cached project')
    await js("document.querySelector('.project-open').click()")
    await visible('离线只读')
    assert(await js("document.querySelector('.overview-name').disabled"))
    assert(await js("!document.querySelector('.summary-team').disabled"))
    await js("document.querySelector('.summary-team').click()")
    await visible('排期分工')
    assert(await js("document.querySelector('.adjust-stage').matches(':disabled')"))
    assert(await js("document.querySelector('.project-editor .panel-footer .btn-primary').disabled"))
    await js("document.querySelector('.project-head button').click()")
    await until(() => js("!document.querySelector('.project-editor')"), 'close cached details')
    console.log('PASS: cached UI is readable and editing controls are disabled')
    await cmd('resume')
    assert.equal((await api('getSnapshot')).meta.cachedAt, undefined)
    assert.equal((await api('getSnapshot')).projects[0].name, '主机已更新')
    signal('resumed')
    await read('removed')
    await assert.rejects(api('getSnapshot'), /拒绝/)
    signal('finished')
  }
}

if (!process.versions.electron) {
  launch().catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
} else {
  const { app } = electron
  const profile = path.join(root, role)
  fs.mkdirSync(profile)
  app.setPath('appData', profile)
  app.setPath('userData', profile)
  app.disableHardwareAcceleration()
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
  os.networkInterfaces = () => ({ test: [{ address: '127.0.0.1', internal: false }] })
  app.on('browser-window-created', (_, win) => {
    win.show = () => {}
    win.webContents.once('did-finish-load', () => {
      run(win)
        .then(() => app.quit())
        .catch((e) => {
          console.error(role, e)
          app.exit(1)
        })
    })
  })
  setTimeout(() => app.exit(1), 45000).unref()
  const entry = process.argv.includes('--packaged-resources')
    ? `../release/studio-${require('../package.json').version}/win-unpacked/resources/app.asar/out/main/index.js`
    : '../out/main/index.js'
  require(entry)
}
