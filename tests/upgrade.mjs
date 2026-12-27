// Exercise a real profile written by the previous release. No access to the
// reader's personal data or to documents outside the generated fixture.
import {_electron} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,readFile,realpath,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
const previous=process.env.TEST_LEGACY_ASAR
const legacy=process.env.TEST_LEGACY_VERSION || '2.2.0'
const current=JSON.parse(await readFile('package.json','utf8')).version
if(!previous) throw new Error('Specify a 2.2.0, 2.3.0, 2.4.0 or 2.4.3 app.asar via TEST_LEGACY_ASAR')
assert.ok(['2.2.0','2.3.0','2.4.0','2.4.3'].includes(legacy))
const base=await realpath(await mkdtemp(join(tmpdir(),'moyue-migration-')))
const profile=join(base,'profile'),root=join(base,'旧资料'),doc=join(root,'山中札记.md')
const text='# 山中札记\n\n'+Array.from({length:160},(_,i)=>'第 '+i+' 段　'+'山远天高烟水寒。'.repeat(8)).join('\n\n')
const ctrl=process.platform==='darwin'?'Meta':'Control'
const errors=[]
let app,p,steps=0
async function start(build,version,path) {
  const args=[build,'--user-data-dir='+profile]
  if(process.platform==='linux')args.push('--no-sandbox','--disable-gpu')
  if(path)args.push(path)
  app=await _electron.launch({args,timeout:Number(process.env.MOYUE_TEST_TIMEOUT)||45000})
  p=await app.firstWindow({timeout:Number(process.env.MOYUE_TEST_TIMEOUT)||45000})
  p.setDefaultTimeout(Number(process.env.MOYUE_TEST_TIMEOUT)||30000)
  p.on('pageerror',e=>errors.push(e.message))
  await p.waitForSelector('main h1:text-is("山中札记")')
  // Let the window finish starting before asking the inspector for the
  // main-process state. Both releases must use the same isolated profile.
  assert.deepEqual(await app.evaluate(({app})=>[app.getVersion(),app.getPath('userData')]),[version,profile])
}
const stop=async()=>{await app.close();app=undefined}
const log=title=>console.log('PASS',++steps,title)
const shortcut=letters=>p.keyboard.press(ctrl+'+'+letters)
try {
  const metadata=JSON.parse(await readFile('benchmarks/2.2.0/2.2.0-1.json','utf8'))
  const digest=createHash('sha256').update(await readFile(previous)).digest('hex')
  console.log('Old ASAR',legacy,digest,'matches measured package:',digest===(legacy==='2.2.0'?metadata.sha256:
    legacy==='2.4.3'?'4407097f9963758e1296eb142ce0228cb3e5c599a72197b072accdc7cb10f400':
    legacy==='2.4.0'?'cb0dc9e0913ab559ae5208e0cbf5c78f516fbf28e6973ce00a577086452bcb43':
    '9f2bbaac191865f64bfb4ba64b7abf537f5f067bc06ada9cfe7b679579ed9dba'))
  await mkdir(root)
  await writeFile(doc,text)
  await start(resolve(previous),legacy,doc)
  await app.evaluate(({dialog},dir)=>dialog.showOpenDialog=async()=>({filePaths:[dir],canceled:false}),root)
  await p.click('[data-action=folder]')
  await p.waitForSelector('.tree-file')
  await p.click('header [data-action=star]')
  await p.click('header .aa')
  await p.click('[data-theme-name=paper]')
  await p.keyboard.press('Escape')
  await p.locator('main').evaluate(e=>e.scrollTop=(e.scrollHeight-e.clientHeight)*.53)
  await p.waitForFunction(path=>Math.abs((JSON.parse(localStorage.getItem('moyue.places')||'{}')[path]?.ratio ||
    JSON.parse(localStorage.getItem('positions')||'{}')[path]||0)-.53)<.001,doc)
  await shortcut('d')
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('moyue.annotations')||'[]').length===1)
  const old=await p.evaluate(()=>JSON.parse(localStorage.getItem('moyue.annotations'))[0])
  if(legacy==='2.2.0') assert.equal(old.updated,undefined)
  else assert.ok(old.updated>0)
  await stop()
  log(legacy+' writes a ratio, bookmark, favorite, folder, theme and tab to a temporary profile')
  await start(process.env.TEST_ASAR || '.',current)
  await p.waitForSelector('header [data-action=star][aria-pressed=true]')
  await p.waitForSelector('.tree-file[aria-current]')
  assert.equal(await p.evaluate(()=>document.documentElement.dataset.theme),'paper')
  const ratio=await p.locator('main').evaluate(e=>e.scrollTop/(e.scrollHeight-e.clientHeight))
  assert.ok(Math.abs(ratio-.53)<.005,'position changed '+ratio)
  assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('moyue.annotations'))[0]),old)
  await shortcut('Shift+m')
  if(!old.updated) await p.selectOption('#mark-date','undated')
  await p.waitForSelector('.hit')
  assert.ok((await p.locator('.hit').innerText()).includes(old.quote.slice(0,14)))
  await p.click('.hit button:first-child')
  await p.waitForSelector('#palette',{state:'hidden'})
  await p.waitForFunction(path=>JSON.parse(localStorage.getItem('moyue.places')||'{}')[path]?.anchor,doc)
  log(current+' restores old settings, reading position and the original bookmark date')
  await p.click('header [data-action=edit]')
  await p.waitForSelector('#writing .cm-content')
  await p.click('#edit-done')
  await p.waitForSelector('#writing',{state:'hidden'})
  assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('moyue.annotations'))[0]),old)
  assert.equal(await readFile(doc,'utf8'),text)
  log('entering and leaving edit mode without saving preserves the original file and annotations')
  await p.click('[data-action=recent]')
  await p.click('.recent .menu-title button')
  await p.waitForFunction(()=>localStorage.getItem('moyue.places')===null && localStorage.getItem('positions')===null)
  await stop()
  assert.deepEqual(JSON.parse(await readFile(join(profile,'history.json'),'utf8')),[])
  assert.equal(await readFile(doc,'utf8'),text)
  assert.deepEqual(errors,[])
  log('clearing history clears legacy and precise positions, without modifying the file')
  console.log(steps+' upgrade scenarios passed')
} finally {
  if(app)await stop()
  await rm(base,{recursive:true,force:true})
}
