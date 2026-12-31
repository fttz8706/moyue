import {reader} from './reader-fixture.mjs'
import {readFile,stat,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const f=await reader('backup'),g=await reader('backup-restored')
const path=join(f.root,'方案.md'),ref=join(f.root,'路线.md')
const json=join(f.root,'阅读备份.json'),other=join(f.root,'其他.json')
const quote='这条建议只在本机保存。',secret='和同事单独核对预算',anchor='岸边 63。'
const body='# 方案初稿\n\n'+quote+'\n\n出行提醒。\n\n'+
  Array.from({length:110},(_,i)=>'岸边 '+i+'。靠左行走，注意潮水。').join('\n\n')+'\n\n原文末尾不属于摘录。'
const marks=ctx=>ctx.p.evaluate(()=>JSON.parse(localStorage.getItem('moyue.annotations')||'[]'))
const storage=ctx=>ctx.p.evaluate(()=>['moyue.annotations','moyue.places','moyue.referencePlaces','positions'].map(k=>localStorage.getItem(k)))
const show=async ctx=>{
  await ctx.shortcut(',')
  await ctx.click('#menu [data-command=backup]')
  await ctx.see('#backup[open]')
}
const choose=async(ctx,file=json)=>{
  await ctx.option(file,'open')
  await ctx.click('#choose-backup')
}
const preview=async(ctx,file=json)=>{
  await choose(ctx,file)
  await ctx.see('#restore-backup')
}
const status='#backup [role=status]'
try {
  await writeFile(path,body)
  await writeFile(ref,'# 路线\n\n'+body)
  await f.start(path)
  const {step,click,expectText,shortcut,see,hide,p}=f
  let backup
  await step('export a private note, a bookmark and both reading positions without document text, drafts or search history',async()=>{
    await f.note(quote,secret)
    await f.select('出行提醒。')
    await shortcut('d')
    await f.wait(()=>JSON.parse(localStorage.getItem('moyue.annotations')).length===2)
    await f.option(f.root,'open')
    await shortcut('Alt+o')
    await p.locator('.tree-file[data-path="'+ref+'"]').click({modifiers:['Alt']})
    await see('#secondary h1')
    await f.scrollTo(anchor)
    await p.evaluate(()=>{
      const box=document.querySelector('#secondary')
      box.scrollTop=box.scrollHeight*.25
      localStorage.setItem('moyue.queries',JSON.stringify(['不备份此关键词']))
    })
    await f.wait(()=>Object.values(JSON.parse(localStorage.getItem('moyue.referencePlaces')||'{}'))[0]?.ratio>.1)
    await show(f)
    await expectText('#backup','未加密')
    await expectText('#backup','私人笔记')
    assert.deepEqual(await p.locator('#backup .backup-stats strong').allTextContents(),['1','1','1','1'])
    await f.screen('backup-overview')
    await f.option(json)
    await click('#save-backup')
    await hide('#backup')
    const text=await readFile(json,'utf8')
    assert.doesNotMatch(text,/不备份此关键词|原文末尾不属于摘录|moyue\.comparisons|settings/)
    assert.equal((await stat(json)).mode&0o777,0o600)
    backup=JSON.parse(text)
    assert.deepEqual(backup.annotations,await marks(f))
    assert.equal(backup.annotations.find(m=>m.note).note,secret)
    assert.ok(backup.places[path].anchor && backup.referencePlaces[ref].ratio>.1)
    assert.ok(backup.annotations.every(m=>!m.feedback))
  })
  await step('canceled dialogs, existing targets and unsafe extensions never overwrite a document or a backup',async()=>{
    const saved=await readFile(json,'utf8')
    await show(f)
    await click('#save-backup')
    await see('#save-backup:enabled')
    await f.option(path)
    await click('#save-backup')
    await expectText(status,'.json')
    await f.option(json)
    await click('#save-backup')
    await expectText(status,'已存在')
    await f.key('Escape')
    await hide('#backup')
    assert.equal(await readFile(path,'utf8'),body)
    assert.equal(await readFile(json,'utf8'),saved)
  })
  await step('corrupt archives, unrecognized versions and cancel leave the local data untouched',async()=>{
    const initial=await storage(f)
    await show(f)
    for(const [text,error] of [['{','损坏'],[JSON.stringify({...backup,version:3}),'不支持'],
      [JSON.stringify({...backup,annotations:[...backup.annotations,{id:'incomplete'}]}),'无效']]) {
      await writeFile(other,text)
      await choose(f,other)
      await expectText(status,error)
      await hide('#restore-backup')
    }
    await preview(f)
    await click('#backup .cancel')
    await hide('#backup')
    assert.deepEqual(await storage(f),initial)
  })
  await step('conflicts default to the local copy, replacements require confirmation and the resulting archive is idempotent',async()=>{
    const next=structuredClone(backup)
    next.annotations.find(m=>m.note).note='其他电脑上的版本'
    await writeFile(other,JSON.stringify(next))
    await show(f)
    await preview(f,other)
    await expectText(status,'冲突 1 条')
    assert.equal(await p.inputValue('#backup-conflicts'),'local')
    assert.ok(await p.isDisabled('#restore-backup'))
    await p.selectOption('#backup-conflicts','backup')
    await expectText('#backup','将替换本机冲突的 1 条记录')
    await f.resize(665,480)
    for(const theme of ['paper','dark','light']) {
      await p.evaluate(theme=>document.documentElement.dataset.theme=theme,theme)
      const fits=await p.evaluate(()=>{
        const box=document.querySelector('#backup')
        return box.scrollWidth<=box.clientWidth+1 && box.scrollHeight<=box.clientHeight+1 &&
          [...box.querySelectorAll('button,select')].every(el=>el.getBoundingClientRect().bottom<=innerHeight)
      })
      assert.ok(fits,'backup preview fits '+theme)
    }
    await f.screen('backup-preview')
    await click('#restore-backup')
    await hide('#backup')
    assert.deepEqual(await marks(f),next.annotations)
    await show(f)
    await preview(f,other)
    await expectText(status,'相同 4 条')
    assert.ok(await p.isDisabled('#restore-backup'))
    await f.key('Escape')
    await hide('#backup')
  })
  await step('restoring in place moves each visible pane to its own saved progress and repaints highlights',async()=>{
    const next=structuredClone(backup)
    next.annotations.find(m=>m.note).color='sky'
    next.places[path]={ratio:.12}
    next.referencePlaces[ref]={ratio:.73}
    await writeFile(other,JSON.stringify(next))
    await show(f)
    await preview(f,other)
    await see('#choose-backup:focus')
    await expectText(status,'冲突 3 条')
    await p.selectOption('#backup-conflicts','backup')
    await click('#restore-backup')
    await hide('#backup')
    await f.wait(()=>CSS.highlights.get('sky')?.size===1 && !CSS.highlights.get('jade')?.size)
    const ratios=await p.evaluate(()=>['main','#secondary'].map(selector=>{
      const box=document.querySelector(selector)
      return box.scrollTop/(box.scrollHeight-box.clientHeight)
    }))
    assert.ok(Math.abs(ratios[0]-.12)<.01 && Math.abs(ratios[1]-.73)<.01,'restored progress '+ratios)
    assert.equal(await readFile(path,'utf8'),body)
    assert.equal(await readFile(ref,'utf8'),'# 路线\n\n'+body)
  })
  f.done()
  await f.stop()

  await g.start()
  await g.step('a clean profile can restore from home without opening or authorizing paths listed in the backup',async()=>{
    await g.see('#home')
    await show(g)
    await preview(g)
    await g.expectText(status,'新增 4 条')
    await g.click('#restore-backup')
    await g.hide('#backup')
    assert.deepEqual(await marks(g),backup.annotations)
    for(const file of [path,ref]) assert.equal(await g.p.evaluate(path=>window.reader.peek(path),file),null)
    assert.equal(await g.p.evaluate(()=>localStorage.getItem('compare')),null)
    await g.hide('#home .home-row[title="'+path+'"]')
    await g.open(path)
    await g.expectText('main h1','方案初稿')
    await g.wait(()=>CSS.highlights.get('jade')?.size===1)
    const at=await g.height(anchor)
    assert.ok(Math.abs(at-34)<38,'original paragraph offset '+at)
    assert.deepEqual(await marks(g),backup.annotations)
    await g.stop()
    await g.start()
    await g.expectText('main h1','方案初稿')
    await g.wait(()=>CSS.highlights.get('jade')?.size===1)
    assert.equal(await g.p.evaluate(path=>window.reader.peek(path),ref),null)
    assert.deepEqual(await marks(g),backup.annotations)
  })
  await g.step('when reading memory is off the preview skips both panes, even on a matching restore',async()=>{
    await g.shortcut(',')
    await g.p.uncheck('#menu label:has-text("记住阅读位置") input')
    await g.click('#menu [data-command=backup]')
    await preview(g)
    await g.expectText(status,'跳过 2 条进度')
    await g.expectText('#backup','已关闭')
    assert.ok(await g.p.isDisabled('#restore-backup'))
    await g.key('Escape')
    await g.hide('#backup')
    assert.deepEqual((await storage(g)).slice(1),[null,null,null])
    assert.equal(await readFile(path,'utf8'),body)
    assert.equal(await readFile(ref,'utf8'),'# 路线\n\n'+body)
  })
  g.done()
  await g.stop()
} finally {
  await g.cleanup()
  await f.cleanup()
}
