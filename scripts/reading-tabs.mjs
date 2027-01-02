// Diagnostic only. Vary the number of open text documents independently of
// the R02 acceptance run. Mark the article itself without keeping it alive.
import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {loadavg,platform,arch,cpus} from 'node:os'
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {performance} from 'node:perf_hooks'
import {fixture} from '../tests/editor-fixture.mjs'
import {documentOf,readingBuild} from './reading-input.mjs'
import {metric} from './reading-report.mjs'

assert.equal(process.argv.length,3,'请提供一份 .app 或 .asar 路径')
const {asar,sha256}=await readingBuild(process.argv[2])
process.env.TEST_ASAR=asar
const runs=30,warmup=6,size=51200
const reader=await fixture('reading-tabs')
const meta={utc:new Date().toISOString(),sha256,system:[platform(),arch(),cpus().length],runs,warmup,size,files:[]}
const batches=[]
try {
  const names=['周末活动','山路笔记','公园记录']
  const paths=names.map((_,i)=>join(reader.root,'笔记'+i+'.md'))
  for(const [i,path] of paths.entries()) {
    const body=documentOf(size).replace('市集方案',names[i])
    assert.equal(Buffer.byteLength(body),size)
    meta.files.push(createHash('sha256').update(body).digest('hex'))
    await writeFile(path,body)
  }
  await reader.launch()
  const {p}=reader
  await p.emulateMedia({reducedMotion:'reduce'})
  await reader.resize(1220,860)
  meta.browser=await p.evaluate(()=>[navigator.userAgent,innerWidth,innerHeight,devicePixelRatio])
  const session=await p.context().newCDPSession(p)
  await session.send('Performance.enable',{timeDomain:'threadTicks'})
  const perf=async()=>Object.fromEntries((await session.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]))
  let last,height
  for(const count of [2,3,3,2]) {
    const rows=[],load=[loadavg()[0]]
    for(let i=0;i<runs+warmup;i++) {
      const idx=i%count,path=paths[idx]
      assert.notEqual(last,path)
      const before=i<warmup?null:await perf()
      const start=performance.now()
      await reader.open(path)
      await reader.wait(path=>document.querySelector('#filename')?.title===path &&
        document.querySelector('main').scrollHeight>innerHeight,path)
      const state=await p.evaluate(async index=>{
        await document.fonts.ready
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
        const main=document.querySelector('main')
        const active=main.querySelector('article:not([aria-hidden])')
        const reused=active.probeId===index
        active.probeId=index
        return {height:main.scrollHeight,visible:main.querySelectorAll('article:not([aria-hidden])').length,
          title:active.querySelector('h1').textContent,retained:main.children.length-1,reused}
      },idx)
      const ms=+(performance.now()-start).toFixed(3)
      height??=state.height
      assert.equal(state.height,height)
      assert.equal(state.visible,1)
      assert.equal(state.title,names[idx])
      if(before) {
        const after=await perf()
        const cpu=Object.fromEntries(['ThreadTime','LayoutDuration','RecalcStyleDuration']
          .map(k=>[k,+(1000*(after[k]-before[k])).toFixed(3)]))
        rows.push({idx,ms,cpu,reused:state.reused,retained:state.retained})
      }
      last=path
    }
    await session.send('HeapProfiler.collectGarbage')
    const after={...await session.send('Memory.getDOMCounters'),jsBytes:(await perf()).JSHeapUsedSize}
    load.push(loadavg()[0])
    batches.push({count,load,rows,after,height})
    console.log(count+' 篇轮换，复用正文',rows.filter(r=>r.reused).length,'/',runs,'次')
    for(const key of ['ms','ThreadTime','LayoutDuration','RecalcStyleDuration']) {
      const {median,p95}=metric(rows.map(row=>key==='ms'?row.ms:row.cpu[key]))
      console.log(key==='ms'?'打开全程':key,'中位数 / P95（毫秒）',median,'/',p95)
    }
  }
  await session.detach()
  assert.deepEqual(reader.errors,[])
  assert.deepEqual(reader.requests,[])
  await reader.stop()
  assert.equal((await readingBuild(asar)).sha256,sha256,'测量期间构建发生变化')
  await mkdir('test-results',{recursive:true})
  const file=join(await mkdtemp(resolve('test-results/tabs-')),'tabs.json')
  await writeFile(file,JSON.stringify({meta,batches},null,2)+'\n')
  console.log('原始记录保存在',file)
} finally {await reader.cleanup()}
