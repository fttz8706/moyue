// External edits in the middle of reading a 1 MiB article. This is a
// diagnostic, separate from the three-path R02 opens and 50 KiB saves.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {copyFile,mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {arch,cpus,loadavg,platform,release} from 'node:os'
import {join,resolve} from 'node:path'
import {fixture} from '../tests/editor-fixture.mjs'
import {documentOf,readingBuild} from './reading-input.mjs'
import {metric} from './reading-report.mjs'

const observe=process.argv.length===4 && process.argv[3]==='--observe'
assert.ok(process.argv.length===3 || observe,'请提供一份 .app 或 .asar 路径。检查连续保存时可在路径后加 --observe')
const {asar,sha256}=await readingBuild(process.argv[2])
process.env.TEST_ASAR=asar
const body=documentOf(1024*1024),runs=Number(process.env.RUNS||30),warmup=3
assert.ok(Number.isInteger(runs) && runs>0)
const reader=await fixture('reading-revisions')
try {
  const path=join(reader.root,'市集方案.md')
  await copyFile('src/mountains.webp',join(reader.root,'venue.webp'))
  await writeFile(path,body)
  const meta={utc:new Date().toISOString(),platform:[platform(),release(),arch(),cpus().length],
    build:sha256,load:[loadavg()[0]],file:createHash('sha256').update(body).digest('hex'),runs,warmup}
  await reader.launch()
  const {p}=reader
  await p.emulateMedia({reducedMotion:'reduce'})
  await reader.resize(1220,860)
  // Keep lifecycle checks out of normal timing runs. Count each observer
  // once and use only weak references so the probe cannot keep a page alive.
  if(observe) await p.evaluate(()=>{
    const watched=new WeakSet(),refs=[]
    const original=MutationObserver.prototype.observe
    MutationObserver.prototype.observe=function(node,options) {
      const result=original.call(this,node,options)
      if(node.nodeName==='ARTICLE' && options?.characterData && options.subtree && !watched.has(this)) {
        refs.push(new WeakRef(this))
        watched.add(this)
      }
      return result
    }
    const map=document.querySelector('#map')
    let canvases=0,titles
    if(map) new MutationObserver(records=>{
      for(const record of records)
        for(const node of record.addedNodes) if(node instanceof HTMLCanvasElement) canvases++
    }).observe(map,{childList:true})
    window.readingObservers=()=>{
      const headings=Array.from(document.querySelectorAll('main article:not([aria-hidden]) > h2'))
      titles??=new WeakSet(headings)
      return {created:refs.length,live:refs.filter(ref=>ref.deref()).length,canvases:map?canvases:null,
        headings:headings.length,original:headings.filter(el=>titles.has(el)).length}
    }
  })
  await reader.open(path)
  await reader.wait(()=>document.querySelector('main article img')?.naturalHeight>0)
  meta.browser=await p.evaluate(async()=>{
    await document.fonts.ready
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    const main=document.querySelector('main')
    const paragraph=main.querySelectorAll('article > p')[1111]
    main.scrollTop+=paragraph.getBoundingClientRect().top-main.getBoundingClientRect().top-24
    window.probe=paragraph
    return {window:[innerWidth,innerHeight],scale:devicePixelRatio,agent:navigator.userAgent}
  })
  await reader.wait(path=>JSON.parse(localStorage.getItem('moyue.places')||'{}')[path]?.anchor,path)
  meta.top=await p.evaluate(()=>{
    if(!window.probe.textContent.startsWith('第 1111 段。')) throw Error('定位段落有误')
    if(performance.getEntriesByName('reading:start').length) throw Error('请使用生产构建')
    return window.probe.getBoundingClientRect().top
  })
  const client=await p.context().newCDPSession(p)
  await client.send('Performance.enable',{timeDomain:'threadTicks'})
  const cpu=async()=>Object.fromEntries((await client.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]))
  const rows=[],checks=[]
  async function check(n) {
    await client.send('HeapProfiler.collectGarbage')
    const sample=await p.evaluate(()=>window.readingObservers())
    checks.push({n,...sample})
    console.log('换稿',n,'次，存活的正文监听器',sample.live,'个，保留的二级标题',sample.original,'/',sample.headings,
      '，累计替换缩略图',sample.canvases??'未测')
  }
  if(observe) await check(0)
  for(let n=1;n<=runs+warmup;n++) {
    const title='市集方案 · 修订 '+n
    const extra=n%2?'临时增设西侧入口。\n\n':''
    const text=body.replace('市集方案',title).replace('第 143 段。',extra+'第 143 段。')
      .replace('第 1800 段。','第 1800 段。预算已复核 '+n+' 次。')
    const before=await cpu()
    await writeFile(path,text)
    const start=performance.now()
    await reader.wait(title=>document.querySelector('main article h1')?.textContent===title &&
      document.querySelector('main article img')?.naturalHeight>0 &&
      !!document.querySelector('#changes .change-entry')?.offsetWidth,title)
    const prompt=performance.now()-start
    const page=await p.evaluate(async n=>{
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
      const ps=document.querySelectorAll('main article > p')
      const current=ps[1111+n%2]
      if(!current.textContent.startsWith('第 1111 段。') ||
        !ps[1800+n%2].textContent.includes('预算已复核 '+n+' 次。')) throw Error('换稿后的段落不符')
      const same=window.probe===current
      window.probe=current
      return {same,top:current.getBoundingClientRect().top,height:document.querySelector('main').scrollHeight}
    },n)
    const after=await cpu()
    const cpuMs=Object.fromEntries(['ThreadTime','LayoutDuration','RecalcStyleDuration']
      .map(key=>[key,+((after[key]-before[key])*1000).toFixed(3)]))
    assert.ok(Math.abs(page.top-meta.top)<2,'原段落发生偏移 '+page.top+' / '+meta.top)
    if(n>warmup) rows.push({n,prompt:+prompt.toFixed(3),...page,cpuMs})
    if(observe && (n===warmup || n%10===0 || n===runs+warmup)) await check(n)
  }
  await client.detach()
  meta.load.push(loadavg()[0])
  assert.deepEqual(reader.errors,[])
  assert.deepEqual(reader.requests,[])
  await reader.stop()
  assert.equal((await readingBuild(asar)).sha256,sha256,'测量期间构建发生变化')
  await mkdir('test-results',{recursive:true})
  const file=join(await mkdtemp(resolve('test-results/revisions-')),observe?'observers.json':'revisions.json')
  await writeFile(file,JSON.stringify({meta,rows,checks:observe?checks:undefined},null,2)+'\n')
  console.log('原始记录保存在',file)
  console.log('保留当前段落',rows.filter(row=>row.same).length,'/',runs,'次')
  for(const key of ['prompt',...Object.keys(rows[0].cpuMs)]) {
    const {median,p95}=metric(rows.map(row=>key==='prompt'?row.prompt:row.cpuMs[key]))
    console.log(key,'中位数 / P95（毫秒）',median,'/',p95)
  }
} finally {await reader.cleanup()}
