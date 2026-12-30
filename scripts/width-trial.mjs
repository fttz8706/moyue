// A reproducible layout comparison. The participant's search time and comfort
// belong in the observation sheet, never in the automated measurements.
import {reader} from '../tests/reader-fixture.mjs'
import {createHash} from 'node:crypto'
import {join,resolve} from 'node:path'
import {mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {arch,platform,release} from 'node:os'
import assert from 'node:assert/strict'

const name='沿河流动图书馆.md'
const body=await readFile(join('examples',name))
const digest=data=>createHash('sha256').update(data).digest('hex')
const f=await reader('width-trial')
const path=join(f.root,name)
const dir=await mkdtemp(resolve('test-results/width-'))
console.log('版心记录保存在',dir)
const {click,shortcut,key,see,wait,hide,step}=f
try {
  await writeFile(path,body)
  await f.start(path)
  const {p}=f
  await f.resize(1220,860)
  await see('main table')
  await p.evaluate(()=>document.fonts.ready.then(()=>null))
  const state=await f.app.evaluate(({app})=>({version:app.getVersion(),electron:process.versions.electron,
    systemVersion:process.getSystemVersion?.()}))
  const result={utc:new Date().toISOString(),os:platform(),release:release(),arch:arch(),...state,
    document:name,documentSha256:digest(body),window:[1220,860],rounds:[]}
  if(process.env.TEST_ASAR?.endsWith('.asar')) result.asarSha256=digest(await readFile(process.env.TEST_ASAR))
  assert.equal(await p.locator('main article').evaluate(el=>el.offsetWidth),800)
  for(const width of [800,720,800,720]) await step(width+' px, mixed text, 12 columns, code and footnote',async()=>{
    await click('header .aa')
    await click('[data-theme-name=light]')
    await click('[data-width="'+width+'"]')
    await key('Escape')
    await hide('#menu')
    await hide('#toast')
    await wait(w=>document.querySelector('main article').offsetWidth===w,width)
    await p.mouse.move(3,3)
    await p.evaluate(async()=>{
      const main=document.querySelector('main')
      main.scrollTop=0
      for(const el of main.querySelectorAll('.table-scroll,pre code')) el.scrollLeft=0
      await document.fonts.ready
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))
    })
    const row=await p.locator('main article').evaluate(article=>{
      const main=article.closest('main')
      const css=getComputedStyle(article)
      const lines=[...article.querySelectorAll(':scope > p')].map(para=>{
        const range=document.createRange()
        range.selectNodeContents(para)
        // Inline references can contribute several rectangles on one line.
        const y=para.getBoundingClientRect().top
        const boxes=[...range.getClientRects()].filter(rect=>rect.width>0)
        return new Set(boxes.map(rect=>Math.round((rect.top-y)/parseFloat(css.lineHeight)))).size
      })
      const overflow=el=>el.scrollWidth-el.clientWidth
      return {width:article.offsetWidth,font:css.fontFamily,size:parseFloat(css.fontSize),
        lineHeight:parseFloat(css.lineHeight),scale:devicePixelRatio,paragraphLines:lines,totalLines:lines.reduce((n,x)=>n+x,0),
        height:article.offsetHeight,documentOverflow:overflow(main),tableOverflow:overflow(article.querySelector('.table-scroll')),
        codeOverflow:overflow(article.querySelector('pre code')),columns:article.querySelectorAll('thead th').length}
    })
    assert.equal(row.size,17)
    assert.ok(Math.abs(row.lineHeight-17*1.9)<.01)
    assert.equal(row.width,width)
    assert.equal(row.documentOverflow,0)
    assert.equal(row.columns,12)
    assert.ok(row.totalLines>row.paragraphLines.length && row.tableOverflow>0 && row.codeOverflow>0)
    const shot=async part=>{
      if(!result.rounds.some(r=>r.width===width)) await p.screenshot({path:join(dir,width+'-'+part+'.png')})
    }
    await shot('text')
    await f.scrollTo('下面的记录取自第二个周六',70)
    const target=p.locator('main tbody tr',{hasText:'楝树湾'}).locator('td').last()
    await see('main .table-scroll.pin-label')
    await target.scrollIntoViewIfNeeded()
    assert.equal(await p.locator('main thead th').last().innerText(),'站内待领')
    assert.equal(await target.innerText(),'17')
    await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
    row.visibleColumns=await target.evaluate(cell=>{
      const cells=Array.from(cell.parentElement.cells)
      const head=cell.closest('table').tHead.rows[0]
      const label=cells[0].getBoundingClientRect().right
      const visible=[]
      for(const td of cells) {
        const rect=td.getBoundingClientRect()
        const a=td.cellIndex?Math.max(label,rect.left):rect.left
        if(rect.right<=a+2) continue
        const hit=document.elementFromPoint((a+rect.right)/2,(rect.top+rect.bottom)/2)
        if(hit?.closest('td')!==td) continue
        if(td.cellIndex && rect.left+parseFloat(getComputedStyle(td).paddingLeft)<label-1)
          throw Error('首列旁露出了残缺的数字')
        visible.push(head.cells[td.cellIndex].textContent)
      }
      return visible
    })
    assert.equal(row.visibleColumns[0],'站点名称')
    assert.equal(row.visibleColumns.at(-1),'站内待领')
    assert.ok(await target.evaluate(cell=>{
      const box=cell.closest('.table-scroll').getBoundingClientRect()
      const rect=cell.getBoundingClientRect()
      const first=cell.parentElement.cells[0].getBoundingClientRect()
      return Math.abs(first.left-box.left)<=1 && first.right<rect.left && rect.right<=box.right &&
        rect.top>=0 && rect.bottom<=innerHeight
    }))
    await shot('table')
    const sentence='站牌写着「还书请放蓝筐'
    await f.scrollTo(sentence,175)
    const top=await f.height(sentence)
    await click('main a[href="#fn1"]')
    await wait(()=>document.querySelector('main .footnote-backref').getBoundingClientRect().top<innerHeight)
    await shortcut('[')
    await wait(top=>{
      const link=document.querySelector('main a[href="#fn1"]')
      return Math.abs(link.closest('p').getBoundingClientRect().top-link.closest('main').getBoundingClientRect().top-top)<32.3
    },top)
    const previous=result.rounds.find(r=>r.width===width)
    if(previous) assert.deepEqual(previous.layout,row)
    if(result.rounds.length) assert.equal(row.font,result.rounds[0].layout.font)
    result.rounds.push({width,layout:row,returnDrift:Math.abs(await f.height(sentence)-top)})
    console.log(width,row.totalLines,row.tableOverflow,row.codeOverflow,'px')
  })
  assert.deepEqual(await readFile(path),body)
  await writeFile(join(dir,'measurements.json'),JSON.stringify(result,null,2)+'\n')
  f.done()
  await f.stop()
} finally {await f.cleanup()}
