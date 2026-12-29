import {_electron} from 'playwright-core'
import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {mkdtemp,writeFile,readFile,copyFile,mkdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'

const dir=await mkdtemp(join(tmpdir(),'moyue-reading-'))
const article=join(dir,'山居随笔.md')
const table=(cols,rows)=>[
  Array.from({length:cols},(_,i)=>'第'+(i+1)+'站'),
  Array(cols).fill('---'),
  ...Array.from({length:rows},(_,i)=>Array(cols).fill('路程'+(i+1)))
].map(row=>'| '+row.join(' | ')+' |').join('\n')
const doc=`# 山色入窗

清晨，我从竹林尽头的小径下山。雾气还停在水面上，远处的山影一层一层，像纸上慢慢洇开的墨。

![山水](山水.webp)

## 湖边的早晨

茶盏里的热气映着窗外的山色。风从湖面吹来，带着清凉的水汽。坐在木窗前，翻完了昨晚没有读完的那一章。

> 行到水穷处，坐看云起时。

## 沿石阶而上

沿着石阶向上，远处传来了悠长的钟声。

~~~js
const count = 42
~~~

${'山路蜿蜒。微风穿过竹林。\n\n'.repeat(20)}
${table(2,25)}

${table(12,30)}

${'步行回家。\n\n'.repeat(20)}`
await mkdir('test-results',{recursive:true})
await writeFile(article,doc)
await copyFile('src/mountains.webp',join(dir,'山水.webp'))
let app,p,passed=0
const errors=[],requests=[]
const ctrl=process.platform==='darwin'?'Meta':'Control'
const key=k=>p.keyboard.press(k)
const click=s=>p.locator(s).first().click()
const shown=s=>p.locator(s).first().waitFor()
const hidden=s=>p.locator(s).first().waitFor({state:'hidden'})
const screen=async name=>{
  await p.waitForTimeout(350)
  await p.screenshot({path:'test-results/'+name+'.png'})
}
const check=async(label,fn)=>{
  await fn()
  console.log('PASS',++passed,label)
}
const font=()=>p.evaluate(()=>document.documentElement.dataset.font)
const openFonts=async()=>{await click('header .aa');await click('#more-fonts');await shown('.font-picker input')}
async function start() {
  const args=[process.env.TEST_ASAR || '.','--user-data-dir='+join(dir,'profile'),article]
  if(process.platform==='linux') args.push('--no-sandbox','--disable-gpu')
  app=await _electron.launch({args,timeout:Number(process.env.MOYUE_TEST_TIMEOUT)||30000})
  p=await app.firstWindow()
  p.setDefaultTimeout(Number(process.env.MOYUE_TEST_TIMEOUT)||12000)
  p.on('pageerror',e=>errors.push(String(e)))
  p.on('request',r=>{if(/^https?:/.test(r.url())) requests.push(r.url())})
  await shown('main h1')
  await p.waitForFunction(()=>document.querySelector('main img').naturalWidth>0)
}
async function dragText(index,start,end) {
  const [x,y,right,bottom]=await p.evaluate(([i,a,b])=>{
    const text=document.querySelectorAll('main article>p')[i].firstChild
    const range=new Range()
    range.setStart(text,a);range.setEnd(text,b)
    const rects=[...range.getClientRects()]
    const first=rects[0],last=rects.at(-1)
    return [first.left+1,first.top+first.height/2,last.right-1,last.top+last.height/2]
  },[index,start,end])
  await p.mouse.move(x,y);await p.mouse.down()
  await p.mouse.move(right,bottom,{steps:10});await p.mouse.up()
  await shown('#selection')
  await p.waitForTimeout(240)
  const ok=await p.evaluate(()=>{
    const bar=document.querySelector('#selection').getBoundingClientRect()
    const sel=getSelection().getRangeAt(0).getBoundingClientRect()
    return bar.left>=0 && bar.right<=innerWidth && bar.top>=0 && bar.bottom<=innerHeight &&
      (bar.top>=sel.bottom || bar.bottom<=sel.top)
  })
  assert.ok(ok,'selection toolbar fits inside viewport and avoids selected text')
}
try {
  await start()
  let selected
  await check('font sample, filter, keyboard navigation, Escape and no preview side effects',async()=>{
    await openFonts()
    await p.waitForFunction(()=>document.querySelector('.font-list [data-font-name^="local:"]'))
    await screen('fonts')
    selected=await p.locator('.font-list [data-font-name^="local:"]').first().getAttribute('data-font-name')
    await p.fill('.font-search input',selected.slice(6))
    await key('ArrowDown')
    assert.equal(await font(),'sans')
    await p.fill('.font-search input','无此字体9287')
    await shown('.font-list .empty')
    await key('Escape')
    assert.equal(await p.inputValue('.font-search input'),'')
    await key('Escape')
    await shown('#more-fonts')
    await click('#more-fonts')
    await p.fill('.font-search input',selected.slice(6))
    await p.waitForFunction(()=>document.querySelector('.font-list button')?.dataset.fontName?.startsWith('local:'))
    await key('Enter')
    assert.equal(await font(),selected)
    assert.ok((await p.locator('main article').evaluate(a=>getComputedStyle(a).fontFamily)).includes(selected.slice(6)))
    assert.ok((await p.locator('main pre code').evaluate(a=>getComputedStyle(a).fontFamily)).includes('monospace'))
    await key('Escape')
  })
  await check('font survives restart and standalone export, reset restores default',async()=>{
    await app.close()
    await start()
    assert.equal(await font(),selected)
    const target=join(dir,'page.html')
    await app.evaluate(({dialog},filePath)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath})},target)
    await click('header [data-menu=export]')
    await click('#menu button:has-text("导出 HTML")')
    await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('已导出'))
    assert.ok((await readFile(target,'utf8')).includes(selected))
    await click('header .aa')
    await click('#reset')
    assert.equal(await font(),'sans')
    await key('Escape')
  })
  await check('real mouse selection, floating highlighters, copy and Escape',async()=>{
    await hidden('#toast')
    await dragText(0,3,14)
    await p.hover('#selection [data-color=honey]')
    await screen('highlighter')
    await click('#selection [title=复制选文]')
    await hidden('#selection')
    assert.equal(await app.evaluate(({clipboard})=>clipboard.readText()),'清晨，我从竹林尽头的小径下山。'.slice(3,14))
    await dragText(0,17,25)
    await key('Escape')
    await hidden('#selection')
  })
  await check('color follows excerpt, keyboard save, edit existing, cancel preserves previous note',async()=>{
    await hidden('#toast')
    await dragText(0,0,doc.split('\n')[2].length)
    await click('#selection .annotate')
    await p.fill('#note textarea','想起湖畔那间朝东的小屋。')
    await p.hover('#note [data-color=sky]')
    await p.mouse.down()
    assert.ok(await p.locator('#note').evaluate(el=>el.scrollWidth===el.clientWidth && el.scrollHeight===el.clientHeight),
      'press feedback must not create scrollbars')
    await p.mouse.up()
    assert.equal(await p.getAttribute('#note','data-color'),'sky')
    await screen('annotation')
    await key(ctrl+'+Enter')
    await hidden('#note')
    await p.waitForFunction(()=>CSS.highlights.has('sky'))
    const [x,y]=await p.evaluate(()=>{
      const b=[...CSS.highlights.get('sky')][0].getClientRects()[0]
      return [b.left+15,b.top+6]
    })
    await p.mouse.click(x,y)
    await shown('#note textarea')
    await p.fill('#note textarea','不保留')
    await click('#note .cancel')
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage['moyue.annotations'])[0].note),'想起湖畔那间朝东的小屋。')
  })
  await check('dark and paper surfaces, small window layout, reduced motion',async()=>{
    await p.emulateMedia({reducedMotion:'reduce'})
    for(const theme of ['paper','dark']) {
      await click('header .aa')
      await click('[data-theme-name='+theme+']')
      await key('Escape')
      await dragText(0,12,24)
      await screen('highlighter-'+theme)
      await click('#selection .annotate')
      await click('#note [data-color=rose]')
      await screen('annotation-'+theme)
      await key('Escape')
    }
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(665,480))
    await p.waitForFunction(()=>innerWidth===665)
    await dragText(0,0,11)
    await screen('highlighter-compact')
    await click('#selection .annotate')
    await shown('#note textarea')
    assert.ok(await p.locator('#note').evaluate(el=>el.scrollHeight<=el.clientHeight+1))
    await key('Escape')
    await openFonts()
    await shown('.font-list [data-font-name^="local:"]')
    await screen('fonts-compact')
    assert.ok(await p.locator('#menu').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight))
  })
  await check('table headers stay aligned in the reading pane and leave with the last row',async()=>{
    await key('Escape')
    const scrollTo=(i,edge,offset)=>p.locator('main table').nth(i).evaluate((table,[edge,y])=>{
      const main=table.closest('main')
      main.scrollTop+=table.getBoundingClientRect()[edge]-main.getBoundingClientRect().top-y
    },[edge,offset])
    const pinned=i=>p.waitForFunction(i=>{
      const main=document.querySelector('main')
      const head=main.querySelectorAll('thead')[i].getBoundingClientRect()
      return Math.abs(head.top-main.getBoundingClientRect().top)<1
    },i)
    await scrollTo(0,'top',-340)
    await pinned(0)
    // A newly attached table needs the correct scroll range even without a window resize.
    const next=join(dir,'沿途笔记.md')
    await writeFile(next,'# 沿途笔记\n\n'+table(2,25))
    const open=path=>app.evaluate(({app},path)=>app.emit('open-file',{preventDefault(){}},path),path)
    await open(next)
    await shown('main h1:text-is("沿途笔记")')
    await scrollTo(0,'top',-340)
    await pinned(0)
    await open(article)
    await shown('main h1:text-is("山色入窗")')
    await p.waitForFunction(()=>document.querySelector('main img').naturalWidth>0)
    await pinned(0)
    await scrollTo(0,'bottom',20)
    await p.waitForFunction(()=>{
      const table=document.querySelector('main table')
      return Math.abs(table.tHead.getBoundingClientRect().bottom-table.getBoundingClientRect().bottom)<1
    })
    await scrollTo(0,'bottom',-10)
    assert.ok(await p.evaluate(()=>document.querySelector('main thead').getBoundingClientRect().bottom<
      document.querySelector('main').getBoundingClientRect().top))
    await key(ctrl+'+Shift+f')
    await shown('#focus-title')
    await scrollTo(1,'top',-420)
    await pinned(1)
    const wide=p.locator('main .table-scroll').nth(1)
    assert.ok(await wide.evaluate(el=>{
      el.scrollLeft=el.scrollWidth
      const head=el.querySelector('th:last-child').getBoundingClientRect()
      const cell=el.querySelector('td:last-child').getBoundingClientRect()
      return el.scrollLeft>0 && Math.abs(head.x-cell.x)<1 && Math.abs(head.right-cell.right)<1
    }))
    await screen('reading-table')
    await scrollTo(1,'top',75)
    await p.waitForFunction(()=>{
      const table=document.querySelectorAll('main table')[1]
      return Math.abs(table.tHead.getBoundingClientRect().top-table.getBoundingClientRect().top)<1
    })
    await key('Escape')
  })
  await check('body text, footer labels and selected controls have sufficient contrast in every theme',async()=>{
    for(const theme of ['light','paper','dark']) {
      await click('header .aa')
      await click('[data-theme-name='+theme+']')
      await key('Escape')
      const ratios=await p.evaluate(()=>{
        // Have Chromium resolve the actual theme colors. Check both the
        // normal surfaces and the tinted background used for small buttons.
        const swatch=document.createElement('span')
        document.body.append(swatch)
        function luminance(name) {
          swatch.style.color='var(--'+name+')'
          const [r,g,b]=getComputedStyle(swatch).color.match(/\d+/g).map(Number).map(n=>{
            const v=n/255
            return v<=.04045?v/12.92:((v+.055)/1.055)**2.4
          })
          return .2126*r+.7152*g+.0722*b
        }
        const ratio=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05)
        const body=ratio(luminance('text'),luminance('paper'))
        const colors=['accent','dim','secondary'].map(luminance)
        const surfaces=['paper','side','panel','soft','selected'].map(luminance)
        const labels=Math.min(...colors.flatMap(a=>surfaces.map(b=>ratio(a,b))))
        swatch.remove()
        return {body,labels,theme:document.documentElement.dataset.theme}
      })
      assert.equal(ratios.theme,theme)
      assert.ok(ratios.body>=7 && ratios.labels>=4.5,JSON.stringify(ratios))
    }
  })
  assert.equal(await readFile(article,'utf8'),doc)
  assert.deepEqual(errors,[])
  assert.deepEqual(requests,[])
  console.log(passed+' reading scenarios passed')
} catch(e) {
  await screen('reading-failure').catch(()=>{})
  console.error(errors)
  throw e
} finally {
  await app?.close().catch(()=>{})
  await rm(dir,{recursive:true,force:true})
}
