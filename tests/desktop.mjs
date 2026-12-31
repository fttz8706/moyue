import {_electron} from 'playwright-core'
import assert from 'node:assert/strict'
import { join,resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, mkdir, writeFile, readFile, stat, copyFile, rm, rename } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import sharp from 'sharp'
const dir = await mkdtemp(join(tmpdir(),'moyue-desktop-'))
const output = resolve('test-results')
await mkdir(output,{recursive:true})
const profile = join(dir,'profile')
const first = join(dir,'观山 01.md')
const second = join(dir,'篇二.markdown')
const pdf = join(output,'guide.pdf')
const fixture = `---
title: 观山
---

# 观山

这是一个**跨越**节点的例子。 Apple apple 苹果。 [下一篇](篇二.markdown#尾声)

![本地照片](插图%201.webp)

![远程图片](https://example.invalid/remote.jpg)

![未知图片](missing.png)

<a href="#重复-1">跳至第二节</a>

## 重复

- [x] 一
- [ ] 二

\`\`\`js
const test = 'copy check';
\`\`\`

${'第一节的内容。\n\n'.repeat(28)}

## 重复

[引用脚注][^a]

[^a]: 资料来源

${'第二节的内容。\n\n'.repeat(26)}`
await writeFile(first,fixture)
await writeFile(second,'# 下一篇\n\n'+'首段\n\n'.repeat(38)+'## 尾声\n\n'+'结束\n\n'.repeat(33))
await copyFile('src/mountains.webp',join(dir,'插图 1.webp'))
const errors = [], remote = []
let app,p
const ctrl = process.platform==='darwin'?'Meta':'Control'
async function start(path) {
  const args = [process.env.TEST_ASAR || '.', '--user-data-dir='+profile]
  if(process.platform==='linux') args.push('--no-sandbox','--disable-gpu')
  if(path) args.push(path)
  app = await _electron.launch({args,timeout:Number(process.env.MOYUE_TEST_TIMEOUT)||20000})
  p = await app.firstWindow()
  p.setDefaultTimeout(Number(process.env.MOYUE_TEST_TIMEOUT)||6000)
  p.on('pageerror',error=>errors.push(String(error)))
  p.on('request',req=>{if(/^https?:/.test(req.url()))remote.push(req.url())})
  p.on('console',msg=>{if(msg.type()==='error')console.log('Console:',msg.text().slice(0,120))})
  await p.waitForSelector('main article > *, #home:not([hidden])')
  if(await p.locator('#home').isVisible()) await p.locator('#home .home-top button:has-text("快速入门")').click()
  await p.waitForSelector('main article > *')
}
async function stop(){
  await app.close()
  app = null
}
async function open(path) {
  await app.evaluate(({app},path) => app.emit('open-file',{preventDefault(){}},path),path)
}
const click = selector=>p.locator(selector).first().click()
const action = cmd=>click('[data-action="'+cmd+'"]:visible')
const shows = selector=>p.locator(selector).first().waitFor({state:'visible'})
const hides = selector=>p.locator(selector).first().waitFor({state:'hidden'})
const wait = (fn,arg)=>p.waitForFunction(fn,arg)
const screen = name => p.screenshot({path:join(output,name+'.png')})
const expectText = (selector,text) => wait(([s,t])=>document.querySelector(s)?.textContent.includes(t),[selector,text])
const key = key=>p.keyboard.press(key)
const pos = () => p.locator('main').evaluate(el=>el.scrollTop)
const clip = () => app.evaluate(({clipboard})=>clipboard.readText())
const resize = (width,height)=>app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(...size),[width,height])
let count = 0
async function check(title,fn) {
  const now = Date.now()
  console.log('RUN',title)
  await fn()
  console.log('PASS',++count,title,'('+ (Date.now()-now)+'ms)')
}

try {
  await start()
  await check('guide, formulas, syntax highlighting, interactive diagrams',async()=>{
    await shows('article img.chart')
    await shows('article .katex-display')
    await shows('article .hljs-keyword')
    assert.equal(await p.locator('.toc-link').count(),0)
    assert.equal(await p.locator('article a:has-text("文内链接")').count(),1)
    await screen('reader')
  })
  await check('outline nested collapse, scroll and active heading',async()=>{
    await hides('#outline-panel')
    await click('#toggle-outline[aria-expanded=false]')
    await shows('#toggle-outline[aria-expanded=true]')
    await shows('.toc-link[title="代码高亮"]')
    assert.equal(await p.locator('.toc-link').count(),10)
    await click('#collapse')
    assert.equal(await p.locator('.toc-link:visible').count(),1)
    await click('#collapse')
    await click('.toc-link[title="代码高亮"]')
    await shows('.toc-row[aria-current] [title="代码高亮"]')
    await p.waitForTimeout(400)
    assert.ok(await pos()>600)
    await screen('code')
    await action('top')
    await wait(()=>document.querySelector('main').scrollTop===0)
    await click('#toggle-outline')
    await hides('#outline-panel')
  })
  await check('image preview, zoom, reset and Esc',async()=>{
    await click('img.panorama')
    await shows('#preview')
    await click('#in')
    await expectText('#scale','125%')
    await click('#scale')
    await expectText('#scale','100%')
    await key('Escape')
    await hides('#preview')
  })
  await check('reading preferences, font, width, line height, light and dark',async()=>{
    await action('appearance')
    await click('[data-theme-name=dark]')
    await click('[data-font-name=serif]')
    await click('[data-size-delta="1"]')
    await click('[data-space="2.2"]')
    await click('[data-width="660"]')
    assert.deepEqual(await p.locator('main article').evaluate(el=>[getComputedStyle(el).fontSize,el.clientWidth,document.documentElement.dataset.theme]),['18px',660,'dark'])
    await screen('appearance')
    await click('[data-theme-name=paper]')
    await click('#reset')
    await key('Escape')
    await hides('#menu')
  })
  await check('narrow layout, sidebar, focus mode, keyboard',async()=>{
    await resize(665,505)
    await wait(()=>window.innerWidth<700)
    assert.ok(await p.evaluate(()=>document.body.scrollWidth===innerWidth && document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth))
    await screen('compact')
    await action('sidebar')
    await hides('aside')
    await action('sidebar')
    await action('focus')
    await hides('header')
    await shows('#focus-title')
    await expectText('#focus-title','快速入门.md')
    await key('Escape')
    await hides('#focus-tools')
    await shows('header')
    await resize(1220,860)
  })
  await check('pointer feedback, animated search and reduced motion',async()=>{
    await p.emulateMedia({reducedMotion:'no-preference'})
    await p.waitForTimeout(400)
    const button = p.locator('header [data-action=find]')
    // Record the start in the page so a slow automation round trip cannot miss the animation.
    await p.evaluate(()=>document.querySelector('#find').addEventListener('animationstart',e=>{
      if(e.animationName==='beam') performance.mark('find-beam')
    }))
    await button.hover()
    await p.mouse.down()
    await shows('.ink-response')
    await p.mouse.up()
    await shows('#find')
    await wait(()=>performance.getEntriesByName('find-beam').length>0)
    await key('Escape')
    await p.emulateMedia({reducedMotion:'reduce'})
    await action('find')
    assert.equal(await p.evaluate(()=>document.getAnimations().filter(a=>a.timeline===document.timeline).length),0)
    await key('Escape')
    await p.emulateMedia({reducedMotion:'no-preference'})
  })
  await check('keyboard shortcuts, clipboard, Escape and menu navigation',async()=>{
    await key(ctrl+'+Shift+f')
    await hides('header')
    await key('Escape')
    await shows('header')
    await key(ctrl+'+/')
    await shows('pre.raw')
    await key(ctrl+'+/')
    await shows('article img.chart')
    await key(ctrl+'+=')
    await wait(()=>getComputedStyle(document.querySelector('article')).fontSize==='18px')
    await key(ctrl+'+0')
    await wait(()=>getComputedStyle(document.querySelector('article')).fontSize==='17px')
    await key(ctrl+'+,')
    await shows('#menu.settings')
    await key('Escape')
    await click('[data-menu=export]')
    await click('#menu button:has-text("复制原文")')
    assert.match(await clip(),/^# 欢迎使用墨阅/)
  })
  await check('self-contained guide illustration, native PDF pipeline, PDF text and pages',async()=>{
    const html=join(dir,'guide.html')
    await app.evaluate(({dialog},path)=>{dialog.showSaveDialog=async()=>({filePath:path,canceled:false})},html)
    await click('[data-menu=export]')
    await click('#menu button:has-text("导出 HTML")')
    await expectText('#toast','网页已导出')
    const illustration=(await readFile('src/mountains.webp')).toString('base64')
    assert.ok((await readFile(html,'utf8')).includes('data:image/webp;base64,'+illustration))
    await click('#toggle-outline[aria-expanded=false]')
    await shows('#outline-title')
    await rm(pdf,{force:true})
    await app.evaluate(({dialog},path)=>{dialog.showSaveDialog=async()=>({filePath:path,canceled:false})},pdf)
    await click('[data-menu=export]')
    await click('#menu .item')
    await expectText('#toast','PDF 已导出')
    assert.ok((await stat(pdf)).size>10000)
    assert.equal((await readFile(pdf)).subarray(0,5).toString(),'%PDF-')
    try {
      const text = execFileSync('pdftotext',[pdf,'-'],{encoding:'utf8'}).replace(/\s/g,'')
      assert.match(text,/欢迎使用墨阅/)
      assert.match(text,/console\.log/)
      assert.doesNotMatch(text,/文档大纲|快速入门\.md/)
      assert.ok((text.match(/导出PDF/g) || []).length>=1)
    } catch(e) {if(e.code!=='ENOENT')throw e}
    await click('#toggle-outline[aria-expanded=true]')
  })
  await check('real file picker handler, relative image, blocked remote and missing image',async()=>{
    await app.evaluate(({dialog},path)=>{dialog.showOpenDialog=async()=>({filePaths:[path],canceled:false})},first)
    await action('open')
    await expectText('article h1','观山')
    await wait(()=>document.querySelector('article img')?.naturalWidth>0)
    await shows('article .load-image')
    await shows('article .img-error')
    assert.equal(await p.locator('article input:checked:disabled').count(),1)
    assert.equal(remote.length,0)
    await screen('file')
  })
  await check('find across bold text, case matching, previous and next wrap, no results',async()=>{
    await key(ctrl+'+f')
    await shows('#find')
    const q = p.locator('#find input')
    await q.fill('一个跨越节点')
    await expectText('#results','1 / 1')
    await q.fill('apple')
    await expectText('#results','1 / 2')
    await key('Shift+Enter')
    await expectText('#results','2 / 2')
    await key('Enter')
    await expectText('#results','1 / 2')
    await click('#case')
    await expectText('#results','1 / 1')
    await click('#case')
    await q.fill('unknown-[')
    await expectText('#results','无匹配')
    await q.fill('第二节的内容')
    await expectText('#results','1 / 26')
    assert.ok(await pos()>1000)
    await key('Escape')
    assert.equal(await p.evaluate(()=>CSS.highlights.size),0)
    await hides('#find')
  })
  await check('duplicate heading anchors, footnote links and code copy',async()=>{
    await click('article a:has-text("跳至第二节")')
    await wait(()=>{
      const pane=document.querySelector('main')
      const heading=pane.querySelectorAll('article h2')[1]
      return Math.abs(heading.getBoundingClientRect().top-pane.getBoundingClientRect().top-30)<2
    })
    await click('a[href="#fn1"]')
    await p.waitForTimeout(900)
    await click('a.footnote-backref')
    await p.waitForTimeout(900)
    await click('article .code-head button')
    assert.equal((await clip()).trim(),"const test = 'copy check';")
  })
  await check('source toggle, original file unchanged',async()=>{
    await click('[data-menu=more]')
    await click('#menu button')
    await shows('.raw')
    assert.equal(await p.locator('.raw').textContent(),fixture)
    await click('[data-menu=more]')
    await click('#menu button')
    await hides('.raw')
    assert.equal(await readFile(first,'utf8'),fixture)
  })
  await check('focus title follows linked documents and remains above scrolled text',async()=>{
    await action('focus')
    await shows('#focus-title')
    await expectText('#focus-title','观山 01.md')
    await click('article a:has-text("下一篇")')
    await expectText('article h1','下一篇')
    await wait(()=>document.querySelector('main').scrollTop>900)
    await expectText('#focus-title','篇二.markdown')
    const title=await p.locator('#focus-title').boundingBox()
    const main=await p.locator('main').boundingBox()
    assert.ok(title.y>=0 && title.y+title.height<=main.y)
    await action('focus')
    await hides('#focus-tools')
    await shows('#filename')
    await expectText('#filename','篇二.markdown')
  })
  await check('linked Chinese Markdown, back and forward',async()=>{
    await action('back')
    await expectText('article h1','观山')
    await action('forward')
    await expectText('article h1','下一篇')
    await wait(()=>document.querySelector('main').scrollTop>900)
  })
  await check('auto refresh on atomic save, deletion and recreation',async()=>{
    await writeFile(second+'.tmp','# 新版本\n\n'+'内容\n\n'.repeat(80))
    await rename(second+'.tmp',second)
    await expectText('article h1','新版本')
    assert.ok(await pos()>900)
    await rm(second)
    await expectText('#toast','找不到文件')
    await expectText('article h1','新版本')
    await writeFile(second,'# 已恢复')
    await expectText('article h1','已恢复')
  })
  await check('sanitized embedded HTML, no automatic remote requests or script execution',async()=>{
    const path = join(dir,'HTML.md')
    await writeFile(path,`# 清理验证

<script>window.bad=true</script>

<details><summary>更多</summary>安全内容</details>

<img src="https://example.invalid/tracker" onerror="window.bad=true">

<iframe src="https://example.invalid/frame"></iframe>

<a href="javascript:alert(1)">bad</a>

<input type="text" value="编辑">

<div style="position:fixed;top:0;background:url(https://example.invalid/img)">text</div>`)
    await open(path)
    await expectText('article h1','清理验证')
    await click('article summary')
    await shows('article details[open]')
    assert.ok(await p.evaluate(()=>!window.bad && !document.querySelector('article script,article iframe,article input,article [onerror],article [href^="javascript"],article [style*="fixed"]')))
    assert.deepEqual(remote,[])
    assert.equal(await p.evaluate(()=>typeof window.require),'undefined')
  })
  await check('invalid extension, missing file, corrupted input do not replace document',async()=>{
    await open(join(dir,'unknown.exe'))
    await expectText('#toast','请选择')
    await open(join(dir,'missing.md'))
    await expectText('#toast','找不到文件')
    const binary = join(dir,'bad.md')
    await writeFile(binary,Buffer.from([0,1,2]))
    await open(binary)
    await expectText('#toast','二进制')
    await expectText('article h1','清理验证')
  })
  await check('empty file, TXT fidelity, malformed Mermaid fallback',async()=>{
    const empty = join(dir,'empty.md')
    await writeFile(empty,'')
    await open(empty)
    await shows('.empty-doc')
    const txt = join(dir,'原文.txt')
    await writeFile(txt,'# This is text')
    await open(txt)
    await expectText('article pre','# This is text')
    const bad = join(dir,'invalid.md')
    await writeFile(bad,'# 图表\n\n```mermaid\ninvalid mermaid\n```')
    await open(bad)
    await expectText('article h1','图表')
    await p.waitForTimeout(300)
    await shows('article .language-mermaid')
  })
  await check('drop a real local file via Chromium and verify relative images',async()=>{
    const client = await p.context().newCDPSession(p)
    const drag = type=>client.send('Input.dispatchDragEvent',{type,x:340,y:300,data:{
      items:[],files:[first],dragOperationsMask:1
    }})
    await drag('dragEnter')
    await drag('dragOver')
    await shows('#drop')
    await screen('drop')
    await drag('drop')
    await hides('#drop')
    await expectText('article h1','观山')
    await wait(()=>document.querySelector('article img')?.naturalWidth>0)
    await client.detach()
  })
  await check('disable auto-reload then explicitly refresh from disk',async()=>{
    await action('settings')
    const box = p.locator('#menu.settings input').last()
    await box.uncheck()
    await key('Escape')
    await open(second)
    await expectText('article h1','已恢复')
    await writeFile(second,'# 只在刷新后可见')
    await p.waitForTimeout(1000)
    await expectText('article h1','已恢复')
    await key(ctrl+'+r')
    await expectText('article h1','只在刷新后可见')
    await action('settings')
    await box.check()
    await key('Escape')
  })
  await check('long document with 300 sections, end navigation and restore on restart',async()=>{
    const long = join(dir,'long.md')
    await writeFile(long,Array.from({length:300},(_,i)=>'## 标题 '+i+'\n\n'+'测试长文档的段落。'.repeat(40)).join('\n\n'))
    await open(long)
    await click('#toggle-outline[aria-expanded=false]')
    await shows('.toc-link[title="标题 299"]')
    await p.locator('main').evaluate(el=>el.scrollTop=el.scrollHeight)
    await expectText('#percent','100%')
    await action('appearance')
    await click('[data-theme-name=dark]')
    await key('Escape')
    await p.waitForTimeout(500)
    await stop()
    await start()
    await expectText('#filename','long.md')
    await hides('#outline-panel')
    await expectText('#percent','100%')
    assert.equal(await p.evaluate(()=>document.documentElement.dataset.theme),'dark')
    await screen('long')
  })
  await check('recent menu, removing and clearing saved items, launcher path',async()=>{
    await action('recent')
    await click('.recent-row button:last-child')
    await hides('.recent-row [title="'+join(dir,'long.md')+'"]')
    await click('.recent .menu-title button')
    await action('recent')
    await expectText('#menu','还没有打开过文件')
    await stop()
    await start(first)
    await expectText('article h1','观山')
  })
  const cards=join(dir,'河岸手记.md'),image=join(dir,'选段.png')
  const quotes='未选开头。春水**漫过**石阶。<br>We waited by the shore.\n\n天色慢慢亮了。未选结尾。'
  const sample='春水漫过石阶。\nWe waited by the shore.\n天色慢慢亮了。'
  const long='The river bends. 晚风轻拂。'.repeat(70)+'最后一字。'
  const original='# 河岸手记\n\n## 临水时分\n\n'+quotes+'\n\n'+long+'\n\n'+'长'.repeat(6600)
  const choose=async(i=0)=>{
    const blocks=p.locator('main article:not([aria-hidden]) > p')
    await blocks.nth(i).evaluate(n=>n.scrollIntoView({block:'start'}))
    await p.waitForTimeout(250)
    await blocks.evaluateAll((ps,i)=>{
      const r=new Range()
      if(i) r.selectNodeContents(ps[i])
      else {
        r.setStart(ps[0].firstChild,'未选开头。'.length)
        r.setEnd(ps[1].lastChild,'天色慢慢亮了。'.length)
      }
      getSelection().removeAllRanges()
      getSelection().addRange(r)
      ps[i].dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))
    },i)
    await shows('#selection')
  }
  const showCard=async()=>{
    await click('#selection [title=摘录卡片]')
    await shows('#quote-card')
  }
  const saveCard=async(filePath)=>{
    await app.evaluate(({dialog},filePath)=>{
      dialog.showSaveDialog=async(_win,options)=>{
        globalThis.cardTarget=options.defaultPath
        return {filePath,canceled:!filePath}
      }
    },filePath)
    await click('#quote-card .primary')
    await wait(()=>!document.querySelector('#quote-card .primary:disabled'))
    assert.equal(await app.evaluate(()=>globalThis.cardTarget),'墨阅摘录.png')
  }
  const preview=async()=>Buffer.from(await p.locator('#quote-card canvas').evaluate(c=>c.toDataURL().split(',')[1]),'base64')
  const caption=()=>p.getAttribute('#quote-card canvas','aria-label')
  await check('excerpt preview contains exactly the selected lines, excludes private notes and paths, cancel writes nothing',async()=>{
    await writeFile(cards,original)
    await open(cards)
    await shows('main h2:text-is("临水时分")')
    await resize(665,480)
    await choose()
    await click('#selection .annotate')
    await p.fill('#note textarea','私密提醒，不要分享')
    await key(ctrl+'+Enter')
    await hides('#note')
    await choose()
    await showCard()
    assert.equal(await caption(),sample+'\n河岸手记.md  ·  临水时分')
    await screen('reader-card')
    await click('#quote-card .cancel')
    await hides('#quote-card')
    assert.equal(await app.evaluate(()=>globalThis.cardTarget),undefined)
    await choose()
    await showCard()
    const before=await preview()
    await click('#quote-card input')
    assert.equal(await caption(),sample)
    const png=await preview()
    assert.notDeepEqual(png,before)
    await saveCard(null)
    await shows('#quote-card')
    await assert.rejects(stat(image),{code:'ENOENT'})
    await saveCard(cards)
    await expectText('#quote-card p','.png')
    await saveCard(image)
    await hides('#quote-card')
    assert.deepEqual(await readFile(image),png)
    assert.equal((await sharp(image).metadata()).width,1080)
    assert.equal(await readFile(cards,'utf8'),original)
  })
  await check('long Chinese and English extracts keep their ending, prevent overwrites and report oversized selections',async()=>{
    const saved=await readFile(image)
    await choose(2)
    await showCard()
    assert.equal(await caption(),long+'\n河岸手记.md  ·  临水时分')
    const png=await preview()
    assert.ok((await sharp(png).metadata()).height>2000)
    await saveCard(image)
    await expectText('#quote-card p','文件已存在')
    assert.deepEqual(await readFile(image),saved)
    const next=join(dir,'长引文.png')
    await saveCard(next)
    await hides('#quote-card')
    assert.deepEqual(await readFile(next),png)
    await choose(3)
    await showCard()
    await expectText('#quote-card p','摘录过长')
    await shows('#quote-card .primary:disabled')
    await hides('#quote-card canvas')
    await key('Escape')
    await hides('#quote-card')
    assert.equal(await readFile(cards,'utf8'),original)
    assert.equal((await p.evaluate(()=>window.reader.exportCard(new Uint8Array(60)))).saved,false)
  })
  await check('no unexpected page errors, remote requests or writes',async()=>{
    assert.deepEqual(errors,[])
    assert.deepEqual(remote,[])
    assert.equal(await readFile(first,'utf8'),fixture)
  })
  console.log(count+' desktop scenarios passed')
} catch(e) {
  if(p&&!p.isClosed()) await screen('failure').catch(()=>{})
  console.error('Page errors:',errors,remote)
  throw e
} finally {
  if (app) await stop()
  await rm(dir,{force:true,recursive:true})
}
