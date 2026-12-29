// Reproducible warm opens. Includes IPC, layout and two animation frames.
// The tiny local image keeps long pages out of the two-layout cache.
import {fixture} from '../tests/editor-fixture.mjs'
import {writeFile,copyFile} from 'node:fs/promises'
import {join} from 'node:path'
import {performance} from 'node:perf_hooks'
import assert from 'node:assert/strict'

const runs=Number(process.env.RUNS||30)
assert.ok(Number.isInteger(runs) && runs>0)
const reader=await fixture('reading-bench')
const {root}=reader
function documentOf(size) {
  const lines=['# 市集方案\n\n']
  if(size>100000) lines.push('![场地](venue.webp)\n\n')
  let bytes=Buffer.byteLength(lines.join(''))
  for(let i=1;bytes<size;i++) {
    const part=(i%9===1?'## 章节 '+i+'\n\n':'')+'第 '+i+' 段。'+
      '现场分为手作、餐饮和展陈三个区域，预算包含交通、安保和雨天备用场地。'.repeat(4)+'\n\n'
    if(bytes+Buffer.byteLength(part)>size)break
    bytes+=Buffer.byteLength(part)
    lines.push(part)
  }
  return lines.join('')+'。'.repeat(Math.floor((size-bytes)/3))+' '.repeat((size-bytes)%3)
}
const metric=list=>{
  const ordered=[...list].sort((a,b)=>a-b)
  return {median:Math.round((ordered[Math.floor(list.length/2)]+ordered[Math.ceil(list.length/2)-1])/2),p95:Math.round(ordered[Math.ceil(.95*list.length)-1]),ms:list.map(Math.round)}
}
try {
  await copyFile('src/mountains.webp',join(root,'venue.webp'))
  const details={}
  const start=performance.now()
  await reader.launch()
  details.startMs=Math.round(performance.now()-start)
  const p=reader.p
  await p.emulateMedia({reducedMotion:'reduce'})
  await reader.resize(1220,860)
  for (const size of [50*1024,1024*1024]) {
    const paths=[0,1,2].map(i=>join(root,size+'-'+i+'.md'))
    const body=documentOf(size)
    for(const path of paths) await writeFile(path,body)
    const times=[]
    for(let i=0;i<runs+3;i++){
      const path=paths[i%3]
      const t=performance.now()
      await reader.open(path)
      await p.waitForFunction(path=>document.querySelector('#filename')?.title===path && document.querySelector('main').scrollHeight>innerHeight,path)
      await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
      if(i>=3) times.push(performance.now()-t)
    }
    details[size]=metric(times)
    console.log(size,details[size])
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
  if(process.env.METRICS) await writeFile(process.env.METRICS,JSON.stringify(details,null,2)+'\n')
  await reader.stop()
} finally {await reader.cleanup()}
