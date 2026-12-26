// Run the same Electron interactions against a build directory or an extracted app.asar.
// No hooks into app internals. All measurements include input handlers, IPC and layout.
import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
import {dirname,join,resolve} from 'node:path'
import {tmpdir,arch,platform,cpus} from 'node:os'
import {mkdir,mkdtemp,realpath,writeFile,readFile,rm} from 'node:fs/promises'
import {writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const temp=await realpath(await mkdtemp(join(tmpdir(),'moyue-perf-')))
const build=resolve(process.env.TEST_ASAR || '.')
const results={}
const suites=process.argv.slice(2)
const enabled=k=>!suites.length || suites.includes(k)
const start=join(temp,'首页.md')
const samples=9
const output=process.env.PERF_JSON||'test-results/performance.json'
await mkdir(dirname(output),{recursive:true})
const fmt=i=>String(i).padStart(5,'0')
const report={started:new Date().toISOString(),host:{platform:platform(),arch:arch(),cpus:cpus().length},results}
if(build.endsWith('.asar')) report.sha256=createHash('sha256').update(await readFile(build)).digest('hex')
const median=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)]
const round=n=>Math.round(n*100)/100
const flush=async()=> {
  await writeFile(output,JSON.stringify(report,null,2)+'\n')
}
function record(key,values) {
  const dom=values.map(v=>v.dom),frame=values.map(v=>v.frame)
  results[key]={n:dom.length,dom:round(median(dom)),frame:round(median(frame)),samples:values}
  console.log(key,'n='+dom.length,'DOM',results[key].dom,'ms | 2rAF',results[key].frame,'ms')
}
let app,p
async function launch(profile) {
  const args=[build,'--user-data-dir='+join(temp,profile),start]
  if(platform()==='linux') args.push('--no-sandbox','--disable-gpu')
  app=await _electron.launch({args,timeout:60000})
  p=await app.firstWindow()
  p.setDefaultTimeout(60000)
  p.on('pageerror',e=>{console.error(e);process.exitCode=1})
  report.host.runtime=await app.evaluate(({app})=>({electron:process.versions.electron,version:app.getVersion()}))
  await p.waitForSelector('main article:not([aria-hidden]) h1')
  await p.waitForTimeout(400)
  await p.evaluate(()=>{
    const frame=()=>new Promise(r=>requestAnimationFrame(r))
    const $=s=>document.querySelector(s)
    window.timing=async(perform,finished,target='body')=>{
      await frame()
      const elapsed=()=>Math.round((performance.now()-start)*100)/100
      const ready=new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{observer.disconnect();reject(new Error('Timeout waiting for '+target))},60000)
        const observer=new MutationObserver(()=>{
          if(!finished()) return
          observer.disconnect()
          clearTimeout(timer)
          resolve()
        })
        observer.observe($(target),{subtree:true,childList:true,attributes:true,characterData:true})
      })
      const start=performance.now()
      perform()
      await ready
      // Read the geometry, so the DOM metric includes style and layout.
      document.body.getBoundingClientRect()
      const dom=elapsed()
      await frame()
      await frame()
      return {dom,frame:elapsed()}
    }
    window.typeTerm=(selector,value)=>{
      const input=$(selector)
      input.value=value
      input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}))
    }
  })
}
async function close() {
  await app?.close()
  app=null
}
async function folder(root,ready) {
  await app.evaluate(({dialog},root)=>{dialog.showOpenDialog=async()=>({filePaths:[root],canceled:false})},root)
  return p.evaluate(selector=>window.timing(()=>document.querySelector('[data-action=folder]').click(),
    ()=>document.querySelector(selector),'#folders'),ready)
}
async function useSearch() {
  const root=join(temp,'资料库')
  const body='山高水长，沿着堤岸走到渡口，我们在那里整理照片和当日的阅读笔记。\n\n'
  let bytes=0
  for(let d=0;d<100;d++) {
    const sub=join(root,'分类'+d)
    await mkdir(sub,{recursive:true})
    for(let k=0;k<100;k++) {
      const id=fmt(100*d+k)
      const text='# 湖边手记 '+id+'\n\n'+body.repeat(8)+'## 归档\n\nNotes · 档案编号 '+id+' · 完成\n'
      bytes+=Buffer.byteLength(text)
      writeFileSync(join(sub,'湖边手记-'+id+'.md'),text)
    }
  }
  report.corpus={files:10000,folders:100,bytes}
  const queries=[9033,55,2038,7650,420,4082,5029,6400,3340,9112]
  for(const mode of ['quick','global']) {
    // A separate process per mode prevents a previous input from warming the
    // content index when switching from filename search to full-text search.
    await launch(mode)
    await folder(root,'.tree-root + .tree-row')
    if(mode==='quick') await p.click('.quick')
    else await p.keyboard.press((platform()==='darwin'?'Meta':'Control')+'+Shift+k')
    await p.waitForSelector(mode==='quick'?'.hit':'.no-results')
    assert.equal(await p.locator('#palette input').inputValue(),'')
    await p.waitForTimeout(1800)
    const times=[]
    for(const n of queries) {
      const id=fmt(n),name='湖边手记-'+id+'.md'
      const value=mode==='quick'?name:'档案编号 '+id
      times.push(await p.evaluate(({value,name,mode})=>window.timing(
        ()=>window.typeTerm('#palette input',value),
        ()=>document.querySelectorAll('.hit').length===1 &&
          document.querySelector('.hit strong')?.textContent===name &&
          (mode==='quick'||document.querySelector('.hit mark')?.textContent===value),'#hits'),{value,name,mode}))
      assert.equal(await p.locator('.hit button').first().getAttribute('title'),join(root,'分类'+Math.floor(n/100),name))
    }
    record(mode+'.first',[times.shift()])
    record(mode+'.next',times)
    if(mode==='global') {
      const common=[]
      for(const value of ['沿着堤岸','山高水长','阅读笔记','湖边','渡口','照片','整理','归档','完成']) {
        common.push(await p.evaluate(value=>window.timing(
          ()=>window.typeTerm('#palette input',value),
          ()=>document.querySelectorAll('.hit').length===100 &&
            document.querySelector('.hit mark')?.textContent===value,'#hits'),value))
        assert.equal(await p.evaluate(value=>[...document.querySelectorAll('.hit')].every(
          row=>row.querySelector('mark')?.textContent===value),value),true)
      }
      record('global.common',common)
    }
    await flush()
    await close()
  }
}
// Memory is a separate workload. An explicit GC changes timing and should
// never run inside a regular comparison.
async function footprint(session) {
  await p.waitForTimeout(700)
  await session.send('HeapProfiler.collectGarbage')
  const {usedSize}=await session.send('Runtime.getHeapUsage')
  const {nodes,jsEventListeners}=await session.send('Memory.getDOMCounters')
  return {jsHeapBytes:usedSize,nodes,jsEventListeners}
}
async function useTree(size,key) {
  const root=join(temp,'平铺资料'+size)
  const sub=join(root,'第一章')
  await mkdir(sub,{recursive:true})
  await writeFile(join(sub,'开篇.md'),'# 开篇')
  for(let i=0;i<size;i++)writeFileSync(join(root,'随笔'+fmt(i)+'.md'),'# 游记 '+i)
  await launch(key)
  const session=key==='memory' ? await p.context().newCDPSession(p) : null
  const before=session && await footprint(session)
  record(key+'.open',[await folder(root,'.tree-file')])
  const mounted=await p.locator('.tree-row').count()
  report[key]={files:size,mounted}
  console.log(key,'mounted rows',mounted)
  if(session) {
    const after=await footprint(session)
    Object.assign(report[key],{before,after})
    console.log('Renderer memory after GC',{before,after})
    await session.detach()
    await flush()
    await close()
    return
  }
  const collapse=[],expand=[]
  for(let i=0;i<samples;i++) {
    for(const open of [true,false]) {
      const stat=await p.evaluate(open=>window.timing(()=>{
        document.querySelector('.tree-row:not(.tree-root) .tree-folder').click()
      },()=>!!document.querySelector('.tree-file[data-path$="/开篇.md"]')===open,'#folders'),open)
      ;(open?expand:collapse).push(stat)
    }
  }
  record(key+'.expand',expand)
  record(key+'.collapse',collapse)
  await p.locator('.tree-root .tree-folder').focus()
  await p.keyboard.press('End')
  assert.equal(await p.evaluate(()=>document.activeElement.textContent),'随笔'+fmt(size-1)+'.md')
  await p.keyboard.press('Home')
  await flush()
  await close()
}
async function useReading() {
  const count=1200
  const paragraph='微风拂过苇丛，一叶小舟在水面荡开涟漪。穿过柳荫，远处的白墙黛瓦，沿着石桥一直延伸到河岸。'
  const book=Array.from({length:count},(_,i)=>'## 第 '+i+' 节　湖边手记\n\n'+
    '清早，走出客栈。'+paragraph+'\n\n沿途所见与**行程记录**　'+fmt(i)+'，' +paragraph+
    '\n\n阅读笔记 '+fmt(i)+' 与 [章节链接](#归途)。\x60chapter-'+i+'\x60\n\n').join('')+'## 归途\n\n最后一页。'
  const path=join(temp,'长文.md')
  const other=join(temp,'对照.md')
  const content='# 岸上\n\n'+book
  await writeFile(path,content)
  await writeFile(other,'# 桥边\n\n'+book)
  report.reading={sections:count,bytes:Buffer.byteLength(content)}
  await launch('reading')
  const open=async (file,title)=>{
    await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({filePaths:[file],canceled:false})},file)
    return p.evaluate(title=>window.timing(()=>document.querySelector('[data-action=open]').click(),
      ()=>document.querySelector('main article:not([aria-hidden]) h1')?.textContent===title,'main'),title)
  }
  record('book.open',[await open(path,'岸上')])
  await p.waitForTimeout(400)
  record('book.second',[await open(other,'桥边')])
  await p.waitForTimeout(400)
  const tabs=[]
  for(let i=0;i<samples;i++) {
    const [file,title]=i%2?[other,'桥边']:[path,'岸上']
    const time=await p.evaluate(({file,title})=>window.timing(()=>{
      const tab=[...document.querySelectorAll('.tab')].find(t=>t.dataset.path===file)
      tab.querySelector('button:not([title])').click()
    },()=>document.querySelector('main article:not([aria-hidden]) h1')?.textContent===title),{file,title})
    tabs.push(time)
    assert.equal(await p.locator('main article:not([aria-hidden]) h2').count(),count+1)
    await p.waitForTimeout(300)
  }
  record('book.switch',tabs)
  await flush()
  await p.click('header [data-action=find]')
  const queries=[84,855,1001,356,90,707,1100,455,667,890]
  const times=[]
  for(const id of queries) {
    const term='行程记录　'+fmt(id)
    times.push(await p.evaluate(value=>window.timing(()=>window.typeTerm('#find input',value),
      ()=>document.querySelector('#results').textContent==='1 / 1' &&
        [...(CSS.highlights.get('current')||[])][0]?.toString()===value,'#results'),term))
  }
  record('find.first',[times.shift()])
  record('find.next',times)
  await p.click('#close-find')
  await p.waitForTimeout(300)
  await flush()
  const scroll=await p.evaluate(async()=>{
    const main=document.querySelector('main')
    const frame=()=>new Promise(r=>requestAnimationFrame(r))
    main.scrollTop=0
    await frame();await frame()
    const intervals=[]
    let last=performance.now()
    for(let i=1;i<=90;i++) {
      main.scrollTop=i*55
      await frame()
      const now=performance.now()
      intervals.push(now-last)
      last=now
    }
    await frame();await frame()
    const toc=document.querySelector('.toc-row[aria-current]')?.textContent
    main.scrollTop=0
    return {intervals,toc}
  })
  assert.match(scroll.toc,/湖边手记/)
  report.scroll={median:round(median(scroll.intervals)),p95:round([...scroll.intervals].sort((a,b)=>a-b)[85]),
    samples:scroll.intervals.map(round)}
  console.log('scroll 90 frames',report.scroll.median,report.scroll.p95)
  await flush()

  // Seed a realistic saved profile, then reopen so the app anchors the annotations itself.
  await p.evaluate(path=>{
    const article=document.querySelector('main article:not([aria-hidden])')
    const walker=document.createTreeWalker(article,NodeFilter.SHOW_TEXT)
    const marks=[]
    let node,text='',seen=0
    while((node=walker.nextNode())) {
      if(!node.nodeValue || node.parentElement.closest('button,.code-head,.katex-mathml')) continue
      if(node.nodeValue.startsWith('阅读笔记') && (++seen%5===0)) {
        const start=text.length
        marks.push({id:crypto.randomUUID(),path,start,quote:node.nodeValue.slice(0,10),color:'honey',
          note:'阅读进度',bookmark:false,context:text.slice(start-32)})
      }
      text+=node.nodeValue
    }
    if(marks.length!==240) throw new Error('Expected 240 initial notes, got '+marks.length)
    localStorage.setItem('moyue.annotations',JSON.stringify(marks))
  },path)
  await close()
  await launch('reading')
  await open(path,'岸上')
  await p.waitForFunction(()=>CSS.highlights.get('honey')?.size===240)
  await p.waitForTimeout(500)
  const save=[]
  for(let i=0;i<samples;i++) {
    await p.evaluate(async i=>{
      const target=document.querySelectorAll('main article:not([aria-hidden]) > p')[i*3]
      target.scrollIntoView({block:'center',behavior:'instant'})
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    },i)
    await p.waitForTimeout(120)
    await p.evaluate(i=>{
      const target=document.querySelectorAll('main article:not([aria-hidden]) > p')[i*3]
      getSelection().setBaseAndExtent(target.firstChild,0,target.firstChild,8)
      target.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))
    },i)
    await p.waitForSelector('#selection [data-color=jade]')
    const stat=await p.evaluate(()=>window.timing(()=>document.querySelector('#selection [data-color=jade]').click(),
      ()=>document.querySelector('#selection').hidden,'#selection'))
    save.push(stat)
    assert.equal(await p.evaluate(()=>CSS.highlights.get('jade').size),i+1)
  }
  record('notes.add',save)
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage['moyue.annotations']).length),240+samples)
  await flush()
  await close()
}

try {
  await writeFile(start,'# 首页\n\n开始阅读。')
  if(enabled('search')) await useSearch()
  if(enabled('tree')) await useTree(5000,'tree')
  if(enabled('large-tree')) await useTree(10000,'largeTree')
  if(enabled('reading')) await useReading()
  if(suites.includes('memory')) await useTree(10000,'memory')
  assert.ok(Object.keys(results).length,'Choose search, tree, large-tree, reading or memory')
  console.log('Raw samples saved to',output)
} finally {
  await close()
  await rm(temp,{recursive:true,force:true})
}
