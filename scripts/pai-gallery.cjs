// Offline interaction sheet, rendered with the same SVG and motion CSS as the app.
const fs = require('node:fs')
const path = require('node:path')

module.exports = function gallery(out) {
  const svg = fs.readFileSync('src/renderer/src/paipai.svg', 'utf8')
  const css = fs.readFileSync('src/renderer/src/studio.css', 'utf8')
  let instance = 0
  const icon = (size, mood = 'idle') => {
    const id = 'sample' + instance++ + '-'
    return (
      '<span class="pai pai-' +
      mood +
      '" style="width:' +
      size +
      'px;height:' +
      size +
      'px">' +
      svg.replaceAll('id="pai-', 'id="' + id).replaceAll('url(#pai-', 'url(#' + id) +
      '</span>'
    )
  }
  const states = [
    ['idle', '翻页'],
    ['looking', '查找'],
    ['happy', '完成'],
    ['quiet', '休息'],
    ['loading', '加载']
  ]
  const nonce = require('node:crypto').randomBytes(18).toString('base64')
  const page = `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>小拍 · Studio Planner</title>
<style>
${css}
* { box-sizing:border-box }
body { margin:0; color:#192343; background:#f2f5ff; font:14px/1.5 "Microsoft YaHei UI", sans-serif; }
main { min-height:100vh; display:flex; align-items:center;justify-content:center;gap:74px; flex-wrap:wrap;
  padding:36px 24px; background:radial-gradient(ellipse at 58% 9%,#fff,transparent 70%),linear-gradient(116deg,#e0e7ff,#f5f7ff 58%,#e9f7f6); }
.brand-pai { border-radius:24%; box-shadow:0 12px 28px #3047ae25,0 3px 5px #1923430b; }
.brand-pai .pai-loading { margin:0 }
.brand-pai .pai-loading .pai-page { animation:flip-page 1.25s ease-in-out infinite }
header { display:flex;align-items:center;gap:12px;font:700 16px 'Segoe UI',sans-serif;letter-spacing:-.3px;color:#3d4fc9 }
header i { display:block;width:26px;height:4px;border-radius:2px;background:#ff7759 }
h1 { font-size:38px;letter-spacing:-1px;margin:9px 0 4px; line-height:1.4 }
p { margin:0 0 24px;color:#5b6884; }
nav { display:flex; gap:10px;justify-content:center }
nav button { padding:12px 0 9px;border:1px solid #dce2f1; background:#ffffffa8; border-radius:14px;
  color:var(--text-secondary); cursor:pointer;display:grid;justify-items:center; gap:6px;width:76px;font:inherit;
  font-size:13px; transition:.22s var(--glide) }
nav button[aria-pressed=true] { background:white;border-color:#6a7af9;color:#4252dc;box-shadow:0 3px 8px #22317d10 }
nav button:hover { transform:translateY(-3px) }
nav .pai-loading { margin:0 }
nav .pai-loading .pai-page { animation:none }
nav .pai-loading .pai-eyes { transform:scaleY(.65) }
nav .pai-looking .pai-eyes { transform:translateX(9px);animation:none }
@media(max-width:780px){main{gap:34px;align-content:center;text-align:center}header{justify-content:center}nav button{width:min(15vw,76px)}nav{gap:6px}}
</style>
<main>
<button class="brand-pai" aria-label="给小拍翻一页">${icon(218)}</button>
<section>
<header><i></i>Studio Planner</header>
<h1>小拍</h1>
<p>点击日历翻一页，或选个表情试试。</p>
<nav aria-label="小拍的表情">${states.map(([mood, label], idx) => '<button data-mood="' + mood + '" aria-pressed="' + (idx === 0) + '">' + icon(40, mood) + label + '</button>').join('')}</nav>
</section>
</main>
<script nonce="${nonce}">
const big = document.querySelector('.brand-pai')
const buttons = document.querySelectorAll('nav button')
function set(mood){
  for (const button of buttons) button.setAttribute('aria-pressed',String(button.dataset.mood===mood))
  const next = big.firstElementChild.cloneNode(true)
  next.className = 'pai pai-'+mood
  big.replaceChildren(next)
}
big.onclick = () => set('idle')
for (const button of buttons) button.onclick = () => set(button.dataset.mood)
</script></html>`
  const file = path.join(out, 'paipai.html')
  fs.writeFileSync(file, page)
  return file
}
