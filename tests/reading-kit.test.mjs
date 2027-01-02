import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createHash} from 'node:crypto'
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {summarize,order,metric} from '../scripts/reading-report.mjs'
import {prepareReadingKit} from '../scripts/prepare-reading-kit.mjs'
import {readMeasurements,compareDevice} from '../trials/performance.mjs'
import {testBuilds,measurements} from './measurement-fixture.mjs'

const files=data=>Object.entries(data).map(([id,run])=>new File([JSON.stringify(run)],id+'.json'))
test('the offline reader recomputes raw values in either selection order and ignores summaries',async()=>{
  const raw=measurements()
  raw['candidate-b'].refresh=metric(Array(30).fill(2000.001))
  const selection=files(raw).reverse()
  const batch=await readMeasurements([...selection,new File(['{"withinLimits":true}'],'summary.json'),
    new File(['irrelevant'],'report.md')],testBuilds)
  assert.equal(batch.locked,true)
  assert.equal(batch.mac,true)
  assert.equal(batch.withinLimits,false)
  assert.deepEqual(batch.rounds,summarize(raw).rounds)
  assert.deepEqual(batch.rounds.map(r=>r.missed),[[],['更新 P95']])
  assert.doesNotMatch(JSON.stringify(batch),/experiment|environment|withinLimits":true|irrelevant|"ms":/)
  const dir='benchmarks/reading-first/active-reading'
  const recorded=await Promise.all(order.map(async id=>new File([await readFile(join(dir,id+'.json'))],id+'.json')))
  const linux=await readMeasurements(recorded)
  assert.deepEqual(linux.rounds,JSON.parse(await readFile(join(dir,'summary.json'),'utf8')).rounds)
  assert.equal(linux.withinLimits,true)
  assert.equal(linux.mac,false)
  assert.equal(linux.locked,false)
  assert.equal(compareDevice(linux,{}),undefined)
})

test('missing, duplicated, oversized, malformed or mismatched measurements fail closed',async()=>{
  const group=files(measurements())
  await assert.rejects(readMeasurements(group.slice(1)),/main-a.json/)
  await assert.rejects(readMeasurements([...group,group[0]]),/重复/)
  await assert.rejects(readMeasurements([...group,new File(['{}'],'private.json')]),/同一个/)
  for(const [body,pattern] of [['{',/无法读取/],[' '.repeat(128*1024+1),/过大/]])
    await assert.rejects(readMeasurements([new File([body],'main-a.json'),...group.slice(1)]),pattern)
  for(const id of ['main','candidate']) {
    const mixed={...testBuilds,[id]:testBuilds[id].slice(0,63)+'c'}
    await assert.rejects(readMeasurements(group,mixed),/与本工具包的资源摘要不同/)
  }
  for(const [change,pattern] of [
    [r=>r.environment.experiment='other',/批次/],
    [r=>r.environment.timeDomain='threadTicks',/正常构建/],
    [r=>r.environment.reducedMotion='false',/动态效果/],
    [r=>r.environment.utc='1970-01-01',/次序/],
    [r=>r.asarSha256='c'.repeat(64),/构建/],
    [r=>r[51200].ms[28]=0,/样本/],
    [r=>r[1048576].median+=1,/汇总/],
    [r=>delete r.refresh,/样本/]
  ]) {
    const raw=measurements()
    change(raw['candidate-a'])
    await assert.rejects(readMeasurements(files(raw)),pattern)
  }
})

test('host and build comparisons are read-only, by architecture and independent of Finder results',async()=>{
  const batch=await readMeasurements(files(measurements()))
  const values=Object.freeze({'arm64.app':'2.4.3','arm64.system':'15.4','arm64.digest':'BBBBBBBBBBBB',
    'arm64.cold':'500','arm64.hot':'175','x64.app':'2.4.4'})
  const mismatched=compareDevice(batch,values)
  assert.deepEqual(mismatched.rows.map(r=>r.state),['一致','不一致','一致'])
  assert.equal(mismatched.pending,'arm64.app')
  assert.equal(mismatched.rows[1].recorded,'2.4.3')
  assert.equal(compareDevice({...batch,system:'15.4.0'},values).rows[0].state,'一致')
  assert.equal(compareDevice({...batch,system:'15.4.1'},values).rows[0].state,'不一致')
  assert.equal(compareDevice(batch,{...values,'arm64.app':'2.4.4'}).pending,undefined)
  const intel=compareDevice({...batch,arch:'x64'},values)
  assert.equal(intel.pending,'x64.system')
  assert.deepEqual(intel.rows.map(r=>r.state),['未填','一致','未填'])
  const invalid=compareDevice(batch,{'arm64.system':'?'}).rows[0]
  assert.equal(invalid.state,'格式有误')
  assert.equal(invalid.recorded,'—')
})

test('a standalone Mac kit is fresh, verifies every file and pins the same test runtimes as the app',async t=>{
  const parent=await mkdtemp(join(tmpdir(),'moyue-kit-'))
  t.after(()=>rm(parent,{recursive:true,force:true}))
  const paths=['基线','候选'].map(id=>join(parent,id+'.asar'))
  for(const [i,path] of paths.entries()) await writeFile(path,'test '+i)
  await writeFile(join(parent,'other-result.json'),'{}')
  await assert.rejects(prepareReadingKit([paths[0],paths[0]],parent),/内容相同/)
  const {dir,builds}=await prepareReadingKit(paths,parent)
  const listed=new Map((await readFile(join(dir,'SHA256SUMS'),'utf8')).trim().split('\n')
    .map(line=>[line.slice(66),line.slice(0,64)]))
  const all=await readdir(dir,{recursive:true,withFileTypes:true})
  assert.ok(all.every(f=>!f.isSymbolicLink() && f.name!=='other-result.json' && f.name!=='node_modules'))
  assert.equal(all.filter(f=>f.isFile()).length,listed.size+1)
  for(const [file,hash] of listed)
    assert.equal(createHash('sha256').update(await readFile(join(dir,file))).digest('hex'),hash,file)
  const handbook=await readFile(join(dir,'离线试读/observer.js'),'utf8')
  for(const [id,hash] of Object.entries(builds)) {
    assert.ok(handbook.includes(hash))
    assert.equal(listed.get('mac-comparison/'+id+'.asar'),hash)
  }
  assert.ok(!handbook.includes(parent))
  for(const file of ['scripts/compare-reading.mjs','scripts/reading-metrics.mjs','scripts/reading-revisions.mjs','scripts/reading-tabs.mjs',
    'tests/long-reading.mjs','tests/note-opens.mjs','tests/editor-fixture.mjs','src/mountains.webp'])
    assert.ok(listed.has('mac-comparison/'+file),file)
  const lock=JSON.parse(await readFile('package-lock.json','utf8'))
  const pkg=JSON.parse(await readFile(join(dir,'mac-comparison/package.json'),'utf8'))
  for(const name of ['electron','playwright-core'])
    assert.equal(pkg.dependencies[name],lock.packages['node_modules/'+name].version)
})
