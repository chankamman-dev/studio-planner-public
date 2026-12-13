const path = require('node:path')
const assert = require('node:assert/strict')
module.exports = async ({ js, run, shot, wait, click, openSettings, page, win }) => {
  const sample = async (name, ms = 280) => {
    await shot('dark-' + name, ms)
    // Flag potential bright panels or text against a near-identical solid background.
    const checks = await js(`(()=>{
      const issues=new Set()
      const rgb=css=>css.match(/^rgb\\((\\d+), (\\d+), (\\d+)\\)$/)?.slice(1).map(Number)
      const light=c=>c[0]*.21+c[1]*.72+c[2]*.07
      const inside=document.querySelector('.overlay')||document.body
      for (const el of inside.querySelectorAll('*')){
        if(el.clientWidth<5||el.clientHeight<5||el.closest('[hidden]')) continue
        const style=getComputedStyle(el)
        if(style.visibility==='hidden')continue
        const color=rgb(style.color), bg=rgb(style.backgroundColor)
        const label=el.tagName.toLowerCase()+'.'+el.className
        if(bg&&light(bg)>196&&el.clientWidth>115&&el.clientHeight>24&&!style.backgroundImage.includes('gradient'))issues.add('bright '+label)
        if(!color||!Array.from(el.childNodes).some(n=>n.nodeType===3&&n.nodeValue.trim()))continue
        let backdrop=bg
        for(let parent=el.parentElement;parent&&!backdrop;parent=parent.parentElement)backdrop=rgb(getComputedStyle(parent).backgroundColor)
        if(backdrop&&Math.abs(light(color)-light(backdrop))<68)issues.add(label+' '+color+' on '+backdrop)
      }
      return Array.from(issues).slice(0,18)
    })()`)
    if (checks.length) console.log(name + ' colours ' + checks.join(' | '))
  }
  win.setContentSize(1440, 880)
  await openSettings()
  await page(3)
  await click('[data-sample=dark]')
  await click('.color-options [data-accent=lagoon]')
  await sample('appearance')
  await click('.motion-options button:nth-child(2)')
  assert(
    await js(
      "document.documentElement.dataset.motion==='subtle'||matchMedia('(prefers-reduced-motion:reduce)').matches"
    )
  )
  await click('.motion-options button:last-child')
  await click('button[aria-label=悬停预览]')
  assert(
    await js(
      "document.documentElement.dataset.hover==='false'&&document.documentElement.dataset.motion==='off'"
    )
  )
  await page(4)
  await sample('about')
  await page(1)
  await sample('rules')
  await click('.settings-modal .btn-icon')
  await win.loadFile(path.resolve('out/renderer/index.html'))
  await sample('workspace', 680)
  assert(
    await js(
      "document.documentElement.dataset.theme==='dark'&&document.documentElement.dataset.accent==='lagoon'"
    )
  )
  assert(await js("getComputedStyle(document.querySelector('.view-stage')).animationName==='none'"))
  await run(
    "document.querySelector('.tl-bar').dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:670,clientY:275,pointerType:'mouse'}))"
  )
  await wait(560)
  assert(await js("!document.querySelector('.project-tip')"))
  await click('.pool-card')
  await sample('project')
  await click('[data-page=team]')
  await sample('team')
  await click('[data-page=details]')
  await sample('details')
  await click('[data-page=media]')
  await sample('media')
  await click('.project-head button')
  await click('.topbar-actions .btn-primary')
  await sample('create')
  await click('.project-head button')
  for (const [i, name] of ['gantt', 'board', 'list'].entries()) {
    await run("document.querySelectorAll('.nav-tab')[" + (i + 1) + '].click()')
    await sample(name)
  }
  await click('[data-team-control]')
  await sample('lan')
  await click('.team-modal .btn-icon')
  await click('.tool-assistant')
  await sample('assistant')
  await click('.companion-dialog .btn-icon')
  await click('.sp-search')
  await sample('commands')
  await click('.sp-modal button[aria-label=关闭]')
  await openSettings()
  await page(3)
  await click('[data-sample=system]')
  assert(
    await js(
      "document.documentElement.dataset.theme===(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light')"
    )
  )
  await click('[data-sample=light]')
  await click('.color-options [data-accent=iris]')
  await click('.motion-options button:first-child')
  await click('button[aria-label=悬停预览]')
  await click('.settings-modal .btn-icon')
  console.log('Checked theme, accent, motion, hover and reload persistence')
}
