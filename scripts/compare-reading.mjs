// Use a fresh Electron profile for each run. Reverse the order in round
// two and keep every completed report, even if a later run fails.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {order,reportFrom} from './reading-report.mjs'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,realpath} from 'node:fs/promises'
import {join,resolve} from 'node:path'

const args=process.argv.slice(2)
assert.equal(args.length,2,'Usage: node scripts/compare-reading.mjs main.asar candidate.asar')
const [main,candidate]=await Promise.all(args.map(path=>realpath(path)))
assert.ok(main!==candidate && main.endsWith('.asar') && candidate.endsWith('.asar'),'Specify two distinct ASAR files')
await mkdir('test-results',{recursive:true})
const dir=await mkdtemp(resolve('test-results/reading-'))
console.log('原始测量记录保存在',dir)
const experiment=randomUUID()
for(const id of order) {
  const asar=id.startsWith('main')?main:candidate
  console.log('开始测量',id)
  execFileSync(process.execPath,['scripts/reading-benchmark.mjs'],{
    stdio:'inherit',env:{...process.env,TEST_ASAR:asar,METRICS:join(dir,id+'.json'),RUNS:'30',
      READING_EXPERIMENT:experiment,READING_RUN:id,
      VITE_READING_PROFILE:'0',PROFILE_RESUME:'0',PROFILE_CPU:'0',SKIP_UPDATES:'0'}
  })
}
await reportFrom(dir)
