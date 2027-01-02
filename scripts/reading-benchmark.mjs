// Reproducible warm opens. Includes IPC, layout and two animation frames.
// The tiny local image keeps long pages out of the two-layout cache.
import {documentOf} from './reading-input.mjs'
import {metric} from './reading-report.mjs'
import {fixture} from '../tests/editor-fixture.mjs'
import {writeFile,copyFile,readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {performance} from 'node:perf_hooks'
import {cpus,platform,arch,release,loadavg} from 'node:os'
import assert from 'node:assert/strict'

const runs=Number(process.env.RUNS||30)
const profile=process.env.VITE_READING_PROFILE==='1'
const resume=profile && process.env.PROFILE_RESUME==='1'
assert.ok(Number.isInteger(runs) && runs>0)
const reader=await fixture('reading-bench')
const {root}=reader
// Optional diagnostics for a busy host. Thread time excludes time waiting
// to run and does not include the main process, IPC or other renderer threads.
async function cpuSampler(p) {
  const session=await p.context().newCDPSession(p)
  await session.send('Performance.enable',{timeDomain:'threadTicks'})
  return async()=>{
    const {metrics}=await session.send('Performance.getMetrics')
    return Object.fromEntries(metrics.map(({name,value})=>[name,value]))
  }
}
// A parked article skips Markdown and sanitization. Require proof that the
// same article previously displayed this exact path before accepting fewer
// marks. Probe only in diagnostic builds and outside the measured interval.
async function renderSteps(p,path) {
  const {marks,reused}=await p.evaluate(path=>{
    const article=document.querySelector('main article:not([aria-hidden])')
    const reused=article.profilePath===path
    article.profilePath=path
    const marks=performance.getEntriesByType('mark')
      .filter(m=>m.name.startsWith('reading:')).map(m=>[m.name.slice(8),m.startTime])
    return {marks,reused}
  },path)
  const parsed=reused?[]:['start','markdown','sanitize','blocks']
  assert.deepEqual(marks.map(([name])=>name),[...parsed,'prepare','layout','restore','navigation'],
    'Build the candidate with VITE_READING_PROFILE=1 and check the rendering steps')
  return {marks,reused}
}
try {
  await copyFile('src/mountains.webp',join(root,'venue.webp'))
  const details={id:process.env.READING_RUN,load1m:[loadavg()[0]]}
  const start=performance.now()
  await reader.launch()
  details.startMs=Math.round(performance.now()-start)
  const cpu=cpus()
  details.environment={utc:new Date().toISOString(),os:platform(),release:release(),arch:arch(),
    cpu:cpu[0]?.model,cores:cpu.length,node:process.versions.node,runs,warmup:3,
    experiment:process.env.READING_EXPERIMENT,
    ...await reader.app.evaluate(({app})=>({app:app.getVersion(),electron:process.versions.electron,
      systemVersion:process.getSystemVersion?.()}))}
  if(profile) details.environment.profile=resume?'resume':'top'
  const p=reader.p
  await p.emulateMedia({reducedMotion:'reduce'})
  await reader.resize(1220,860)
  Object.assign(details.environment,await p.evaluate(()=>({window:[innerWidth,innerHeight],scale:devicePixelRatio,
    reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches})))
  const sampleCPU=process.env.PROFILE_CPU==='1'?await cpuSampler(p):undefined
  if(sampleCPU) details.environment.timeDomain='threadTicks'
  for (const size of [50*1024,1024*1024]) {
    const paths=[0,1,2].map(i=>join(root,size+'-'+i+'.md'))
    const body=documentOf(size)
    for(const path of paths) await writeFile(path,body)
    const times=[],steps={},reusedLayouts=[],cpuMs={ThreadTime:[],LayoutDuration:[],RecalcStyleDuration:[]}
    for(let i=0;i<runs+3;i++){
      const path=paths[i%3]
      if(profile) await p.evaluate(()=>performance.clearMarks())
      const before=sampleCPU && i>=3?await sampleCPU():undefined
      const t=performance.now()
      await reader.open(path)
      await p.waitForFunction(path=>document.querySelector('#filename')?.title===path && document.querySelector('main').scrollHeight>innerHeight,path)
      await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
      if(i<3) {
        if(profile) await renderSteps(p,path)
        if(i===0 && !profile)
          assert.equal(await p.evaluate(()=>performance.getEntriesByName('reading:start').length),0,
            'Use a normal production build for comparisons')
        // A fresh open at the top does not need a text index. In a separate
        // diagnostic run, give each document a real saved paragraph first.
        if(resume) {
          await p.evaluate(()=>{
            const main=document.querySelector('main')
            main.scrollTop=(main.scrollHeight-main.clientHeight)/2
          })
          await p.waitForFunction(path=>JSON.parse(localStorage.getItem('moyue.places')||'{}')[path]?.anchor,path)
        }
        continue
      }
      times.push(performance.now()-t)
      if(before) {
        const after=await sampleCPU()
        for(const name of Object.keys(cpuMs)) {
          const value=after[name]-before[name]
          assert.ok(Number.isFinite(value) && value>=0,'Missing CPU counter '+name)
          cpuMs[name].push(+(1000*value).toFixed(1))
        }
      }
      if(profile) {
        if(resume) assert.ok(await p.evaluate(()=>{
          const main=document.querySelector('main')
          return Math.abs(main.scrollTop/(main.scrollHeight-main.clientHeight)-.5)<.02
        }),'The saved reading position was not restored')
        const {marks,reused}=await renderSteps(p,path)
        if(reused) reusedLayouts.push(times.length)
        for(let j=1;j<marks.length;j++) {
          const [name,time]=marks[j]
          ;(steps[name]??=[]).push(+(time-marks[j-1][1]).toFixed(1))
        }
      }
    }
    details[size]=metric(times)
    console.log(size,details[size])
    if(sampleCPU) {
      details[size].cpuMs=cpuMs
      console.log('renderer thread (ms)',metric(cpuMs.ThreadTime))
    }
    if(profile) {
      details[size].steps=steps
      details[size].reusedLayouts=reusedLayouts
      console.log('reused layouts (sample numbers)',reusedLayouts)
      console.log('steps (ms)',steps)
    }
    if(size===50*1024 && await p.locator('#changes').count() && process.env.SKIP_UPDATES!=='1') {
      // Wait for each independent change before writing the next one. Count
      // from completed disk write through quiet period and visible feedback.
      const updates=[]
      const path=paths[(runs+2)%3]
      for(let i=1;i<=runs;i++) {
        const title='市集方案 '+i
        await writeFile(path,body.replace('市集方案',title))
        const t=performance.now()
        await p.waitForFunction(title=>
          document.querySelector('main article:not([aria-hidden]) h1')?.textContent===title &&
          !!document.querySelector('#changes .change-entry')?.offsetWidth,title)
        updates.push(performance.now()-t)
      }
      details.refresh=metric(updates)
      console.log('refresh',details.refresh)
    }
  }
  assert.deepEqual(reader.errors,[])
  details.load1m.push(loadavg()[0])
  const asar=process.env.TEST_ASAR
  if(asar?.endsWith('.asar')) details.asarSha256=createHash('sha256').update(await readFile(asar)).digest('hex')
  if(process.env.METRICS) await writeFile(process.env.METRICS,JSON.stringify(details,null,2)+'\n')
  await reader.stop()
} finally {await reader.cleanup()}
