// A repeated Finder open can leave both the file name and the current DOM
// unchanged. Observe draw's word-count assignment before waiting for paint.
// Keep these samples separate from R02, which rotates three different files.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {copyFile,mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {arch,cpus,loadavg,platform,release} from 'node:os'
import {join,resolve} from 'node:path'
import {fixture} from '../tests/editor-fixture.mjs'
import {documentOf,readingBuild} from './reading-input.mjs'
import {metric} from './reading-report.mjs'

const images=process.argv.length===4 && process.argv[3]==='--images'
assert.ok(process.argv.length===3 || images,'请提供一份 .app 或 .asar 路径。测图文时在路径后加 --images')
const {asar,sha256}=await readingBuild(process.argv[2])
process.env.TEST_ASAR=asar
const data=documentOf(images?1024*1024:51200),runs=30,warmup=3
const reader=await fixture('reading-active')
try {
  const path=join(reader.root,'同页复查.md')
  await writeFile(path,data)
  const meta={utc:new Date().toISOString(),platform:[platform(),release(),arch(),cpus().length],
    build:sha256,load:[loadavg()[0]],file:createHash('sha256').update(data).digest('hex'),runs,warmup}
  if(images) {
    const photo=join(reader.root,'venue.webp')
    await copyFile('src/mountains.webp',photo)
    meta.image=createHash('sha256').update(await readFile(photo)).digest('hex')
  }
  await reader.launch()
  const {p}=reader
  await p.emulateMedia({reducedMotion:'reduce'})
  await reader.resize(1220,860)
  await reader.open(path)
  await reader.wait(path=>document.querySelector('#filename')?.title===path &&
    document.querySelector('main').scrollHeight>innerHeight,path)
  // A word-count mutation alone doesn't guarantee that this read has
  // finished. Require a different local blob and wait for decoded pixels.
  async function waitForPhoto() {
    await reader.wait(()=>{
      const img=document.querySelector('main article:not([aria-hidden]) img')
      return img?.src.startsWith('blob:') && img.src!==window.lastPhoto && img.naturalWidth>0
    })
    await p.evaluate(async()=>{
      const img=document.querySelector('main article:not([aria-hidden]) img')
      await img.decode()
      window.lastPhoto=img.src
    })
  }
  if(images) await waitForPhoto()
  meta.browser=await p.evaluate(async()=>{
    await document.fonts.ready
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))
    const current=()=>document.querySelector('main article:not([aria-hidden])')
    let previous=current()
    window.draws=0
    new MutationObserver(()=>{window.draws++}).observe(document.querySelector('#count'),{childList:true})
    window.checkPage=()=>{
      const same=previous===current()
      previous=current()
      return {same,title:previous.querySelector('h1').textContent,articles:document.querySelectorAll('main article').length,
        height:document.querySelector('main').scrollHeight}
    }
    return {window:[innerWidth,innerHeight],scale:devicePixelRatio,agent:navigator.userAgent}
  })
  const client=await p.context().newCDPSession(p)
  await client.send('Performance.enable',{timeDomain:'threadTicks'})
  const cpu=async()=>Object.fromEntries((await client.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]))
  const opens=[]
  for(let n=1;n<=runs+warmup;n++) {
    const before=await cpu()
    const start=performance.now()
    await reader.open(path)
    await reader.wait(n=>window.draws>=n,n)
    if(images) await waitForPhoto()
    const page=await p.evaluate(async()=>{
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))
      return {...window.checkPage(),draws:window.draws}
    })
    const ms=+(performance.now()-start).toFixed(3)
    const after=await cpu()
    const cpuMs=Object.fromEntries(['ThreadTime','LayoutDuration','RecalcStyleDuration']
      .map(name=>[name,+(1000*(after[name]-before[name])).toFixed(3)]))
    assert.ok(cpuMs.ThreadTime>0)
    assert.equal(page.draws,n)
    assert.equal(page.title,'市集方案')
    assert.equal(page.articles,1)
    if(n===1) {
      assert.equal(await p.evaluate(()=>performance.getEntriesByName('reading:start').length),0,
        '请使用未开启分段计时的生产构建')
      meta.height=page.height
    }
    assert.equal(page.height,meta.height)
    if(n>warmup) opens.push({n:n-warmup,ms,cpuMs,reused:page.same})
  }
  await client.detach()
  meta.load.push(loadavg()[0])
  const saves=images?undefined:await measureSaves(p,path)
  meta.load.push(loadavg()[0])
  assert.deepEqual(reader.errors,[])
  assert.deepEqual(reader.requests,[])
  await reader.stop()
  assert.equal((await readingBuild(asar)).sha256,sha256,'测量期间构建发生变化')
  await mkdir('test-results',{recursive:true})
  const file=join(await mkdtemp(resolve('test-results/active-')),'active.json')
  await writeFile(file,JSON.stringify({meta,opens,saves},null,2)+'\n')
  console.log('原始记录保存在',file)
  console.log('复用当前正文',opens.filter(row=>row.reused).length,'/',runs,'次')
  for(const [name,values] of [['全程',opens.map(row=>row.ms)],['渲染线程 CPU',opens.map(row=>row.cpuMs.ThreadTime)]]) {
    const {median,p95}=metric(values)
    console.log(name,'中位数 / P95（毫秒）',median,'/',p95)
  }
  if(saves) {
    console.log('保存到更新提示的分段计时（毫秒）')
    for(const key of ['detect','quiet','readAndDraw','visibility','driver','total']) {
      const {median,p95}=metric(saves.map(row=>row[key]))
      console.log(key,'中位数 / P95',median,'/',p95)
    }
  }
} finally {await reader.cleanup()}

// Only reload.ts schedules an 800 ms quiet period during this exercise.
// Observe when it starts and fires, without changing its delay. Use wall
// time for the intervals that span the test driver and the renderer.
async function measureSaves(p,path) {
  await p.evaluate(()=>{
    const timers=[]
    const schedule=window.setTimeout
    window.setTimeout=function(callback,delay,...args) {
      if(delay!==800 || typeof callback!=='function') return schedule.call(this,callback,delay,...args)
      const timer={scheduled:Date.now()}
      timers.push(timer)
      return schedule.call(this,function(...values){
        timer.fired=Date.now()
        return callback.apply(this,values)
      },delay,...args)
    }
    new MutationObserver(()=>{
      window.updated={dom:Date.now(),timers:timers.splice(0)}
    }).observe(document.querySelector('#count'),{childList:true})
  })
  const saves=[]
  for(let n=1;n<=runs;n++) {
    const title='市集方案 '+n
    await writeFile(path,data.replace('市集方案',title))
    const start=Date.now()
    const handle=await p.waitForFunction(title=>{
      if(document.querySelector('main article:not([aria-hidden]) h1')?.textContent===title &&
         document.querySelector('#changes .change-entry')?.offsetWidth)
        return {...window.updated,visible:Date.now()}
    },title)
    const end=Date.now()
    const {timers,dom,visible}=await handle.jsonValue()
    await handle.dispose()
    const active=timers.filter(timer=>timer.fired)
    assert.ok(active.length,'未观察到自动更新的静默期，请核对构建和计时器')
    const {scheduled,fired}=active.at(-1)
    assert.ok(scheduled<fired && fired<=dom && dom<=visible)
    saves.push({n,scheduledTimers:timers.length,firedTimers:active.length,
      detect:scheduled-start,quiet:fired-scheduled,readAndDraw:dom-fired,visibility:visible-dom,
      driver:end-visible,total:end-start})
  }
  return saves
}
