// Standalone, offline reference using screenshots from our own disposable demo.
const fs = require('node:fs')
const path = require('node:path')
const { randomBytes } = require('node:crypto')
const dir = path.resolve('release/design-check')
const version = require('../package.json').version
const slides = [
  ['sample-timeline', '人员时间轴', '把项目拖到成员行。日期下方显示团队负荷，点击项目查看分工。'],
  [
    'zoom-wheel',
    '无级缩放',
    '在「季度」右侧的滚轮上左右拖动或滚动，按住 Shift 细调。悬停查看可见天数，双击自适应窗口。'
  ],
  [
    'marker-list',
    '项目日期标记',
    '按 M 点击目标项目的一天。不同项目的同一天可以有不同备注。点清单中的一条定位到项目和日期。'
  ],
  [
    'clip-preview',
    '剪刀工具',
    '按 C 在排期条上预览两侧的人天，点击从当天切开。按 Esc 后拖动其中一段，按 Ctrl+Z 撤销。'
  ],
  ['sample-dark', '深色模式', '同一份排期也可以在深色下查看。在设置里调整主题和强调色，项目颜色保持不变。'],
  ['studio-detail', '项目概览', '封面、负责人、交期和节点集中在一页。点击名称或进度直接修改。'],
  ['studio-team', '两人分工', '74 人天分给两位成员，按阶段显示为两行。调整某段时保留另一段排期。'],
  ['quick-range', '框选新建', '从时间轴框选几天，预览可用人天。点「采用排期」后，按 Ctrl+S 保存。'],
  ['transfer', '拖动改期', '拖动时预览目标日期和工作量。橙色表示需要留意的冲突，按 Esc 取消。'],
  ['peek', '悬停预览', '把鼠标停在项目上就能查看摘要。可在「外观与动效」中关闭。'],
  ['context', '快捷菜单', '右键排期条或按 Shift+F10。短条上的「…」也可以打开菜单。'],
  ['commands', '全局搜索', '按 Ctrl+K 查找项目和操作，输入「本周交付」或「超负荷」查看对应清单。'],
  ['focus', '专注模式', '按 F8 隐藏侧栏与底部工作台，再按一次或按 Esc 退出。'],
  ['sample-gantt', '项目甘特', '对照项目起止、分工和交期，查看关键节点。'],
  ['sample-board', '进度看板', '拖动卡片切换制作进度。排满表示已有足够分工，制作是否完成看项目状态。'],
  ['sample-projects', '项目库', '搜索项目名称、编码或 IP。可以只看未排满和工作量待定的项目。'],
  ['appearance', '外观与动效', '选择主题和动效，试听或关闭滚轮音效。个人偏好保留在这台电脑上。'],
  ['practice', '初次练习', '左侧「练习」可以反复尝试排期，不会写入工作区。']
]
const nonce = randomBytes(18).toString('base64')
const png = (file) => 'data:image/png;base64,' + fs.readFileSync(file).toString('base64')
const doc = `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<title>Studio Planner · 界面预览</title>
<style>
*{box-sizing:border-box} html{font:14px/1.5 "Microsoft YaHei UI","Segoe UI",sans-serif;color:#182749;background:#f4f6fd}
body{margin:auto;width:min(100%,1780px);padding:0 clamp(12px,3vw,48px) 14px}
header,footer,.brand,.tools{display:flex;align-items:center;gap:12px}
header{height:76px;justify-content:space-between}
.brand{font:700 19px/1.2 "Segoe UI",sans-serif;letter-spacing:-.6px}
.brand span{color:#4859e9}
.brand img{width:38px;height:38px}
small{font:500 12px "Segoe UI","Microsoft YaHei",sans-serif;letter-spacing:0;color:#56678a}
button,a{cursor:pointer;color:inherit;text-decoration:none;font:inherit;border:1px solid transparent;background:none;border-radius:11px;padding:8px 13px}
button:hover,a:hover{background:#e7ebfb}
button:focus-visible,a:focus-visible{outline:3px solid #869cff}
button[aria-current=true]{background:#4659df;color:white;box-shadow:0 5px 14px #4659df2a}
.tools{gap:8px;font-variant-numeric:tabular-nums}
.tools button,.tools a{display:grid;place-items:center;height:36px;min-width:38px;padding:0 11px;background:white;border-color:#dee4f4}
.tools button:hover,.tools a:hover{color:#4659df;border-color:#4659df}
.tools button{font:24px 'Segoe UI',sans-serif}
main{display:grid;grid-template-columns:178px minmax(0,1fr);gap:22px;align-items:start}
nav{display:flex;flex-direction:column;gap:3px;max-height:calc(100dvh - 91px);overflow-y:auto;scrollbar-width:thin}
nav button{display:flex;align-items:center;gap:13px;text-align:left;font-weight:600;font-size:13px;padding:8px 11px;white-space:nowrap}
nav button span{font:600 11px/1.6 "Segoe UI",sans-serif;opacity:.72;font-variant-numeric:tabular-nums}
figure{margin:0}
#stage{padding:0;width:100%;border:1px solid #d8e0f4;box-shadow:0 10px 27px #2442720f;background:white;border-radius:15px;overflow:hidden;cursor:zoom-in;display:grid;place-items:center}
#stage img{max-width:100%;max-height:calc(100dvh - 197px);display:block;object-fit:contain}
#stage img[hidden]{display:none}
#stage:fullscreen{border-radius:0;border:0;background:#101728;cursor:zoom-out}
#stage:fullscreen img{max-height:100dvh;height:100%;width:100%}
h1{font-size:20px;margin:0 0 5px;letter-spacing:-.04em}p{margin:0;color:#556685}
footer{justify-content:space-between;gap:18px;padding:17px 0 0}
footer small{white-space:nowrap}
@media(prefers-reduced-motion:no-preference){#stage img{animation:arrive .18s ease-out}@keyframes arrive{from{opacity:.65;translate:0 4px}}}
@media(max-width:920px){main{grid-template-columns:1fr;gap:12px}nav{flex-direction:row;overflow:auto}header{height:68px}footer small,.brand small{display:none}.brand{font-size:16px}}
@media(max-width:570px){.tools a{display:none}.tools{gap:4px}.brand{gap:5px}.tools button{min-width:29px;height:32px;padding:0 7px}.brand img{width:29px;height:29px}.brand{font-size:14px}}
</style></head>
<body><header><div class="brand"><img src="${png('build/icon.png')}" alt=""><b>Studio <span>Planner</span></b><small>v${version}　·　示例工作区</small></div>
<div class="tools"><a id="original" href="#" target="_blank" rel="noopener">查看原图</a><button id="prev" aria-label="上一张">‹</button><small id="number"></small><button id="next" aria-label="下一张">›</button></div></header>
<main><nav aria-label="预览目录">${slides.map(([, title], i) => '<button><span>' + String(i + 1).padStart(2, '0') + '</span>' + title + '</button>').join('')}</nav>
<figure><button id="stage" aria-label="全屏查看，按 Esc 返回">${slides.map(([file, title, subtitle]) => '<img hidden alt="' + title + '" data-note="' + subtitle + '" src="' + png(path.join(dir, file + '.png')) + '">').join('')}</button>
<footer><div aria-live="polite"><h1></h1><p></p></div><small>← → 切换　·　点击画面全屏</small></footer></figure></main>
<script nonce="${nonce}">
const nav=[...document.querySelectorAll('nav button')]
const stage=document.querySelector('#stage')
const rows=[...stage.querySelectorAll('img')]
let current=0
function select(n){
  current=(n+rows.length)%rows.length
  const img=rows[current]
  nav.forEach((el,i)=>{el.setAttribute('aria-current',String(i===current));rows[i].hidden=i!==current})
  nav[current].scrollIntoView({block:'nearest',inline:'nearest'})
  document.querySelector('h1').textContent=img.alt
  document.querySelector('p').textContent=img.dataset.note
  document.querySelector('#number').textContent=(current+1)+' / '+rows.length
  const link=document.querySelector('#original')
  link.href=img.src
  link.download=img.alt+'.png'
  link.textContent='保存原图'
}
nav.forEach((el,i)=>el.onclick=()=>select(i))
document.querySelector('#prev').onclick=()=>select(current-1)
document.querySelector('#next').onclick=()=>select(current+1)
document.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();select(current+(e.key==='ArrowRight'?1:-1))}})
stage.onclick=()=>document.fullscreenElement?document.exitFullscreen():stage.requestFullscreen()
select(0)
</script></body></html>`
fs.writeFileSync(path.join(dir, 'preview.html'), doc)
console.log('Generated', slides.length, 'offline previews')
