// Diagnostic only. Pair a real 50 KiB open with the same IPC, readiness
// check and two-frame wait on the already visible file. Never subtract
// control samples from the R02 acceptance timings.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {arch,cpus,loadavg,platform,release} from 'node:os'
import {join,resolve} from 'node:path'
import {fixture} from '../tests/editor-fixture.mjs'
import {documentOf,readingBuild} from './reading-input.mjs'
import {metric} from './reading-report.mjs'

assert.equal(process.argv.length,3,'请提供一份 .app 或 .asar 路径')
const {asar,sha256}=await readingBuild(process.argv[2])
process.env.TEST_ASAR=asar
const data=documentOf(51200),runs=30,warmup=3
const reader=await fixture('reading-latency')
try {
  const paths=[0,1,2].map(i=>join(reader.root,'51200-'+i+'.md'))
  for(const path of paths) await writeFile(path,data)
  const meta={utc:new Date().toISOString(),platform:[platform(),release(),arch(),cpus().length],
    build:sha256,load:[loadavg()[0]],file:createHash('sha256').update(data).digest('hex'),runs,warmup}
  await reader.launch()
  const {app,p}=reader
  await p.emulateMedia({reducedMotion:'reduce'})
  await reader.resize(1220,860)
  meta.browser=await p.evaluate(()=>({window:[innerWidth,innerHeight],scale:devicePixelRatio,agent:navigator.userAgent}))
  const rows=[]
  let visible
  async function record(i,open) {
    const path=open?paths[i%paths.length]:visible
    if(open) assert.notEqual(path,visible)
    const start=performance.now()
    if(open) await reader.open(path)
    else await app.evaluate(({app},path)=>{
      if(app.emit('moyue-latency-control',{preventDefault(){}},path)) throw new Error('Unexpected event handler')
    },path)
    const sent=performance.now()
    await p.waitForFunction(path=>document.querySelector('#filename')?.title===path &&
      document.querySelector('main').scrollHeight>innerHeight,path)
    const ready=performance.now()
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
    const end=performance.now()
    if(i>=warmup) rows.push({i:i-warmup,kind:open?'open':'idle',total:+(end-start).toFixed(3),
      event:+(sent-start).toFixed(3),ready:+(ready-sent).toFixed(3),frames:+(end-ready).toFixed(3)})
    visible=path
  }
  for(let i=0;i<runs+warmup;i++) {
    // The very first pair must open a file before the control can run.
    await record(i,i%2===0)
    await record(i,i%2!==0)
    if(i===0) assert.equal(await p.evaluate(()=>performance.getEntriesByName('reading:start').length),0,
      '请使用未开启分段计时的生产构建')
  }
  meta.load.push(loadavg()[0])
  assert.deepEqual(reader.errors,[])
  assert.deepEqual(reader.requests,[])
  await reader.stop()
  assert.equal((await readingBuild(asar)).sha256,sha256,'测量期间构建发生变化')
  await mkdir('test-results',{recursive:true})
  const file=join(await mkdtemp(resolve('test-results/latency-')),'latency.json')
  await writeFile(file,JSON.stringify({meta,rows},null,2)+'\n')
  console.log('原始分段记录保存在',file)
  console.log('分段诊断（中位数 / P95，毫秒），单独保留空操作和打开耗时')
  for(const [kind,name] of [['idle','空操作'],['open','打开']]) {
    const group=rows.filter(r=>r.kind===kind)
    for(const [key,label] of Object.entries({total:'全程',event:'发出事件',ready:'正文就绪',frames:'等待两帧'})) {
      const {median,p95}=metric(group.map(r=>r[key]))
      console.log(name,label,median,'/',p95)
    }
  }
} finally {await reader.cleanup()}
