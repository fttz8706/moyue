// Use a fresh Electron profile for each run. Reverse the order in round
// two and keep every completed report, even if a later run fails.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdir,mkdtemp,readFile,realpath} from 'node:fs/promises'
import {join,resolve} from 'node:path'

const args=process.argv.slice(2)
assert.equal(args.length,2,'Usage: node scripts/compare-reading.mjs main.asar candidate.asar')
const [main,candidate]=await Promise.all(args.map(path=>realpath(path)))
assert.ok(main!==candidate && main.endsWith('.asar') && candidate.endsWith('.asar'),'Specify two distinct ASAR files')
await mkdir('test-results',{recursive:true})
const dir=await mkdtemp(resolve('test-results/reading-'))
console.log('原始测量记录保存在',dir)
const reports={},digests={}
let environment
for(const id of ['main-a','candidate-a','candidate-b','main-b']) {
  const [build]=id.split('-')
  const asar=build==='main'?main:candidate
  const file=join(dir,id+'.json')
  console.log('开始测量',id)
  execFileSync(process.execPath,['scripts/reading-benchmark.mjs'],{
    stdio:'inherit',env:{...process.env,TEST_ASAR:asar,METRICS:file,RUNS:'30',
      VITE_READING_PROFILE:'0',PROFILE_RESUME:'0',PROFILE_CPU:'0',SKIP_UPDATES:'0'}
  })
  const report=JSON.parse(await readFile(file,'utf8'))
  const {utc,app,...host}=report.environment
  environment??=host
  assert.deepEqual(host,environment,'Runtime or fixture changed during the experiment')
  assert.ok(utc && app && report.asarSha256)
  digests[build]??=report.asarSha256
  assert.equal(report.asarSha256,digests[build],'Build changed during the experiment')
  if(digests.candidate) assert.notEqual(digests.main,digests.candidate,'The two builds are identical')
  for(const key of build==='main'?['51200','1048576']:['51200','1048576','refresh']) {
    const samples=report[key]?.ms
    assert.ok(samples?.length===30 && samples.every(n=>Number.isFinite(n) && n>0),'Incomplete samples for '+key)
  }
  reports[id]=report
}

const delta=(base,value)=>((value/base-1)*100).toFixed(1)+'%'
console.table(['a','b'].map(round=>{
  const base=reports['main-'+round][1048576]
  const current=reports['candidate-'+round]
  const large=current[1048576]
  return {轮次:round,'1 MiB 中位数变化':delta(base.median,large.median),'1 MiB P95 变化':delta(base.p95,large.p95),
    '50 KiB P95 (ms)':current[51200].p95,'更新 P95 (ms)':current.refresh.p95}
}))
if(process.platform!=='darwin') console.log('本次数据用于定位回归，R02 仍需在同一台 Mac 上验收。')
