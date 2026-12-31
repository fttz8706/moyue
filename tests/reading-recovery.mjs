import assert from 'node:assert/strict'
import {rename,rm,stat,utimes,writeFile} from 'node:fs/promises'
import {basename,join} from 'node:path'
import {fixture,timeout} from './editor-fixture.mjs'

const f=await fixture('reading-recovery')
const {root,step,wait,see,hide,expectText,click,shortcut,key}=f
const path=join(root,'校对稿.md'),other=join(root,'另一份文档.md')
const article='main article:not([aria-hidden])'
const bar='#external-update'
const original='# 校对稿\n\n出发时间是上午八点。',revised=original.replace('八','九')
const body=text=>expectText(article,text)
const status=text=>expectText(bar,text)
const toggle=async()=>{
  await shortcut(',')
  await click('#menu label:has-text("文件更改后自动刷新") input')
  await key('Escape')
}
try {
  const stamp=new Date('2025-01-01')
  await writeFile(path,original)
  await utimes(path,stamp,stamp)
  await writeFile(other,'# 其他文档\n\n北门集合。')
  await f.launch(path)
  const {app,p}=f
  await body('上午八点')
  await step('unreadable saves keep the last text and a restored file dismisses its stale warning',async()=>{
    const before=await stat(path)
    await writeFile(path,Buffer.from([0,1,2]))
    await status('重试')
    await body('上午八点')
    await see('#toast button')
    await writeFile(path+'.new',revised)
    await utimes(path+'.new',stamp,stamp)
    await rename(path+'.new',path)
    await body('上午九点')
    await hide(bar)
    await hide('#toast button')
    const now=await stat(path)
    assert.equal(now.size,before.size)
    assert.equal(now.mtimeMs,before.mtimeMs)
  })
  await step('restoring a deleted file unchanged leaves the actual article and selection intact',async()=>{
    await p.locator(article).evaluate(el=>el.dataset.instance='kept')
    await rm(path)
    await status('重试')
    await p.locator(article+' p').evaluate(el=>getSelection().selectAllChildren(el))
    await writeFile(path,revised)
    await status('有新版')
    assert.equal(await p.evaluate(()=>getSelection().toString()),'出发时间是上午九点。')
    await p.evaluate(()=>getSelection().removeAllRanges())
    await hide(bar)
    assert.equal(await p.locator(article).getAttribute('data-instance'),'kept')
  })

  // Control IPC completion independently of filesystem timing. Use real
  // renderer events and navigation, including replies that arrive too late.
  await app.evaluate(({ipcMain})=>{
    globalThis.pending=[]
    ipcMain.removeHandler('peek')
    ipcMain.handle('peek',(_,path,link,base,preview)=>link||base||preview?null:
      new Promise(resolve=>globalThis.pending.push({path,resolve})))
  })
  async function pending(expected=path) {
    const deadline=Date.now()+Math.min(timeout,45000)
    while(!await queued()) {
      if(Date.now()>=deadline) assert.fail('No pending document read for '+expected)
      await p.waitForTimeout(50)
    }
    assert.equal(await app.evaluate(()=>globalThis.pending[0].path),expected)
  }
  const reply=async(text,expected=path)=>{
    await pending(expected)
    const file=text===null?null:{path:expected,name:basename(expected),text,encoding:'UTF-8',modified:Date.now()}
    await app.evaluate((_,file)=>globalThis.pending.shift().resolve(file),file)
  }
  const event=data=>app.evaluate(({BrowserWindow},data)=>BrowserWindow.getAllWindows()[0].webContents.send('action',data),data)
  const focus=()=>p.evaluate(()=>window.dispatchEvent(new Event('focus')))
  const queued=()=>app.evaluate(()=>globalThis.pending.length)
  await step('window focus checks a failed read once, with no notification and no background polling',async()=>{
    await shortcut('r')
    await reply(null)
    await status('重试')
    await focus()
    await pending()
    await focus()
    assert.equal(await queued(),1)
    await reply(original)
    await body('上午八点')
    await hide(bar)
    await focus()
    assert.equal(await queued(),0)
  })
  await step('manual refresh preference still requires consent when access returns',async()=>{
    await toggle()
    await shortcut('r')
    await reply(null)
    await status('重试')
    await focus()
    assert.equal(await queued(),0)
    await click(bar+' button')
    await reply(revised)
    await body('上午九点')
    await toggle()
    // Enabling automatic refresh immediately rereads the current document.
    await reply(revised)
    await hide(bar)
  })
  await step('a new save withdraws stale permission to show an empty document',async()=>{
    await shortcut('r')
    await reply('')
    await status('载入空文档')
    await event({changed:path})
    await pending()
    assert.equal(await p.locator(bar+' button').isVisible(),false)
    await body('上午九点')
    await reply(original)
    await body('上午八点')
  })
  await step('a rename during a delayed read checks the new path and rejects the old reply',async()=>{
    const next=join(root,'改名后的稿件.md')
    await event({changed:path})
    await pending()
    await event({renamed:path,next,recent:[next]})
    await wait(next=>document.querySelector('#filename').title===next,next)
    await reply('# 旧路径的迟到版本')
    await pending(next)
    await body('上午八点')
    await reply(revised,next)
    await body('上午九点')
    await event({changed:next})
    await pending(next)
    await f.open(other)
    await body('北门集合')
    await reply('# 不能抢走新标签',next)
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
    assert.equal(await p.locator('#filename').getAttribute('title'),other)
    assert.equal(await p.locator(article+' h1').textContent(),'其他文档')
    assert.equal(await queued(),0)
  })
  await f.stop()
  f.done()
} finally {await f.cleanup()}
