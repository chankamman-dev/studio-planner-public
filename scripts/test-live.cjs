// Exercise actual Vite/React HMR, preload reload and Electron restart in a throwaway checkout.
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const repo = path.resolve(__dirname, '..')
const dir = path.join(repo, 'release', 'hmr-test-' + randomUUID())
fs.mkdirSync(dir, { recursive: true })
const file = (name) => path.join(dir, name)
try {
  for (const name of ['src', 'package.json', 'electron.vite.config.ts', 'scripts/prepare-dev.cjs']) {
    fs.cpSync(path.join(repo, name), file(name), { recursive: true })
  }
  fs.mkdirSync(file('profile'))
  const main = file('src/main/index.ts')
  const source = fs.readFileSync(main, 'utf8')
  if (!source.includes('app.setName(APP_DISPLAY_NAME)')) throw Error('Cannot isolate dev appData')
  fs.writeFileSync(
    main,
    source.replace(
      'app.setName(APP_DISPLAY_NAME)',
      "app.setPath('appData', join(process.cwd(),'profile'));app.setName(APP_DISPLAY_NAME)"
    )
  )
  fs.appendFileSync(
    main,
    `
import { writeFileSync,appendFileSync,readFileSync } from 'node:fs'
const marker=join(process.cwd(),'tested')
setTimeout(()=>{console.error('HMR probe timeout');app.exit(1)},40000).unref()
app.on('browser-window-created',(_,win)=>{
  win.show=()=>{}
  const wc=win.webContents
  wc.on('console-message',(details)=>{if(details.level==='error') console.error(details.message?.slice(0,300))})
  const evaluate=(s:string)=>wc.executeJavaScript(s)
  async function until(condition:string){
    for(let i=0;i<120;i++){
      if(await evaluate(condition))return
      await new Promise(r=>setTimeout(r,120))
    }
    throw new Error('Failed: '+condition)
  }
  async function openDraft(){
    await evaluate("document.querySelector('.topbar-actions .btn-primary').click()")
    await until("!!document.querySelector('.project-editor .drawer-identity-block input')")
    await evaluate("{const el=document.querySelector('.project-editor .drawer-identity-block input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'热更新中的草稿');el.dispatchEvent(new Event('input',{bubbles:true}))};true")
    await until("!!document.querySelector('.unsaved-flag')")
  }
  async function expectHold(){
    await until("document.querySelector('.unsaved-flag')?.textContent.includes('待更新')")
    await new Promise(r=>setTimeout(r,320))
    if(!await evaluate("document.querySelector('.drawer-identity-block input')?.value==='热更新中的草稿'"))throw Error('Lost draft while deferring a reload')
  }
  wc.on('did-finish-load',async()=>{
    try{
      await until("document.querySelector('.dev-status') && !!document.querySelector('.app-shell')")
      if(!app.getPath('userData').startsWith(join(process.cwd(),'profile')))throw Error('not isolated')
      const step=existsSync(marker)?readFileSync(marker,'utf8'):''
      if(step==='preload'){
        await until("window.studioApi.getSnapshot().then(r=>r.data?.people.some(p=>p.name==='热更新测试'))")
        await until("window.studioApi.getSnapshot().then(r=>r.data?.projects.filter(p=>p.name==='热更新中的草稿').length===1)")
        console.log('PASS: Electron restarted with updated main; saved data preserved, discarded changes absent')
        const created=await evaluate("window.studioApi.getSnapshot().then(({data})=>window.studioApi.work({kind:'marker',projectId:data.projects[0].id,date:data.meta.today,expectedVersion:null,value:{note:'',color:'#f97316'}})).then(r=>r.ok)")
        if(!created)throw Error('Cannot seed a project marker')
        writeFileSync(marker,'saved-project')
        wc.reload()
      }else if(step==='saved-project'){
        await until("!!document.querySelector('.marker-list-button small')")
        await evaluate("document.querySelector('.marker-list-button').click()")
        await until("!!document.querySelector('.marker-list .btn-icon')")
        await evaluate("document.querySelector('.marker-list .btn-icon').click()")
        await until("!!document.querySelector('.marker-field textarea')")
        await evaluate("{const el=document.querySelector('.marker-field textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'保留我的标记草稿');el.dispatchEvent(new Event('input',{bubbles:true}))};true")
        await until("!!document.querySelector('[data-save-marker]:enabled')")
        writeFileSync(marker,'holding-note')
        appendFileSync('src/preload/index.ts','\\ncontextBridge.exposeInMainWorld("noteTest",true)\\n')
        await until("document.querySelector('.marker-panel .unsaved-flag')?.textContent.includes('待更新')")
        if(!await evaluate("document.querySelector('.marker-field textarea')?.value==='保留我的标记草稿'"))throw Error('Lost marker draft')
        writeFileSync(marker,'saved-note')
        await evaluate("document.querySelector('[data-save-marker]').click()")
      }else if(step==='saved-note'){
        await until("window.noteTest && window.studioApi.getSnapshot().then(r=>r.data?.projects[0].markers[0].note==='保留我的标记草稿')")
        console.log('PASS: reload deferred until project date note saved')
        writeFileSync(marker,'done')
        app.quit()
      }else if(step==='ui'){
        if(!await evaluate('window.preloadTest'))throw Error('Missing refreshed preload')
        await until("window.studioApi.getSnapshot().then(r=>r.data?.projects.some(p=>p.name==='热更新中的草稿'))")
        console.log('PASS: preload reloaded only after saving draft')
        await openDraft()
        writeFileSync(marker,'holding-main')
        appendFileSync('src/main/index.ts','\\nconsole.log("live main changed")\\n')
        await expectHold()
        await evaluate("document.querySelector('.project-head button[aria-label=关闭]').click()")
        await until("!![...document.querySelectorAll('button')].find(b=>b.innerText==='放弃修改')")
        writeFileSync(marker,'preload')
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText==='放弃修改').click()")
        console.log('PASS: restart deferred until draft discarded')
      }else if(!step){
        console.log('Dev data:',app.getPath('userData'))
        win.setContentSize(1024,660)
        await until("innerWidth<=1040 && document.querySelector('.dev-status').offsetWidth>0 && document.querySelector('.topbar-actions').getBoundingClientRect().right <= innerWidth-138")
        console.log('PASS: developer badge visible at minimum width')
        if(!await evaluate("window.studioApi.savePerson({name:'热更新测试',dailyCapacityMinutes:360}).then(r=>r.ok)"))throw Error('Cannot save in temporary workspace')
        writeFileSync(marker,'seeded')
        wc.reload()
      }else if(step==='seeded'){
        await evaluate('window.testSession = 123')
        // Re-read our disposable profile, then keep a real unsaved draft open for the hot update.
        await openDraft()
        appendFileSync('src/renderer/src/workspace.css','\\n:root { --test-live: yes }\\n')
        await until("getComputedStyle(document.documentElement).getPropertyValue('--test-live').trim()==='yes'")
        const brand='src/renderer/src/components/Pai.tsx';writeFileSync(brand,readFileSync(brand,'utf8').replace('开发版 ·','热更新 ·'))
        await until("document.querySelector('.dev-status')?.innerText.includes('热更新')")
        if(!await evaluate('window.testSession===123'))throw Error('Unexpected full refresh')
        if(!await evaluate("document.querySelector('.drawer-identity-block input')?.value==='热更新中的草稿'"))throw Error('Lost draft during HMR')
        console.log('PASS: renderer hot replacement kept the open draft')
        writeFileSync(marker,'holding-preload')
        appendFileSync('src/preload/index.ts','\\ncontextBridge.exposeInMainWorld("preloadTest",true)\\n')
        await expectHold()
        if(!await evaluate("window.studioApi.getSnapshot().then(r=>!r.data.projects.length)"))throw Error('Draft was unexpectedly saved')
        writeFileSync(marker,'ui')
        await evaluate("document.querySelector('.project-editor [aria-keyshortcuts]').click()")
      }else throw Error('Unexpected reload: '+step)
    }catch(e){console.error(e);app.exit(1)}
  })
})
`
  )
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const opts = { cwd: dir, env, stdio: 'inherit', windowsHide: true }
  if (spawnSync(process.execPath, ['scripts/prepare-dev.cjs'], opts).status !== 0)
    throw Error('prepare-dev failed')
  const result = spawnSync(
    process.execPath,
    [
      path.join(path.dirname(require.resolve('electron-vite')), 'cli.js'),
      'dev',
      '--watch',
      '--outDir',
      '.live',
      '--entry',
      './.live'
    ],
    { ...opts, timeout: 90000 }
  )
  if (result.status !== 0 || fs.readFileSync(file('tested'), 'utf8') !== 'done')
    throw Error('Hot reload test failed')
} finally {
  if (path.dirname(dir) === path.join(repo, 'release') && path.basename(dir).startsWith('hmr-test-'))
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6 })
}
