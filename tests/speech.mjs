import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {reader} from './reader-fixture.mjs'

const f=await reader('speech')
const {step,start,see,hide,click,select,note,wait,root,expectText,scrollTo,shortcut}=f
const book=join(root,'一条河.md'),other=join(root,'远方.md')
const long='无风的湖面'.repeat(96)+'。'
const body='# 一条河\n\n开头。清晨的**第一**班船。 Hello there! 未选内容。\n\n'+long+
  '\n\n## 合起的章节\n\n不应读到这段。\n\n## 对岸\n\n<details><summary>路线</summary>详细地址不公开。</details>\n\n'+
  Array.from({length:82},(_,i)=>'沿河步行'+i+'。再走一步。').join('\n\n')
const readHere=async(duringLoad)=>{
  await click('[data-menu=more]')
  const item='#menu [data-command=readAloud]'
  if(!duringLoad) return click(item)
  // Keep the simulated race in one renderer turn. The test driver round trip
  // can outlast the application's real timeout for loading local voices.
  const waiting=await f.p.locator(item).evaluate((button,action)=>{
    button.click()
    const bar=document.querySelector('#speech')
    const waiting=!bar.hidden && bar.querySelector('[title=暂停朗读]').disabled
    if(action==='stop') bar.querySelector('[title=停止朗读]').click()
    queueMicrotask(()=>speechSynthesis.local())
    return waiting
  },duringLoad)
  assert.equal(waiting,true)
}
const line='#speech button:first-of-type'
const stop='#speech [title=停止朗读]'
const replay=()=>click('#selection [title=朗读选文]')
try {
  await writeFile(book,body)
  await writeFile(other,'# 远方\n\n下一站。')
  await start(book)
  const {p}=f
  await see('main h1')
  await p.evaluate(()=>{
    class Engine extends EventTarget {
      queue=[]
      actions=[]
      voices=[{localService:false,lang:'zh-CN',default:true,name:'网络语音'}]
      local() {
        this.voices.push({localService:true,lang:'en-US',name:'Local'},{localService:true,lang:'zh-CN',name:'中文'})
        this.dispatchEvent(new Event('voiceschanged'))
      }
      getVoices() {return this.voices}
      speak(u) {this.queue.push(u);u.onstart?.()}
      pause() {this.actions.push('pause')}
      resume() {this.actions.push('resume')}
      cancel() {this.actions.push('stop')}
    }
    Object.defineProperty(window,'speechSynthesis',{value:new Engine()})
    Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class {constructor(text){this.text=text}}})
  })
  const finish=()=>p.evaluate(()=>speechSynthesis.queue.at(-1).onend())
  const heard=()=>p.evaluate(()=>speechSynthesis.queue.map(m=>[m.text,m.voice.name]))
  const highlight=()=>p.evaluate(()=>[...CSS.highlights.get('spoken')][0].toString())
  const actions=()=>p.evaluate(()=>speechSynthesis.actions)
  const scroll=()=>p.evaluate(()=>document.querySelector('main').scrollTop)
  await step('no online fallback when no local voice is installed, or if the request was stopped while waiting',async()=>{
    await select('清晨')
    await replay()
    await expectText('#toast','没有可用的本机语音')
    await hide('#speech')
    await readHere('stop')
    assert.deepEqual(await heard(),[])
    await hide('#speech')
  })
  await step('selected inline text switches local voices, follows pause and resume, never follows a manual scroll',async()=>{
    await note('清晨','个人批注，不朗读')
    await p.locator('main article p').first().evaluate(p=>{
      getSelection().setBaseAndExtent(p.firstChild,3,p.lastChild,p.lastChild.data.indexOf(' 未选'))
      p.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))
    })
    await replay()
    await expectText(line,'清晨的第一班船。')
    assert.equal(await highlight(),'清晨的第一班船。')
    await p.focus('main')
    await f.key('F6')
    await see('#speech [aria-label=暂停朗读]:focus')
    await f.key('Enter')
    await see('#speech [aria-label=继续朗读]:focus')
    await f.screen('reader-speech')
    await f.key('Enter')
    assert.deepEqual((await actions()).slice(-2),['pause','resume'])
    await scrollTo('沿河步行60。')
    const y=await scroll()
    await finish()
    await expectText(line,'Hello there!')
    assert.equal(await highlight(),'Hello there!')
    assert.equal(await scroll(),y)
    await click(line)
    await wait(()=>document.querySelector('main').scrollTop<300)
    await finish()
    await hide('#speech')
    assert.deepEqual(await heard(),[['清晨的第一班船。','中文'],['Hello there!','Local']])
    assert.equal(await p.evaluate(()=>CSS.highlights.has('spoken')),false)
  })
  await step('long sentences continue from the visible paragraph and omit folded text, controls, notes and closed details',async()=>{
    await click('main h2:first-of-type button')
    await scrollTo('无风的湖面',20)
    await readHere()
    await expectText(line,'无风的湖面')
    for(let n=0;n<10 && !(await p.textContent(line)).includes('沿河步行');n++) await finish()
    assert.equal((await heard()).slice(2).map(m=>m[0]).join(''),long+'合起的章节对岸路线沿河步行0。')
    await click(stop)
    const length=(await heard()).length
    await finish()
    assert.equal((await heard()).length,length)
    await hide('#speech')
    assert.equal(await readFile(book,'utf8'),body)
  })
  await step('stop on a file switch, ignore old callbacks, recover after an error, stop even for a deferred external change',async()=>{
    await scrollTo('沿河步行61。',20)
    await readHere()
    await expectText(line,'沿河步行61。')
    await f.open(other)
    await see('main h1:text-is("远方")')
    await hide('#speech')
    assert.equal((await actions()).at(-1),'stop')
    await readHere()
    await p.evaluate(()=>speechSynthesis.queue.at(-2).onend())
    await expectText(line,'远方')
    await p.evaluate(()=>speechSynthesis.queue.at(-1).onerror())
    await hide('#speech')
    await expectText('#toast','朗读中断')
    await readHere()
    await shortcut('f')
    await see('#find')
    await writeFile(other,'# 已更新\n\n新的文字。')
    await hide('#speech')
    assert.equal((await actions()).at(-1),'stop')
    await f.key('Escape')
    await see('main h1:text-is("已更新")')
    await readHere()
    await shortcut('Shift+h')
    await see('#home')
    await hide('#speech')
  })
  await step('late voices start one sentence, end during pause waits, page shutdown cancels further speech',async()=>{
    await f.key('Escape')
    await see('main h1:text-is("已更新")')
    await p.evaluate(()=>{speechSynthesis.voices=[]})
    const count=(await heard()).length
    await readHere('ready')
    await expectText(line,'已更新')
    await click('#speech [title=暂停朗读]')
    await finish()
    assert.equal((await heard()).length,count+1)
    await click('#speech [title=继续朗读]')
    await expectText(line,'新的文字。')
    await p.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')))
    await hide('#speech')
    await finish()
    assert.equal((await heard()).length,count+2)
    assert.equal((await actions()).at(-1),'stop')
    assert.equal(await p.evaluate(()=>CSS.highlights.has('spoken')),false)
  })
  f.done()
  await f.stop()
} finally {await f.cleanup()}
