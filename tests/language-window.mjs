import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {fixture} from './editor-fixture.mjs'

const f=await fixture('language-window','en')
const {step,shortcut,see,hide,expectText,wait,open,click,key}=f
const file=join(f.dir,'The Bay 海湾.md')
const text='# Notebook\n\n'+Array.from({length:90},(_,i)=>'## Morning '+i+'\n\nA boat leaves the bay. 海上日出。').join('\n\n')
async function change(language) {
  await shortcut(',')
  await see('#ui-language')
  await f.p.selectOption('#ui-language',language)
  await see('#language-confirm')
  await click('[data-switch=apply]')
  await wait(language=>document.documentElement.lang===language &&
    window.reader?.locale.active===language &&
    !!document.querySelector('main article > *, #home:not([hidden])'),language)
}
try {
  await writeFile(file,text)
  await f.launch()
  await step('the first launch stays on Home when switching before any document is open',async()=>{
    await see('#home')
    await change('zh-CN')
    await see('#home')
    assert.equal(await f.p.locator('.tab').count(),0)
    await click('[data-action=guide]')
    await expectText('main h1','欢迎使用墨阅')
  })
  await step('the built-in guide changes language in place and stays out of Recents',async()=>{
    await change('en')
    await hide('#home')
    await expectText('main h1','Welcome to Moyue')
    await expectText('#filename','Getting Started.md')
    await wait(()=>document.querySelector('main img')?.naturalWidth>0)
    await shortcut('Shift+h')
    await see('#home')
    await expectText('#home','No recent documents')
    await key('Escape')
    await hide('#home')
  })
  await step('source mode, focus and the active document persist through a window reload',async()=>{
    await open(file)
    await expectText('#filename','The Bay 海湾.md')
    await shortcut('/')
    await see('main pre.raw')
    await shortcut('Shift+f')
    await see('body.focused main pre.raw')
    await change('zh-CN')
    await see('body.focused main pre.raw')
    assert.equal(await f.p.locator('main pre.raw').textContent(),text)
    await key('Escape')
    await see('body:not(.focused) main pre.raw')
    await shortcut('/')
    await expectText('main h1','Notebook')
    await change('en')
    await expectText('#filename','The Bay 海湾.md')
    await expectText('main h1','Notebook')
    assert.equal(await readFile(file,'utf8'),text)
  })
  await step('disabled launch restore never reopens stale tabs on Home during a language switch',async()=>{
    await shortcut(',')
    await f.p.locator('#menu label:has-text("Restore tabs") input').uncheck()
    await key('Escape')
    await f.stop()
    await f.launch()
    await see('#home')
    await see('html[lang=en]')
    await change('zh-CN')
    await see('#home')
    await key('Escape')
    await see('#home')
    assert.equal(await f.p.locator('.tab').count(),0)
    assert.equal(await f.p.locator('main h1').count(),0)
    assert.equal(await readFile(file,'utf8'),text)
    await f.stop()
  })
  f.done()
} finally {await f.cleanup()}
