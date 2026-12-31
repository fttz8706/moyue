import {test} from 'node:test'
import {createHash} from 'node:crypto'
import {mkdir,mkdtemp,writeFile,realpath,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {comparisonInputs} from '../scripts/compare-reading.mjs'
import {documentOf} from '../scripts/reading-input.mjs'
import assert from 'node:assert/strict'
import {metric,summarize,order,markdown} from '../scripts/reading-report.mjs'

test('paired diagnostics and normal runs keep the original R02 sample bytes',()=>{
  for(const [size,sha256] of [
    [51200,'e61e3464184a4095f10e34a5aaafa4cc923c4d6d98084e7135ff44ea14004746'],
    [1048576,'9f5a2976cbd916fdc84c80b7831f348b06f41d805640e0001ab8430d4e3e1ec3']
  ]) {
    const text=documentOf(size)
    assert.equal(Buffer.byteLength(text),size)
    assert.equal(createHash('sha256').update(text).digest('hex'),sha256)
  }
})

// Deliberately synthetic boundaries. Real runs are kept under benchmarks/.
const series=n=>metric(Array(30).fill(n))
function fixtures() {
  return Object.fromEntries(order.map((id,i)=>{
    const base=id.startsWith('main')
    return [id,{id,startMs:500,load1m:[1,2],asarSha256:(base?'a':'b').repeat(64),
      environment:{os:'linux',release:'test',cores:1,arch:'x64',app:'test',node:'test',electron:'test',cpu:'test',
        experiment:'example',utc:new Date(10000+i*1000).toISOString(),runs:30,warmup:3,window:[1220,860],scale:1,reducedMotion:true},
      51200:series(400),1048576:series(base?1000:1100),...base?{}:{refresh:series(2000)}}]
  }))
}
test('nearest-rank P95, even median and inclusive targets, Linux remains diagnostic',()=>{
  const times=metric(Array.from({length:30},(_,i)=>i+1))
  assert.equal(times.median,15.5)
  assert.equal(times.p95,29)
  const result=summarize(fixtures())
  assert.equal(result.withinLimits,true)
  assert.match(markdown(result),/仍待 Mac 验收/)
})
test('an overrun stays visible in the individual round even if it rounds down for display',()=>{
  const data=fixtures()
  data['candidate-a'][1048576]=series(1100.001)
  data['candidate-a'][51200]=series(400.001)
  data['candidate-b'].refresh=series(2000.001)
  const result=summarize(data)
  assert.equal(result.withinLimits,false)
  assert.deepEqual(result.rounds.map(row=>row.missed),[['1 MiB 中位数','1 MiB P95','50 KiB P95'],['更新 P95']])
})
test('reject incomplete, mixed, misordered, instrumented or contradictory reports',()=>{
  for(const change of [
    data=>delete data['candidate-a'],(d,r)=>delete r.refresh,(d,r)=>r[51200].ms.pop(),(d,r)=>r[51200].ms[0]=0,
    (d,r)=>r.environment.cpu='another host',(d,r)=>r.environment.profile='top',(d,r)=>r.environment.runs=29,
    (d,r)=>r.environment.experiment='another session',(d,r)=>r.environment.window=[800,600],
    (d,r)=>r.environment.utc=d['main-a'].environment.utc,(d,r)=>r.id='main-a',(d,r)=>r.asarSha256='invalid',
    (d,r)=>r.asarSha256='c'.repeat(64),d=>order.forEach(id=>d[id].asarSha256='a'.repeat(64)),
    (d,r)=>r[1048576].p95-=100,(d,r)=>r[1048576].ms[20]=NaN
  ]) {
    const data=fixtures()
    change(data,data['candidate-b'])
    assert.throws(()=>summarize(data),assert.AssertionError,String(change))
  }
})

test('compare Mac applications and extracted ASARs by content before timing',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'moyue-builds-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const app=join(dir,'当前 预览.app'),resources=join(app,'Contents','Resources')
  const asar=join(resources,'app.asar'),other=join(dir,'基线.asar')
  await mkdir(resources,{recursive:true})
  await writeFile(asar,'one')
  await writeFile(other,'two')
  const builds=await comparisonInputs([other,app+'/'])
  assert.deepEqual(builds.map(b=>b.asar),await Promise.all([realpath(other),realpath(asar)]))
  assert.deepEqual(await comparisonInputs([other,asar]),builds)
  assert.notEqual(builds[0].sha256,builds[1].sha256)
  await assert.rejects(comparisonInputs([app,asar]),/内容相同/)
  await writeFile(other,'one')
  await assert.rejects(comparisonInputs([other,app]),/内容相同/)
  await assert.rejects(comparisonInputs([dir,app]),/需要/)
  await assert.rejects(comparisonInputs([app]),/请提供/)
})
