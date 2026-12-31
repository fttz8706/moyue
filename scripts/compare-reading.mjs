/* Use a fresh Electron profile for each run. Reverse the order in round
 * two and keep every completed report, even if a later run fails. */
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {order,reportFrom} from './reading-report.mjs'
import {readingBuild} from './reading-input.mjs'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

// A previous preview can have the same version and filename as the new
// candidate. Check the actual resources before launching any timed run.
export async function comparisonInputs(paths) {
  assert.equal(paths.length,2,'请提供基线和候选的 .app 或 .asar 路径')
  const builds=await Promise.all(paths.map(readingBuild))
  assert.notEqual(builds[0].sha256,builds[1].sha256,'基线与候选内容相同，请核对构建来源')
  return builds
}

async function compare(paths) {
  const [main,candidate]=await comparisonInputs(paths)
  console.log('基线 SHA-256',main.sha256)
  console.log('候选 SHA-256',candidate.sha256)
  await mkdir('test-results',{recursive:true})
  const dir=await mkdtemp(resolve('test-results/reading-'))
  console.log('原始测量记录保存在',dir)
  const experiment=randomUUID()
  for(const id of order) {
    const {asar,sha256}=id.startsWith('main')?main:candidate
    const metrics=join(dir,id+'.json')
    console.log('开始测量',id)
    execFileSync(process.execPath,['scripts/reading-benchmark.mjs'],{
      stdio:'inherit',env:{...process.env,TEST_ASAR:asar,METRICS:metrics,RUNS:'30',
        READING_EXPERIMENT:experiment,READING_RUN:id,
        VITE_READING_PROFILE:'0',PROFILE_RESUME:'0',PROFILE_CPU:'0',SKIP_UPDATES:'0'}
    })
    const report=JSON.parse(await readFile(metrics,'utf8'))
    assert.equal(report.asarSha256,sha256,'测量期间构建发生变化 '+id)
  }
  await reportFrom(dir)
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))
  await compare(process.argv.slice(2))
