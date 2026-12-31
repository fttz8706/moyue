// Independent of the R02 acceptance run. Visit distinct documents for the
// first time, revisit each after two other tabs, then scroll one of them.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {copyFile,readFile,writeFile} from 'node:fs/promises'
import {arch,cpus,loadavg,platform,release} from 'node:os'
import {join} from 'node:path'
import {fixture} from '../tests/editor-fixture.mjs'
import {metric} from './reading-report.mjs'

const count=Number(process.env.RUNS||6)
assert.ok(Number.isInteger(count) && count>=3 && count%3===0,'Use complete groups of three documents')
const reader=await fixture('reading-cycle')
const {root}=reader
function documentOf(id) {
  const lines=['# 河岸调查 '+id,'![江面](venue.webp)']
  for(let i=0;i<2200;i++) {
    if(i%20===0) lines.push('## 河段 '+i)
    const sentence='从石桥出发，沿栈道向西走。两岸树木成荫，沿途设有座椅和饮水点。'
    const note=i%7===0?' Q3 开放 18 个服务点，预算 ¥80,000。':''
    const mark=id%2 && i%17===0?' **注意积水**。':''
    lines.push('记录 '+id+'-'+i+'。'+sentence.repeat(2+(i+id)%5)+note+mark)
  }
  return lines.join('\n\n')
}

try {
  const files=[]
  await copyFile('src/mountains.webp',join(root,'venue.webp'))
  for(let id=0;id<=count;id++) {
    const path=join(root,'步道-'+id+'.md')
    const text=documentOf(id)
    await writeFile(path,text)
    files.push({path,bytes:Buffer.byteLength(text),units:text.length})
  }
  const asar=process.env.TEST_ASAR
  const result={utc:new Date().toISOString(),system:[platform(),arch(),release(),cpus().length],
    asarSha256:asar?.endsWith('.asar')?createHash('sha256').update(await readFile(asar)).digest('hex'):undefined,
    load1m:[loadavg()[0]],visits:[]}
  await reader.launch()
  const {p}=reader
  await p.emulateMedia({reducedMotion:'reduce'})
  await reader.resize(1220,860)
  result.browser=await p.evaluate(()=>({agent:navigator.userAgent,window:[innerWidth,innerHeight],scale:devicePixelRatio}))
  const client=await p.context().newCDPSession(p)
  await client.send('Performance.enable',{timeDomain:'threadTicks'})
  const metrics=async()=>Object.fromEntries((await client.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]))
  async function memory() {
    await client.send('HeapProfiler.collectGarbage')
    return {...await client.send('Memory.getDOMCounters'),jsBytes:(await metrics()).JSHeapUsedSize}
  }
  async function cpu(start) {
    const end=await metrics()
    return Object.fromEntries(['ThreadTime','LayoutDuration','RecalcStyleDuration']
      .map(name=>[name,+(1000*(end[name]-start[name])).toFixed(2)]))
  }
  async function visit(id,kind) {
    const {path,bytes,units}=files[id]
    const before=await metrics()
    const start=performance.now()
    await reader.open(path)
    await reader.wait(path=>document.querySelector('#filename').title===path &&
      document.querySelector('main article:not([aria-hidden]) img')?.naturalHeight>0,path)
    const page=await p.evaluate(async()=>{
      await document.fonts.ready
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))
      const main=document.querySelector('main')
      const article=main.querySelector('article:not([aria-hidden])')
      return {title:article.querySelector('h1').textContent,height:main.scrollHeight,articles:main.children.length}
    })
    const ms=+(performance.now()-start).toFixed(2)
    const cpuMs=await cpu(before)
    assert.equal(page.title,'河岸调查 '+id)
    assert.equal(page.articles,1)
    assert.ok(page.height>100000)
    if(kind==='return') assert.equal(page.height,result.visits.find(row=>row.id===id).height)
    if(kind) result.visits.push({id,kind,bytes,units,ms,cpuMs,height:page.height})
  }
  await visit(0)
  result.warm=await memory()
  for(let first=1;first<count;first+=3)
    for(const kind of ['first','return'])
      for(let i=0;i<3;i++) await visit(first+i,kind)
  result.after=await memory()
  for(const kind of ['first','return']) {
    const rows=result.visits.filter(row=>row.kind===kind)
    console.log(kind,'median (ms)',metric(rows.map(row=>row.ms)).median,'renderer CPU',metric(rows.map(row=>row.cpuMs.ThreadTime)).median)
  }
  const before=await metrics()
  result.scroll=await p.evaluate(async()=>{
    const main=document.querySelector('main')
    const height=main.scrollHeight,frames=[]
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
    let last=await frame()
    for(let i=1;i<=120;i++) {
      main.scrollTop=64*i
      const now=await frame()
      if(main.scrollHeight!==height || Math.abs(main.scrollTop-64*i)>1) throw new Error('Unexpected scroll movement')
      frames.push(+(now-last).toFixed(2))
      last=now
    }
    return {pxPerFrame:64,frames}
  })
  result.scroll.cpuMs=await cpu(before)
  result.load1m.push(loadavg()[0])
  console.log('scroll',metric(result.scroll.frames).median,metric(result.scroll.frames).p95,result.scroll.cpuMs)
  console.log('after GC',result.warm,result.after)
  assert.deepEqual(reader.errors,[])
  assert.deepEqual(reader.requests,[])
  if(process.env.METRICS) await writeFile(process.env.METRICS,JSON.stringify(result,null,2)+'\n')
  await reader.stop()
} finally {await reader.cleanup()}
