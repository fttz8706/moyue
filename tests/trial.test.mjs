import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {changes,checks,deviceSummary,encode,encodeDevice,mergeDevice,hazards,outcome,parse,people,summarize,tasks} from '../trials/protocol.mjs'
import {samples} from '../trials/samples.mjs'
import {prepareTrial} from '../scripts/prepare-trial.mjs'

test('3/3/2 groups, both tool orders and samples balanced, no invented observations',()=>{
  assert.deepEqual(Object.values(Object.groupBy(people,p=>p.group)).map(p=>p.length),[3,3,2])
  for(const person of people) {
    assert.notEqual(person.rounds[0].sample,person.rounds[1].sample)
    assert.notEqual(person.rounds[0].tool,person.rounds[1].tool)
  }
  for(const order of ['MA','MB','FA','FB']) assert.equal(people.filter(({rounds:[r]})=>r.tool+r.sample===order).length,2)
  assert.equal(people.filter(p=>p.widths[0]===720).length,4)
  assert.deepEqual(summarize({}).finished,[])
  assert.equal(summarize({}).trial,'尚未完成八人试读')
})
test('independent completion, critical misses and safety incidents take precedence over counts',()=>{
  // Synthetic cases exist only within this test and are never exported.
  const data={}
  for(const {id,rounds} of people) {
    data[id+'.consent']='同意'
    for(const {tool} of rounds) {
      const name=id+'.'+tool+'.'
      for(const [task] of tasks) {
        data[name+task]=outcome[0]
        data[name+task+'Issue']='无'
      }
      for(const [issue] of hazards) data[name+issue]='无'
      for(const [change] of changes) data[name+change]='已找到'
      data[name+'seconds']='15.5'
      data[name+'errors']='0'
    }
  }
  assert.match(summarize(data).trial,/达到试读目标，待复核/)
  data['P01.M.budget']=outcome[1]
  assert.equal(summarize(data).counts.M[0],7)
  data['P02.M.budget']=outcome[2]
  assert.equal(summarize(data).trial,'未达到试读目标')
  data['P02.M.budget']=outcome[0]
  for(const name of ['money','deleted']) {
    data['P01.M.'+name]='漏报'
    assert.equal(summarize(data).counts.M[3],7)
    assert.equal(summarize(data).trial,'未达到试读目标')
    assert.equal(summarize(data).times.M.length,7)
    data['P01.M.'+name]='已找到'
  }
  for(const [issue] of hazards) {
    data['P08.M.'+issue]='有'
    assert.match(summarize(data).trial,/暂停试读/)
    data['P08.M.'+issue]='无'
  }
  delete data['P08.F.errors']
  assert.equal(summarize(data).finished.length,7)
  assert.equal(summarize(data).trial,'尚未完成八人试读')
})
test('only matched, consented observations count, imports are strictly limited to known values',()=>{
  const valid={'P01.consent':'同意','P01.M.budget':'独立完成','arm64.system':'15.3','arm64.digest':'0123abcde456'}
  assert.deepEqual(parse(encode(valid)),valid)
  assert.equal(summarize(valid).counts.M[0],0)
  for(const invalid of [{'P01.M.budget':'独立完成'}, {...valid,'P01.name':'name'}, {...valid,'P01.M.seconds':'-10'},
    {...valid,'P01.M.back':'<script>'},{...valid,'P01.M.errors':5},{'x64.build':'path/to/private/doc'},
    {...valid,'P01.800.comfort':'6'},{...valid,'P09.consent':'同意'}]) assert.throws(()=>encode(invalid))
  assert.throws(()=>parse('{"version":1,"values":{"__proto__":{}}}'))
  assert.throws(()=>parse('{"version":1,"values":{},"extra":1}'))
  assert.throws(()=>parse('{"version":2,"values":{}}'))
  for(const w of [720,800]) {
    for(const [field,value] of Object.entries({wrap:'顺畅',answer:'17',time:'42',return:'一次回到原句',comfort:'4'})) {
      valid['P01.'+w+'.'+field]=value
    }
    assert.equal(summarize(parse(encode(valid))).layout[720].length,w===720?0:1)
  }
})
test('device transfers isolate observations and never overwrite a different build or result',()=>{
  const trial={'P01.consent':'同意','P01.M.budget':'提示后完成','P01.720.comfort':'3'}
  const arm={'arm64.app':'2.4.3','arm64.digest':'abc123456789','arm64.V010':'未通过'}
  const intel={'x64.app':'2.4.3','x64.digest':'ABC123456789','x64.R130':'受阻'}
  const before=Object.freeze({...trial,...intel})
  const text=encodeDevice({...before,...arm},'arm64')
  assert.deepEqual(JSON.parse(text).values,arm)
  assert.throws(()=>parse(text))
  assert.throws(()=>mergeDevice(before,encode(arm)))
  for(const invalid of [trial,intel,{'arm64.app':'2.4.3'},{...arm,'arm64.system':'not a version'}])
    assert.throws(()=>encodeDevice(invalid,'arm64'))
  const result=mergeDevice(before,text)
  assert.equal(result.arch,'arm64')
  assert.deepEqual(result.values,{...before,...arm})
  assert.deepEqual(mergeDevice(result.values,text),result)
  assert.deepEqual(mergeDevice({...before,'arm64.system':'15.1'},text).values,{...result.values,'arm64.system':'15.1'})
  for(const mixed of [trial,intel,{'arm64.path':'sample'}])
    assert.throws(()=>mergeDevice(before,JSON.stringify({...JSON.parse(text),values:{...arm,...mixed}})))
  for(const conflict of [{'x64.app':'2.4.2'},{'x64.digest':'000000000000'},{'arm64.V010':'通过'}])
    assert.equal(mergeDevice({...before,...conflict},text),null)
})
test('older V01 records leave the three new checks blank, separate from speech and signing',()=>{
  const old={'arm64.system':'15.4','arm64.build':'24E263','arm64.app':'2.4.4','arm64.digest':'abc123456789',
    'arm64.ime':'系统拼音','arm64.profile':'两者均测','arm64.motion':'两者均测','arm64.cold':'500','arm64.hot':'100'}
  for(let i=0;i<16;i++) old['arm64.V01'+i]='通过'
  const values=parse(JSON.stringify({version:1,values:old}))
  const first=deviceSummary(values)
  assert.equal(first.complete,0)
  assert.deepEqual(first.records[0].passed,{V01:16,R13:0,V04:0})
  assert.equal(first.records[0].done,16)
  assert.equal(first.records[0].all[15].label,'取消编辑后原件及修改时间不变')
  assert.deepEqual(checks.V01.slice(16).map(name=>name.slice(0,3)),['R18','R19','R20'])
  const entries={'arm64.V0116':'通过','arm64.V0117':'未通过','arm64.V0118':'受阻'}
  const mixed=mergeDevice(values,encodeDevice({...values,...entries},'arm64')).values
  assert.equal(deviceSummary(mixed).complete,0)
  assert.equal(deviceSummary(mixed).records[0].done,19)
  const done={...mixed,'arm64.V0117':'通过','arm64.V0118':'通过'}
  assert.equal(deviceSummary(done).complete,1)
  assert.equal(deviceSummary({...done,'arm64.hot':''}).complete,0)
  assert.equal(deviceSummary({...done,'x64.digest':'ABC123456789'}).mismatch,false)
  const mismatch=deviceSummary({...done,'x64.digest':'123456abcdef'})
  assert.equal(mismatch.mismatch,true)
  assert.equal(mismatch.complete,0)
  const other=Object.fromEntries(Object.entries(done).map(([key,v])=>[key.replace('arm64.','x64.'),v]))
  assert.equal(deviceSummary({...done,...other,'x64.R130':'受阻','arm64.V040':'未通过'}).complete,2)
})
test('each participant receives a fresh working copy, separate from the host and next run',async()=>{
  const parent=await mkdtemp(join(tmpdir(),'moyue-test-kit-'))
  try {
    const first=await prepareTrial(parent)
    const next=await prepareTrial(parent)
    assert.notEqual(first,next)
    const name=samples.A.file
    const ref=join('设备与版心','分栏核对','参考',name)
    const original=await readFile(join(first,'设备与版心','初稿',name),'utf8')
    assert.equal(await readFile(join(first,ref),'utf8'),original)
    await writeFile(join(first,ref),'模拟右栏换稿')
    assert.equal(await readFile(join(first,'设备与版心','分栏核对','主文',name),'utf8'),original)
    assert.equal(await readFile(join(first,'设备与版心','初稿',name),'utf8'),original)
    assert.equal(await readFile(join(first,'主持人','初稿',name),'utf8'),original)
    assert.equal(await readFile(join(next,ref),'utf8'),original)
    for(const {id,rounds} of people) for(const [i,{sample}] of rounds.entries()) {
      const {file,budget,intro}=samples[sample]
      const path=join('试读',id,String(i+1),file)
      const content=await readFile(join(first,path),'utf8')
      assert.ok(content.includes(budget) && !content.includes(intro))
      await writeFile(join(first,path),'test')
      assert.equal(await readFile(join(first,'主持人','初稿',file),'utf8'),content)
      assert.equal(await readFile(join(next,path),'utf8'),content)
    }
  } finally {await rm(parent,{recursive:true,force:true})}
})
