import {fixture} from './editor-fixture.mjs'
import {writeFile,readFile,rename,stat,utimes} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const f=await fixture('long-reading')
const {root,step,wait,expectText,shortcut,key,resize}=f
const path=join(root,'江岸步道.md'),away=join(root,'路线说明.md'),image=join(root,'江面.svg')
const article='main article:not([aria-hidden])'
const river=width=>writeFile(image,'<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="60"><rect width="100%" height="100%" fill="#499582"/></svg>')
const body=Array.from({length:840},(_,i)=>
  (i%80===0?'## 河湾 '+i+'\n\n':'')+(i%80===10?'### 渡口 '+i+'\n\n':'')+
  '路段 '+i+'。'+('请沿临江步道向前走，桥头有一棵柳树。').repeat(2+i%8)+
  (i%13===0?' Q3 开放 18 个服务点，预算 ¥80,000。':'')+(i%31===0?' **注意台阶**。':'')
).join('\n\n')
const source='# 江岸步道\n\n![江面](江面.svg)\n\n'+body+'\n\n## 终点\n\n沿江码头。'
const painted=()=>f.p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
const ready=async width=>{
  await wait(([path,width])=>document.querySelector('#filename')?.title===path &&
    document.querySelector('main article:not([aria-hidden]) img')?.naturalWidth===width,[path,width])
  await painted()
}
async function leave() {
  await f.open(away)
  await expectText(article+' h1','路线说明')
}
const measure=()=>f.p.locator(article).evaluate(el=>{
  const ps=el.querySelectorAll(':scope > p')
  const top=el.getBoundingClientRect().top
  return {height:el.offsetHeight,lines:[4,18,271,479,812].map(i=>{
    const r=ps[i].getBoundingClientRect()
    return [r.top-top,r.height]
  })}
})
try {
  await river(120)
  await writeFile(path,source)
  await writeFile(away,'# 路线说明\n\n乘坐公交车到达北门。')
  await f.launch(path)
  const {p}=f
  await p.emulateMedia({reducedMotion:'reduce'})
  await resize(1220,860)
  await ready(120)
  const first=await measure()
  await step('an unchanged long article keeps exact line boxes and resolves its image again',async()=>{
    assert.ok(first.height>50000)
    const original=await p.locator(article).elementHandle()
    await leave()
    assert.equal(await original.evaluate(el=>el.isConnected),false)
    await original.dispose()
    await river(160)
    await f.open(path)
    await ready(160)
    assert.deepEqual(await measure(),first)
    assert.equal(await p.locator('main article').count(),1)
    const last=p.locator(article+' p').last()
    await p.emulateMedia({media:'print'})
    assert.equal(await last.textContent(),'沿江码头。')
    assert.ok(await last.evaluate(el=>el.getBoundingClientRect().height>0 && getComputedStyle(el).visibility==='visible'))
    await p.emulateMedia({media:'screen'})
    await painted()
    assert.deepEqual(await measure(),first)
  })
  await step('scrolling and finding an offscreen sentence keep the page height and the full selection',async()=>{
    const heights=await p.evaluate(async()=>{
      const main=document.querySelector('main')
      const heights=[]
      for(let i=0;i<=12;i++) {
        main.scrollTop=(main.scrollHeight-main.clientHeight)*i/12
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))
        heights.push(main.scrollHeight)
      }
      return heights
    })
    assert.equal(new Set(heights).size,1,'Paragraphs shifted while scrolling: '+heights)
    await expectText('#percent','100%')
    await p.focus('main')
    await shortcut('a')
    const selection=await p.evaluate(()=>getSelection().toString())
    for(const text of ['江岸步道','路段 0。','路段 411。','路段 839。','沿江码头。']) assert.ok(selection.includes(text),text)
    await p.evaluate(()=>getSelection().removeAllRanges())
    await shortcut('f')
    await p.fill('#find input','路段 436。')
    await expectText('#results','1 / 1')
    await wait(()=>{
      const range=CSS.highlights.get('current')?.values().next().value
      const rect=range?.getBoundingClientRect()
      const box=document.querySelector('main').getBoundingClientRect()
      return rect?.height && rect.top>=box.top && rect.bottom<=box.bottom
    })
    await key('Escape')
    assert.deepEqual(await measure(),first)
  })
  const line=p.locator(article+' p').filter({hasText:'路段 436。'}).first()
  const inset=()=>line.evaluate(el=>el.getBoundingClientRect().top-el.closest('main').getBoundingClientRect().top)
  await step('saved paragraph survives a tab switch and reflow to a narrow window',async()=>{
    await line.evaluate(el=>{
      const main=el.closest('main')
      main.scrollTop+=el.getBoundingClientRect().top-main.getBoundingClientRect().top-24
    })
    await wait(path=>JSON.parse(localStorage.getItem('moyue.places')||'{}')[path]?.anchor,path)
    const at=await inset()
    await leave()
    await f.open(path)
    await ready(160)
    assert.ok(Math.abs(await inset()-at)<2)
    await resize(665,480)
    await painted()
    const near=await inset()
    assert.ok(Math.abs(near-at)<33,'Moved by '+(near-at)+'px')
    assert.ok(await line.isVisible())
    await resize(1220,860)
    await painted()
    assert.deepEqual(await measure(),first)
  })
  await step('a nested fold survives toggling the parent without changing the next section',async()=>{
    const toggle=title=>p.locator(article+' :is(h2,h3)').filter({hasText:new RegExp('^'+title+'$')}).locator('.section-toggle')
    const parent=toggle('河湾 400'),child=toggle('渡口 410'),sibling=toggle('河湾 480')
    await child.focus()
    await key('Space')
    assert.equal(await child.getAttribute('aria-expanded'),'false')
    await parent.focus()
    await key('Enter')
    assert.equal(await child.isVisible(),false)
    assert.equal(await sibling.isVisible(),true)
    await key('Enter')
    assert.equal(await child.isVisible(),true)
    assert.equal(await line.isVisible(),false)
    await child.focus()
    await key('Enter')
    assert.equal(await line.isVisible(),true)
    await painted()
    assert.deepEqual(await measure(),first)
  })
  await step('a same-length revision with restored mtime opens the new text and exports clean HTML',async()=>{
    await leave()
    const old=await stat(path)
    const updated=source.replace('江岸步道','江岸新路')
    await writeFile(path,updated)
    await utimes(path,old.atime,old.mtime)
    assert.equal((await stat(path)).size,old.size)
    await f.open(path)
    await ready(160)
    await expectText(article+' h1','江岸新路')
    await leave()
    await f.open(path)
    await ready(160)
    const html=join(root,'导出.html')
    await f.option(html)
    await f.click('header [data-menu=export]')
    await f.click('#menu button:has-text("导出 HTML")')
    await expectText('#toast','已导出')
    const output=await readFile(html,'utf8')
    assert.match(output,/江岸新路/)
    assert.match(output,/路段 839。/)
    assert.doesNotMatch(output,/class="section-toggle"/)
    assert.equal(await readFile(path,'utf8'),updated)
  })
  await step('narrow windows reflow the whole article and clearing history releases the previous text page',async()=>{
    await leave()
    await resize(665,480)
    await f.open(path)
    await ready(160)
    assert.ok((await measure()).height>first.height)
    await resize(1220,860)
    await painted()
    assert.deepEqual(await measure(),first)
    const plain=join(root,'文字篇.md'),content='# 文字篇\n\n'+body
    await writeFile(plain,content)
    await f.open(plain)
    await expectText(article+' h1','文字篇')
    await leave()
    assert.equal(await p.locator('main article[aria-hidden] h1').textContent(),'文字篇')
    await shortcut('Shift+o')
    await f.click('#menu button:text-is("清空记录")')
    await f.hide('#menu')
    assert.equal(await p.locator('main article[aria-hidden]').count(),0)
    await expectText(article+' h1','路线说明')
    assert.equal(await readFile(plain,'utf8'),content)
  })
  await step('literal entities stay text while markup, local images and network consent still work',async()=>{
    const prose=join(root,'普通段落.md')
    const text=Array.from({length:180},(_,i)=>'河岸 '+i+'。'+'水面映着远山的倒影。'.repeat(9)).join('\n\n')
    const lead='&lt;em&gt;实地考察&lt;/em&gt; &amp; 交流'
    await writeFile(prose,['# 勘查',lead,'![江面](江面.svg)',text,'**说明** 和 [相关文档](路线说明.md)',
      '![远景](https://example.invalid/tour.png)','尾声。'].join('\n\n'))
    await f.open(prose)
    await expectText(article+' h1','勘查')
    await expectText(article+' p','<em>实地考察</em> & 交流')
    assert.equal(await p.locator(article+' em').count(),0)
    assert.equal(await p.locator(article+' strong').textContent(),'说明')
    await expectText(article+' a','相关文档')
    await expectText(article+' .load-image','远景')
    await wait(()=>document.querySelector('main article:not([aria-hidden]) img')?.naturalWidth===160)
    assert.equal(await p.locator(article+' p').last().textContent(),'尾声。')
    await f.hide('#changes')
  })
  await step('scattered formatting preserves block order, link targets and the update location',async()=>{
    const route=join(root,'换乘.md')
    const sections=Array.from({length:10},(_,i)=>[
      '## 站点 '+i, '**票价 '+i+' 元**',
      ...Array.from({length:10},(_,j)=>'里程 '+i+'-'+j+'。'+'沿河堤向南，路过望江亭。'.repeat(10))
    ].join('\n\n'))
    const text=['[末站](#站点-9)',...sections,'- [x] 抵达'].join('\n\n')
    await writeFile(route,text)
    await f.open(route)
    await expectText(article+' h2','站点 0')
    const stops=await p.locator(article+' > h2').evaluateAll(headings=>
      headings.map(h=>[h.textContent,h.nextElementSibling?.querySelector('strong')?.textContent]))
    assert.deepEqual(stops,sections.map((_,i)=>['站点 '+i,'票价 '+i+' 元']))
    assert.equal(await p.locator(article+' > section').count(),0)
    assert.equal(await p.locator(article+' input[type=checkbox]').isDisabled(),true)
    await f.click(article+' a')
    await wait(()=>document.querySelector('main').scrollTop>1000)
    const update=text.replace('票价 9 元','票价 12 元')
    await writeFile(route,update)
    await wait(()=>document.querySelector('main article:not([aria-hidden]) h2:last-of-type + p strong')?.textContent==='票价 12 元')
    await expectText('#changes .change-entry','1 处更新')
    await f.click('#changes .change-entry')
    await expectText(article+' > p[data-change=edit] strong','票价 12 元')
    await key('Escape')
    await f.hide(article+' [data-change]')
    assert.equal(await readFile(route,'utf8'),update)
  })
  await step('reopening the active text article preserves selection, folds and position until a manual reload',async()=>{
    const plain=join(root,'同页复查.md')
    const content='# 同页复查\n\n'+body
    await writeFile(plain,content)
    await f.open(plain)
    await expectText(article+' h1','同页复查')
    const fold=p.locator(article+' h2').filter({hasText:'河湾 400'}).locator('.section-toggle')
    await fold.click()
    await wait(()=>!!document.querySelector('main article:not([aria-hidden]) .folded'))
    const para=p.locator(article+'>p').nth(88)
    const at=await para.evaluate(el=>{
      const main=el.closest('main')
      main.scrollTop+=el.getBoundingClientRect().top-main.getBoundingClientRect().top-24
      getSelection().setBaseAndExtent(el.firstChild,0,el.firstChild,5)
      // The path and title stay the same. Wait for the new open to finish
      // before testing whether the original article survived.
      window.reachedDraw=false
      const observer=new MutationObserver(()=>{observer.disconnect();window.reachedDraw=true})
      observer.observe(document.querySelector('#count'),{childList:true})
      return el.getBoundingClientRect().top
    })
    const page=await p.locator(article).elementHandle()
    await f.open(plain)
    await wait(()=>window.reachedDraw)
    await painted()
    assert.ok(await page.evaluate(el=>el.isConnected && !el.hasAttribute('aria-hidden')))
    assert.equal(await p.evaluate(()=>getSelection().toString()),'路段 88')
    assert.equal(await fold.getAttribute('aria-expanded'),'false')
    assert.ok(Math.abs(await para.evaluate(el=>el.getBoundingClientRect().top)-at)<2)
    await f.hide('#changes')
    await p.evaluate(()=>getSelection().removeAllRanges())
    await shortcut('r')
    await wait(el=>!el.isConnected,page)
    await page.dispose()
    await expectText(article+' h1','同页复查')
    assert.equal(await fold.getAttribute('aria-expanded'),'false')
    assert.equal(await readFile(plain,'utf8'),content)
  })
  await step('the active layout never hides a disk replacement or a changed local image',async()=>{
    const plain=join(root,'同页复查.md')
    const before=await stat(plain)
    const changed='# 同页修改\n\n'+body
    await p.locator(article+'>p').nth(88).evaluate(el=>getSelection().selectAllChildren(el))
    await writeFile(plain,changed)
    await utimes(plain,before.atime,before.mtime)
    assert.equal((await stat(plain)).size,before.size)
    await f.open(plain)
    await expectText(article+' h1','同页修改')
    await expectText('#changes .change-entry','1 处更新')
    assert.equal(await readFile(plain,'utf8'),changed)
    await f.open(path)
    await ready(160)
    await river(180)
    await f.open(path)
    await ready(180)
    assert.equal(await p.locator(article).count(),1)
  })
  await step('renaming an active Markdown document to text invalidates its layout even when the bytes match',async()=>{
    const before=join(root,'更名.md'),after=join(root,'更名.txt')
    const content='# 更名复查\n\n'+body
    await writeFile(before,content)
    await f.open(before)
    await expectText(article+' h1','更名复查')
    const initial=await p.locator(article).elementHandle()
    await rename(before,after)
    await wait(path=>document.querySelector('#filename')?.title===path,after)
    await f.open(after)
    await wait(el=>!el.isConnected,initial)
    await initial.dispose()
    assert.equal(await p.locator(article+' pre.raw').textContent(),content)
    // The previous, unrelated text article may still be retained.
    assert.equal(await p.locator(article+' h1').count(),0)
    assert.equal(await p.locator('main article h1').filter({hasText:'更名复查'}).count(),0)
    await writeFile(before,content)
    await f.open(before)
    await expectText(article+' h1','更名复查')
    assert.equal(await p.locator(article+' pre.raw').count(),0)
    assert.equal(await readFile(after,'utf8'),content)
  })
  await f.stop()
  f.done()
} finally {await f.cleanup()}
