import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFile} from 'node:fs/promises'
import {fixture,editor} from './editor-fixture.mjs'

const f=await fixture('english-layout','en')
const {step,see,click,wait,expectText,open,key,shortcut,screen,resize}=f
const doc=join(f.dir,'Read me before your first trip to the coast — notes and references.md')
const book=['# The coast in winter','','A guide to the shore, with notes for readers.','',
  '## Getting there','','Follow the **shoreline** until you reach the old lighthouse.','',
  'https://example.invalid/'+'a'.repeat(160),'','## Gear','',
  '| Essentials | Optional |','| --- | --- |','| Walking shoes | A pair of binoculars |',
  '','```js','console.log("'+('x'.repeat(140))+'")','```',''].join('\n')
const popovers='.edit-popup:popover-open,#menu:not([hidden]),.stat-card:popover-open,dialog[open],#find:not([hidden])'
async function layout(selectors,stretch=false) {
  const errors=await f.p.evaluate(async([selectors,stretch])=>{
    await document.fonts.ready
    const bad=[]
    const text=new Map()
    const visible=el=>el.offsetWidth>0 && !el.closest('[hidden],[inert]')
    const containers=[...document.querySelectorAll(selectors)].filter(visible)
    if(stretch) {
      // Lengthen the generated UI text, leaving shortcuts, files, numeric
      // displays and editable fields intact. Always undo before interacting.
      const ctx=document.createElement('canvas').getContext('2d')
      for(const root of containers) {
        const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
        for(let node=walker.nextNode();node;node=walker.nextNode()) {
          const el=node.parentElement
          if(!visible(el) || text.has(node) || !/[A-Za-z]{3}/.test(node.data) ||
             el.closest('kbd,.keys,bdi,article,.cm-content,option,.tab,#filename,.edit-name')) continue
          ctx.font=getComputedStyle(el).font
          const width=ctx.measureText(node.data.trim()).width,extra=Math.ceil(width*.35/ctx.measureText('e').width)
          text.set(node,node.data)
          node.data+='e'.repeat(extra)
        }
      }
    }
    for(const root of containers) {
      const rect=root.getBoundingClientRect()
      if(rect.x<-.5 || rect.right>innerWidth+1 || root.scrollWidth>root.clientWidth+2)
        bad.push([root.id||root.className,'width',root.clientWidth,root.scrollWidth,Math.round(rect.left),Math.round(rect.right)])
      if(root.matches('dialog,.floating,.edit-popup,#find') && (rect.top<-.5||rect.bottom>innerHeight+1))
        bad.push([root.id||root.className,'height',Math.round(rect.top),Math.round(rect.bottom)])
      if(!stretch) for(const button of root.querySelectorAll('button')) {
        if(!visible(button)) continue
        const label=button.getAttribute('aria-label')||button.title||button.innerText.trim()
        if(!label) bad.push([root.id||root.className,'missing accessible name',button.outerHTML.slice(0,72)])
      }
    }
    for(const [node,value] of text) node.data=value
    return bad
  },[selectors,stretch])
  assert.deepEqual(errors,[],(stretch?'expanded ':'')+selectors+': '+JSON.stringify(errors))
}
try {
  await writeFile(doc,book)
  await f.launch()
  const p=f.p
  await step('narrow Home, Settings, appearance, enlarged interface labels and tab focus',async()=>{
    await resize(660,460)
    await see('#home-new')
    await wait(()=>document.querySelector('.home-cover')?.style.backgroundImage)
    await screen('en-narrow-home')
    const home='.home-top,.home-cover,.home-tabs,#sidebar .launch,#sidebar .library'
    await layout(home)
    await layout(home,true)
    await shortcut(',')
    await see('#ui-language')
    await layout(popovers)
    await layout(popovers,true)
    await screen('en-narrow-settings')
    await p.focus('#ui-language')
    await key('Tab')
    assert.equal(await p.evaluate(()=>document.activeElement.id),'pdf-paper')
    await key('Escape')
    await click('.home-top .aa')
    await see('[data-layout-choice=auto]')
    await layout(popovers)
    await layout(popovers,true)
    await key('Escape')
  })
  await step('long links wrap and wide tables and code retain local scrolling at maximum type size',async()=>{
    await open(doc)
    await expectText('main h1','The coast')
    await click('header .aa')
    for(let n=0;n<11;n++) await click('[data-size-delta="1"]')
    await key('Escape')
    await wait(()=>getComputedStyle(document.querySelector('main article')).fontSize==='28px')
    await layout('header,footer,main,main article')
    await screen('en-large-type')
    assert.ok(await p.locator('main pre code').evaluate(el=>el.scrollWidth>el.clientWidth))
    await shortcut('f')
    await layout(popovers)
    await key('Escape')
    await shortcut('0')
    for(const name of ['file','export','more']) {
      await click('header [data-menu='+name+']')
      await layout(popovers)
      await layout(popovers,true)
      await key('Escape')
    }
  })
  await step('file search and notes filters fit the minimum window',async()=>{
    for(const keyName of ['Shift+k','Shift+m']) {
      await shortcut(keyName)
      await see('#palette')
      await layout('#palette,#refine,.filters')
      await layout('#palette,#refine,.filters',true)
      await key('Escape')
    }
  })
  await step('compact editor keeps English commands reachable with expanded labels and 900 px split transition',async()=>{
    await shortcut('e')
    await see(editor)
    await shortcut('Alt+f')
    await see('.edit-replace')
    const editorRows='.edit-top,.edit-toolbar,.edit-footer,.edit-modes,.edit-find,.edit-find>div'
    for(const [width,height] of [[660,460],[899,585],[900,585],[1220,840]]) {
      await resize(width,height)
      await layout(editorRows)
      await layout(editorRows,true)
    }
    await key('Escape')
    await f.finish()
  })
  await step('a named draft remains editable in a narrow window and its confirmation wraps long names',async()=>{
    await resize(660,460)
    await shortcut('n')
    const input='input.edit-name'
    const name='Summer field notes – '+ 'Observations'.repeat(6)
    await p.fill(input,name)
    await key('Enter')
    await f.insert('Some notes')
    await f.dirty()
    for(const width of [660,781,900]) {
      await resize(width,460)
      await layout('.edit-top,.edit-title')
      assert.ok((await p.locator(input).boundingBox()).width>=80)
    }
    await resize(660,460)
    await click('#edit-done')
    await expectText('#edit-confirm h2',name)
    await layout('#edit-confirm')
    await f.choice('discard')
    await f.hide('#writing')
  })
  await f.stop()
  f.done()
} finally {await f.cleanup()}
