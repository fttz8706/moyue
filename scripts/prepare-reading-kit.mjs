// Package only the two selected builds, a fresh handbook and the files
// needed to run the comparison. Never copy a prior test-results directory.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {copyFile,mkdir,mkdtemp,readFile,readdir,rename,writeFile} from 'node:fs/promises'
import {basename,dirname,join,relative,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {comparisonInputs} from './compare-reading.mjs'
import {prepareTrial} from './prepare-trial.mjs'

const digest=async path=>createHash('sha256').update(await readFile(path)).digest('hex')

export async function prepareReadingKit(paths,parent=resolve('test-results')) {
  const [main,candidate]=await comparisonInputs(paths)
  const builds={main:main.sha256,candidate:candidate.sha256}
  await mkdir(parent,{recursive:true})
  const out=await mkdtemp(join(resolve(parent),'mac-kit-'))
  const name='Moyue-R02-V03',dir=join(out,name),pkg=join(dir,'mac-comparison')
  await mkdir(pkg,{recursive:true})
  for(const [id,build] of Object.entries({main,candidate})) {
    const copy=join(pkg,id+'.asar')
    await copyFile(build.asar,copy)
    assert.equal(await digest(copy),build.sha256,'复制期间资源发生变化，请重新生成')
  }
  await rename(await prepareTrial(out,builds),join(dir,'离线试读'))
  for(const file of ['package.json','package-lock.json'])
    await copyFile(join('scripts/mac-comparison',file),join(pkg,file))
  const scripts=['compare-reading','reading-input','reading-metrics','reading-report','reading-benchmark',
    'reading-latency','reading-cycle','reading-tabs','reading-active','reading-revisions','width-trial']
  const tests=['editor-fixture','reader-fixture','long-reading','continuity','note-opens','scale','reading-recovery',
    'reference','backup','document-diff','accessibility']
  for(const [folder,files] of Object.entries({scripts:scripts.map(s=>s+'.mjs'),tests:tests.map(s=>s+'.mjs'),
    src:['mountains.webp'],examples:['沿河流动图书馆.md']})) {
    await mkdir(join(pkg,folder))
    for(const file of files) await copyFile(join(folder,file),join(pkg,folder,file))
  }
  const instructions=await readFile('scripts/mac-comparison/README.md','utf8')
  await writeFile(join(dir,'README.md'),instructions+'\n## 本包的 app.asar SHA-256\n\n基线　'+builds.main+'\n\n候选　'+builds.candidate+'\n')
  const sums=[]
  for(const file of (await readdir(dir,{recursive:true,withFileTypes:true})).filter(f=>f.isFile())) {
    const path=join(file.parentPath,file.name)
    sums.push(await digest(path)+'  '+relative(dir,path))
  }
  await writeFile(join(dir,'SHA256SUMS'),sums.sort().join('\n')+'\n')
  return {dir,builds}
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const {dir,builds}=await prepareReadingKit(process.argv.slice(2))
  console.log('复测目录',dir)
  const zip=dir+'-'+builds.candidate.slice(0,12)+'.zip'
  // zipfile sets the UTF-8 flag for the Chinese sample paths on all hosts.
  execFileSync('python3',['-m','zipfile','-c',zip,basename(dir)],{cwd:dirname(dir)})
  console.log('复测工具包',zip)
  console.log('ZIP SHA-256',await digest(zip))
}
