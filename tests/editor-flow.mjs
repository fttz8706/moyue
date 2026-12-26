import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,editor,timeout} from './editor-fixture.mjs'

const f=await fixture('editor-flow')
const {root,step,click,see,hide,wait,expectText,shortcut,finish,dirty,saved,
  paste,copy,choice,discard,resize}=f
const doc=join(root,'短篇.md')
const read=()=>readFile(doc,'utf8')
const edit=async()=>{await shortcut('e');await see(editor)}
// Dispatch the commands in the same turn, without depending on machine speed
// to catch the window between a save request and the filesystem reply.
const saveAndClose=(text='')=>f.p.evaluate(more=>{
  const command=code=>{
    const key=new KeyboardEvent('keydown',{
      metaKey:true,key:code[3].toLowerCase(),code,bubbles:true,cancelable:true
    })
    document.querySelector('.cm-content').dispatchEvent(key)
    if(!key.defaultPrevented) throw new Error('未处理的快捷键 '+code)
  }
  command('KeyS')
  if(more && !document.execCommand('insertText',false,more)) throw new Error('无法继续输入')
  command('KeyW')
},text)

try {
  await writeFile(join(root,'大图.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="350" height="2000"><rect y="1750" width="320" height="250" fill="green"/></svg>')
  await writeFile(doc,'# 开头\n\n![插图](大图.svg)\n\n底部')
  await f.launch(doc)
  const p=f.p
  await step('a single local illustration taller than the screen starts at the top and scrolls independently',async()=>{
    await expectText('main h1','开头')
    await resize(1150,680)
    await edit()
    await click('button[data-layout=both]')
    await wait(()=>document.querySelector('.edit-preview img')?.naturalHeight===2000)
    const positions=()=>p.evaluate(()=>new Promise(resolve=>{
      requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        resolve(['.cm-scroller','.edit-preview'].map(s=>{
          const e=document.querySelector(s)
          return [e.scrollTop,e.scrollHeight-e.clientHeight]
        }))
      })))
    }))
    const [source,preview]=await positions()
    assert.deepEqual(source,[0,0])
    assert.ok(preview[1]>800)
    assert.equal(preview[0],0)
    await p.locator('.edit-preview').evaluate(e=>e.scrollTop=500)
    assert.equal((await positions())[1][0],500)
  })
  await step('selecting a whole heading and toggling emphasis leaves the heading intact in both panes',async()=>{
    await paste('## 单行标题',true)
    await dirty()
    await shortcut('a')
    await shortcut('b')
    await expectText('.edit-preview h2 strong','单行标题')
    assert.equal(await copy(),'## **单行标题**')
    await shortcut('b')
    await hide('.edit-preview h2 strong')
    assert.equal(await copy(),'## 单行标题')
  })
  await step('Save immediately followed by Close waits for the write and opens the saved text for reading',async()=>{
    await saveAndClose()
    await hide('#writing')
    await expectText('main h2','单行标题')
    assert.equal(await read(),'## 单行标题')
    await assert.rejects(readFile(f.draft),{code:'ENOENT'})
  })
  await step('typing between Save and Close still prompts, and cancelling preserves the later input',async()=>{
    await edit()
    await paste('第一稿',true)
    await dirty()
    await saveAndClose('，第二稿')
    await see('#edit-confirm[open]')
    await choice('cancel')
    await see('#writing[data-busy=false][data-dirty=true]')
    assert.equal(await read(),'第一稿')
    assert.equal(await copy(),'第一稿，第二稿')
    await shortcut('s')
    await saved()
    await finish()
    assert.equal(await read(),'第一稿，第二稿')
  })
  await step('cancelled Save As during a rapid close never discards text or overwrites the existing file',async()=>{
    await edit()
    await paste('保留的修改',true)
    await dirty()
    await writeFile(doc,'另一边的版本')
    await saveAndClose()
    await choice('copy')
    // With no queued destination the native dialog returns a cancellation.
    await see('#writing[data-busy=false][data-dirty=true]')
    assert.equal(await copy(),'保留的修改')
    assert.equal(await read(),'另一边的版本')
    await discard()
    await expectText('main article','另一边的版本')
  })
  await step('Replace All is disabled above the match limit and re-enables when the query is narrowed',async()=>{
    await edit()
    await paste('词'.repeat(10001)+'末尾',true)
    await dirty()
    await shortcut('ArrowRight')
    await shortcut('Alt+f')
    const query=p.locator('.edit-find [main-field]')
    await query.fill('词')
    await expectText('.edit-find output','1 万+')
    const all=p.locator('.edit-replace button').last()
    assert.equal(await all.isDisabled(),true)
    await query.fill('末尾')
    await expectText('.edit-find output','1 / 1')
    assert.equal(await all.isEnabled(),true)
    await f.key('Escape')
    await discard()
    assert.equal(await read(),'另一边的版本')
  })
  await step('after an actual renderer crash the app restores the last checkpoint without changing disk',async()=>{
    await edit()
    await paste('崩溃前的草稿',true)
    await dirty()
    await expectText('.edit-hint','本机草稿已更新')
    const crashed=p.waitForEvent('crash',{timeout})
    await f.app.evaluate(({BrowserWindow})=>{BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer()})
    await crashed
    // The Playwright page is marked as crashed. Observe the restored view
    // through the still-running Electron main process.
    const until=Date.now()+timeout
    let restored
    do {
      restored=await f.app.evaluate(({BrowserWindow})=>{
        const w=BrowserWindow.getAllWindows()[0]?.webContents
        if(w && !w.isCrashed() && !w.isLoading()) {
          return w.executeJavaScript('document.querySelector("#writing[data-dirty=true] .cm-content")?.innerText')
        }
      }).catch(()=>undefined)
      if(restored) break
      await delay(150)
    } while(Date.now()<until)
    assert.equal(restored,'崩溃前的草稿')
    assert.equal(await read(),'另一边的版本')
    await f.stop(true)
  })
  f.done()
} finally {await f.cleanup()}
