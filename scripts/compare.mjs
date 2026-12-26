// Compare raw output from scripts/benchmark.mjs, pooling each individual
// interaction, not the already-rounded summaries for each run.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

const labels={
  'quick.first':'首次输入文件名',
  'quick.next':'继续更换文件名',
  'global.first':'首次全文检索',
  'global.next':'全文更换关键词，命中 1 条',
  'global.common':'全文搜常见词，返回 100 条',
  'memory.open':'内存测试 · 初次打开目录',
  'tree.open':'5,000 个文件 · 初次打开',
  'tree.expand':'5,000 个文件 · 展开子目录',
  'tree.collapse':'5,000 个文件 · 收起子目录',
  'largeTree.open':'10,000 个文件 · 初次打开',
  'largeTree.expand':'10,000 个文件 · 展开子目录',
  'largeTree.collapse':'10,000 个文件 · 收起子目录',
  'book.open':'打开长文',
  'book.second':'打开第二篇长文',
  'book.switch':'来回切换两篇长文',
  'find.first':'首次文内查找',
  'find.next':'更换文内查找词',
  'notes.add':'已有 240 条批注，新增高亮'
}
const args=process.argv.slice(2)
const raw=args.includes('--json')
const readingOnly=args.includes('--reading')
const files=args.filter(path=>path!=='--json' && path!=='--reading')
const data=await Promise.all(files.map(async file=>{
  const run=JSON.parse(await readFile(file,'utf8'))
  if(!readingOnly) return run
  // Keep the same six operations from full runs and reading-only repeats.
  const {host,sha256,reading,scroll}=run
  const keys=Object.keys(labels).filter(k=>/^(book|find|notes)\./.test(k))
  assert.ok(reading && scroll?.samples?.length && keys.every(k=>run.results[k]),'Incomplete reading suite in '+file)
  return {host,sha256,reading,scroll,results:Object.fromEntries(keys.map(k=>[k,run.results[k]]))}
}))
const groups=Map.groupBy(data,d=>d.host.runtime.version)
assert.equal(groups.size,2,'Pass JSON reports for two versions, starting with the baseline')
const [before,after]=[...groups.values()]
assert.equal(before.length,after.length,'Expected the same number of runs')
const first=before[0]
const keys=Object.keys(first.results)
const environment=run=>[run.host.platform,run.host.arch,run.host.cpus,run.host.runtime.electron,
  run.corpus,run.tree?.files,run.largeTree?.files,run.reading,run.memory?.files]
for(const runs of groups.values()) for(const run of runs) {
  assert.equal(run.sha256,runs[0].sha256,'Build changed during the experiment')
  assert.deepEqual(environment(run),environment(first),'Mismatched fixture or runtime')
  assert.deepEqual(Object.keys(run.results),keys,'Mismatched suites')
  for(const key of keys) {
    const measurement=run.results[key]
    assert.ok(measurement.samples.length>0 && measurement.samples.length===measurement.n)
    assert.equal(measurement.n,first.results[key].n)
    for(const {dom,frame} of measurement.samples)
      assert.ok(Number.isFinite(dom) && Number.isFinite(frame) && dom>0 && frame>=dom)
  }
}
function summary(samples) {
  const sorted=[...samples].sort((a,b)=>a-b)
  const n=sorted.length
  const median=(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2
  return {n,median,p95:sorted[Math.ceil(.95*n)-1]}
}
function versions(runs) {
  const first=runs[0]
  const counts=key=>first[key] && runs.map(run=>run[key].mounted)
  return {version:first.host.runtime.version,sha256:first.sha256,
    tree:counts('tree'),largeTree:counts('largeTree'),
    memory:first.memory && Object.fromEntries(['jsHeapBytes','nodes','jsEventListeners'].map(key=>[key,{
      before:summary(runs.map(run=>run.memory.before[key])).median,
      after:summary(runs.map(run=>run.memory.after[key])).median
    }])),
    scroll:first.scroll && summary(runs.flatMap(run=>run.scroll.samples))}
}
function compare(key) {
  const times=(runs,metric)=>summary(runs.flatMap(run=>run.results[key].samples.map(s=>s[metric])))
  const stats=metric=>{
    const old=times(before,metric),current=times(after,metric)
    return {old,current,ratio:old.median/current.median}
  }
  return {key,label:labels[key]||key,dom:stats('dom'),frame:stats('frame')}
}
const results={before:versions(before),after:versions(after),rounds:before.length,rows:keys.map(compare)}
if(raw) console.log(JSON.stringify(results,null,2))
else {
  const {before:a,after:b}=results
  console.log('| 场景 | 每版次数 | 完成布局 / ms | 提速 | 再等两帧 / ms | 提速 |')
  console.log('| --- | ---: | ---: | ---: | ---: | ---: |')
  const cells=s=>[s.old.median.toFixed(1)+' → '+s.current.median.toFixed(1),s.ratio.toFixed(2)+'×']
  for(const row of results.rows)
    console.log('| '+[row.label,row.dom.old.n,...cells(row.dom),...cells(row.frame)].join(' | ')+' |')
  if(a.memory) {
    console.log('\n| 渲染进程 | 旧版，打开前 → 后 | 新版，打开前 → 后 |')
    console.log('| --- | ---: | ---: |')
    const cells=(version,key)=>version.memory[key].before+' → '+version.memory[key].after
    for(const key in a.memory) console.log('| '+[key,cells(a,key),cells(b,key)].join(' | ')+' |')
  }
  if(a.scroll) {
    console.log('\n每版滚动 '+a.scroll.n+' 帧，帧间隔中位数从 '+a.scroll.median.toFixed(1)+' ms 变为 '+
      b.scroll.median.toFixed(1)+' ms，P95 从 '+a.scroll.p95.toFixed(1)+' ms 变为 '+b.scroll.p95.toFixed(1)+' ms。')
  }
}
