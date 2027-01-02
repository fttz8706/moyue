// Finder's open-file events can arrive even while a dialog is modal.
import assert from 'node:assert/strict'
import {join,basename} from 'node:path'
import {writeFile,readFile,rename} from 'node:fs/promises'
import {reader} from './reader-fixture.mjs'
import {timeout} from './editor-fixture.mjs'

const f=await reader('note-opens')
const {root,step,click,open,wait,expectText,hide,shortcut}=f
const book=join(root,'读书会.md'),moved=join(root,'二月读书会.md')
const other=join(root,'路线图.md'),last=join(root,'集合点.md')
const article='main article:not([aria-hidden])'
const first='周六下午出发。',second='在湖边集合。'
const original='# 读书会\n\n'+first+'\n\n'+second+'\n\n请带好书。'
const input='#note textarea',notice='#note .note-open'
try {
  await writeFile(book,original)
  await writeFile(other,'# 路线图\n\n从车站出发。')
  await writeFile(last,'# 集合点\n\n老车站。')
  await f.start(book)
  const {p,app}=f
  const inputSession=await p.context().newCDPSession(p)
  const preedit='shijian'
  const commit=()=>inputSession.send('Input.insertText',{text:'时间。'})
  const theme=async name=>{
    await click('header .aa')
    await click('[data-theme-name='+name+']')
    await f.key('Escape')
    await wait(name=>document.documentElement.dataset.theme===name,name)
  }
  const notes=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('moyue.annotations')||'[]'))
  const compose=async(line,text)=>{
    await f.select(line)
    await click('#selection .annotate')
    await p.fill(input,text)
    await p.locator(input).evaluate(el=>el.setSelectionRange(el.value.length,el.value.length))
    await inputSession.send('Input.imeSetComposition',{text:preedit,selectionStart:preedit.length,selectionEnd:preedit.length})
  }
  const checkDraft=async(text,target)=>{
    await expectText(notice,basename(target))
    assert.equal(await p.inputValue(input),text+preedit)
    assert.ok(await p.locator(input).evaluate(el=>el===document.activeElement && !!el.closest('dialog[open]')))
    assert.ok(await p.locator('#note').evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth &&
      dialog.getBoundingClientRect().bottom<=innerHeight && dialog.querySelector('[role=status]').offsetHeight>0))
  }
  await step('a repeated Finder open waits for composition and keeps the draft on a confirmed rename',async()=>{
    const draft='问一下具体'
    await theme('light')
    await f.resize(665,480)
    await compose(first,draft)
    await open(book)
    await checkDraft(draft,book)
    await rename(book,moved)
    await wait(path=>document.querySelector('#filename')?.title===path,moved)
    await expectText('#note .sheet-head small',basename(moved))
    await checkDraft(draft,moved)
    await f.screen('note-waiting-light')
    await p.dispatchEvent(input,'keydown',{key:'Enter',ctrlKey:true,isComposing:true})
    assert.deepEqual(await notes(),[])
    const updated=original+'\n\n已经预订场地。'
    await writeFile(moved,updated)
    await expectText('#external-update','结束当前操作后更新')
    await checkDraft(draft,moved)
    await commit()
    await shortcut('Enter')
    await hide('#note')
    await expectText(article,'已经预订场地。')
    await wait(()=>CSS.highlights.get('jade')?.size===1)
    const saved=await notes()
    assert.equal(saved.length,1)
    assert.equal(saved[0].path,moved)
    assert.equal(saved[0].note,draft+'时间。')
    assert.equal(saved[0].quote,first)
    assert.equal(await readFile(moved,'utf8'),updated)
  })
  await step('after cancel only the latest file opens and its latest text is read from disk',async()=>{
    const draft='取消后丢弃这段话'
    await f.resize(1100,760)
    await theme('paper')
    await compose(second,draft)
    await open(other)
    await checkDraft(draft,other)
    await open(last)
    await checkDraft(draft,last)
    await f.screen('note-waiting-paper')
    await writeFile(last,'# 集合点\n\n新车站。')
    assert.equal(await p.locator('#filename').getAttribute('title'),moved)
    await inputSession.send('Input.imeSetComposition',{text:'',selectionStart:0,selectionEnd:0})
    assert.equal(await p.inputValue(input),draft)
    await f.key('Escape')
    await expectText(article,'新车站。')
    assert.equal(await p.locator('.tab[data-path="'+other+'"]').count(),0)
    assert.equal((await notes()).length,1)
    assert.equal(await p.evaluate(draft=>JSON.stringify(localStorage).includes(draft),draft),false)
  })
  await step('an open that was already in flight rechecks the chosen file after saving a note',async()=>{
    // Delay the response to a real Finder event. Supply a different document
    // on the second read so a stale result is distinguishable from a reread.
    await f.resize(1440,920)
    await theme('dark')
    await app.evaluate(({ipcMain})=>{
      globalThis.requests=[]
      ipcMain.removeHandler('open')
      ipcMain.handle('open',(_,request)=>new Promise(resolve=>globalThis.requests.push({request,resolve})))
    })
    const pending=async()=>{
      const deadline=Date.now()+timeout
      while(!await app.evaluate(()=>globalThis.requests.length)) {
        if(Date.now()>=deadline) assert.fail('Expected an open request')
        await p.waitForTimeout(50)
      }
      assert.deepEqual(await app.evaluate(()=>globalThis.requests[0].request),{kind:'path',path:other})
    }
    const reply=text=>app.evaluate((_,file)=>globalThis.requests.shift().resolve({file,recent:[file.path]}),
      {path:other,name:basename(other),text,encoding:'UTF-8',modified:Date.now()})
    await open(other)
    await pending()
    const draft='核对出发'
    await compose('新车站。',draft)
    await reply('# 旧路线\n\n尚未确定。')
    await checkDraft(draft,other)
    await f.screen('note-waiting-dark')
    await commit()
    await shortcut('Enter')
    await pending()
    await reply('# 新路线\n\n向东走。')
    await expectText(article+' h1','新路线')
    const saved=await notes()
    assert.equal(saved.length,2)
    assert.equal(saved[0].path,last)
    assert.equal(saved[0].note,draft+'时间。')
    assert.equal(saved[0].quote,'新车站。')
  })
  await inputSession.detach()
  f.done()
  await f.stop()
} finally {await f.cleanup()}
