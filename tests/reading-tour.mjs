import {reader} from './reader-fixture.mjs'
import {join,resolve} from 'node:path'
import {mkdir,readFile,writeFile,stat} from 'node:fs/promises'
import assert from 'node:assert/strict'

const base=resolve('examples')
const shots=resolve('test-results/reading-tour')
await mkdir(shots,{recursive:true})
const f=await reader('reading-tour')
const {start,root,resize,expectText,see,hide,click,shortcut,key,scrollTo,height,wait}=f
const file='春日市集方案.md'
const path=join(root,file)
const a=await readFile(join(base,'初稿',file),'utf8')
const c=await readFile(join(base,'修订稿',file),'utf8')
try {
  await writeFile(path,a)
  const before=(await stat(path)).mtimeMs
  await start(path)
  const {p}=f
  await resize(1220,840)
  const screen=async s=>{
    await p.mouse.move(3,3)
    await hide('#toast')
    await p.waitForTimeout(450)
    await p.screenshot({path:join(shots,s+'.png')})
  }
  async function note(text,value,feedback=true) {
    await scrollTo(text,180)
    await f.note(text,value,feedback)
  }
  await f.step('open the proposal, follow the sign footnote and resume',async()=>{
    await screen('01-单篇阅读')
    const sentence='相邻摊位共用一块手写招牌'
    await scrollTo(sentence,180)
    const top=await height(sentence)
    await click('main a[href="#fn1"]')
    await wait(()=>document.querySelector('main .footnote-backref').getBoundingClientRect().top<innerHeight)
    await shortcut('[')
    assert.ok(Math.abs((await height(sentence))-top)<33)
  })
  const target='服务台往里退两米'
  let orig
  await f.step('annotate without changing the original',async()=>{
    await note('预算合计 8 万元，含场地与物料。','请拆出场地费和物料费，列出估算依据。')
    await note('河岸仓库可以容纳 18 个标准摊位','周五和财务过一遍。',false)
    await note('降雨时将全部摊位移入大厅。','请核对大厅容量，写明无法全部迁入时的安排。')
    await note('原计划在北门临时增设两个户外摊位，供未报到的摊主备用。','如果下雨，临时摊位怎样安排？')
    await click('#toggle-outline')
    await scrollTo(target,236)
    orig=await height(target)
    assert.equal((await stat(path)).mtimeMs,before)
    assert.equal(await readFile(path,'utf8'),a)
  })
  await f.step('review all three changes and return to the fourth section',async()=>{
    await writeFile(path,c)
    await expectText('.change-entry','3 处更新')
    assert.ok(Math.abs((await height(target))-orig)<33)
    await screen('02-读到一半收到更新')
    await click('.change-entry')
    await click('#changes [title=下一处]')
    await see('main tr[data-change=edit]')
    await click('.change-before')
    await expectText('#change-details','合并估算')
    await screen('03-核对预算')
    await key('Escape')
    await click('#changes [title=下一处]')
    await expectText('.change-status','此处删去 1 段')
    await wait(()=>document.querySelector('#outline [aria-current] .toc-link')?.textContent==='五、雨天预案')
    await click('.change-before')
    await expectText('#change-details','临时增设')
    await screen('04-核对删除')
    await key('Escape')
    await click('.change-back')
    assert.ok(Math.abs((await height(target))-orig)<33)
  })
  await f.step('copy two verified comments without the private note and stale quote',async()=>{
    await shortcut('Shift+m')
    await click('#open-feedback')
    await expectText('#copy-feedback','复制 2 条反馈')
    await expectText('#feedback [role=status]','1 条原句待确认')
    await screen('05-复制反馈')
    const text=await p.textContent('#feedback-preview')
    assert.doesNotMatch(text,/财务过一遍|如果下雨/)
    await click('#copy-feedback')
    await expectText('#feedback [role=status]','已复制 2 条反馈')
    assert.equal(await f.clip(),text)
    await key('Escape')
  })
  await f.step('review the same file in focus mode and with a dark theme',async()=>{
    await click('header .aa')
    await click('[data-theme-name=paper]')
    await click('[data-width="720"]')
    await click('[data-font-name=serif]')
    await key('Escape')
    await shortcut('Shift+f')
    await see('#focus-title')
    await scrollTo(target,236)
    await screen('06-暖纸专注')
    await key('Escape')
    await click('header .aa')
    await click('[data-theme-name=dark]')
    await click('[data-font-name=sans]')
    await key('Escape')
    await resize(920,675)
    await click('.change-entry')
    await click('#changes [title=下一处]')
    await wait(()=>!!document.querySelector('tr[data-change=edit]'))
    await screen('07-深色阅读')
    assert.equal(await readFile(path,'utf8'),c)
  })
  f.done()
  await f.stop()
} finally {await f.cleanup()}
