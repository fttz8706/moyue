// Keep Electron's default application-data lookup intact. An isolated Linux
// HOME and XDG tree protect the real profile without passing --user-data-dir.
// The separate Mac checklist covers the CFBundle identity and Finder.
import {_electron} from 'playwright-core'
import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises'
import {once} from 'node:events'
if(process.platform!=='linux') throw Error('Run this isolated default-path check on the Linux test host.')
const base=await mkdtemp(join(tmpdir(),'moyue-identity-'))
const conf=join(base,'config'),file=join(base,'Notes.md'),timeout=Number(process.env.MOYUE_TEST_TIMEOUT)||60000
await mkdir(conf)
const previous=process.env.TEST_EDITOR_ASAR
const build=process.env.TEST_ASAR||'.'
const errors=[]
let app,p
async function launch(version) {
  app=await _electron.launch({
    args:[resolve(version),'--no-sandbox','--disable-gpu',file],timeout,
    env:{...process.env,HOME:base,XDG_CONFIG_HOME:conf,XDG_DATA_HOME:join(base,'data'),XDG_CACHE_HOME:join(base,'cache')}
  })
  p=await app.firstWindow({timeout})
  p.setDefaultTimeout(timeout)
  p.on('pageerror',e=>errors.push(e.message))
  await p.waitForSelector('main h1:text-is("Notes")')
  return app.evaluate(({app})=>[app.getPath('userData'),app.getPath('sessionData')])
}
const stop=async()=>{await app.close();app=undefined}
try {
  const content='# Notes\n\nA new favorite.'
  await writeFile(file,content)
  const profile=join(conf,'墨阅')
  if(previous) {
    assert.deepEqual(await launch(previous),[profile,profile])
    await p.click('header [data-action=star]')
    await p.waitForSelector('header [data-action=star][aria-pressed=true]')
    await stop()
  }
  assert.deepEqual(await launch(build),[profile,profile])
  if(previous) {
    await p.waitForSelector('html[lang=zh-CN]')
    await p.waitForSelector('header [data-action=star][aria-pressed=true]')
  } else {
    await p.click('header [data-action=star]')
    await p.waitForSelector('header [data-action=star][aria-pressed=true]')
  }
  if(await p.locator('html').getAttribute('lang')!=='en') {
    await p.keyboard.press('Control+,')
    await p.selectOption('#ui-language','en')
    await p.click('[data-switch=apply]')
  }
  await p.waitForSelector('html[lang=en] main h1')
  await p.waitForSelector('header [data-action=star][aria-pressed=true]')
  assert.equal(await app.evaluate(({app})=>app.getName()),'Moyue')
  await stop()
  assert.deepEqual(await launch(build),[profile,profile])
  await p.waitForSelector('html[lang=en] main h1')
  await p.waitForSelector('header [data-action=star][aria-pressed=true]')
  console.log('PASS 1 default application directory and localStorage survive a product display-name change')
  await p.keyboard.press('Control+d')
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('moyue.annotations')||'[]').length===1)
  const mark=await p.evaluate(()=>localStorage.getItem('moyue.annotations'))
  await p.keyboard.press('Control+n')
  await p.waitForSelector('.cm-content')
  await p.keyboard.insertText('My draft')
  await p.waitForSelector('.edit-hint:has-text("Draft saved locally")')
  const proc=app.process(),exit=once(proc,'exit')
  proc.kill('SIGKILL')
  await exit
  app=undefined
  assert.deepEqual(await launch(build),[profile,profile])
  await p.waitForSelector('.edit-notice:has-text("Recovered your unsaved draft")')
  assert.equal(await p.evaluate(()=>localStorage.getItem('moyue.annotations')),mark)
  assert.equal(await p.locator('.cm-content').innerText(),'My draft')
  await p.click('#edit-done')
  await p.click('[data-choice=discard]')
  await p.waitForSelector('#writing',{state:'hidden'})
  await stop()
  assert.equal(await readFile(file,'utf8'),content)
  assert.deepEqual(errors,[])
  console.log('PASS 2 the last bookmark and the interrupted draft share one recovery profile')
  console.log('2 identity scenarios passed')
} finally {
  if(app) {
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0]?.destroy()).catch(()=>{})
    await app.close().catch(()=>{})
  }
  await rm(base,{recursive:true,force:true,maxRetries:3})
}
