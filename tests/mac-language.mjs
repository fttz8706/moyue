// Intended for an unpackaged macOS development build. These checks exercise
// dispatch and exclusions. A person on a Mac still verifies the OS popovers,
// IME and the actual dictionary and correction choices before release.
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {fixture,editor} from './editor-fixture.mjs'

const f=await fixture('mac-language','en')
const {step,see,click,shortcut,key,expectText,wait}=f
const phrase='A sampple sentence for checking.'
const doc=join(f.dir,'Spelling.md')
const code=['# Review','','A sampple sentence for checking.','','A `primitivve` value,',
  'a [deccription](relative/linkk.md), /Users/Reader/Pathh and https://example.invalid/hello.','',
  '```js','const examplee = true','```','','    indentedword',''].join('\n')
const pref=async()=>JSON.parse(await readFile(join(f.profile,'localization.json'),'utf8'))
try {
  await writeFile(doc,code)
  await f.launch(doc)
  const p=f.p
  assert.equal(await p.evaluate(()=>window.reader.locale.textServices),true,
    'Use an unpackaged macOS development build with native text services.')
  await step('the selected passage is still active when Look Up reaches the system API',async()=>{
    await expectText('main p',phrase)
    await f.app.evaluate(({BrowserWindow})=>{
      const contents=BrowserWindow.getAllWindows()[0].webContents
      globalThis.lookups=[]
      // Never contact an OS or online dictionary with automated test data.
      contents.showDefinitionForSelection=()=>{
        globalThis.lookups.push(contents.executeJavaScript('getSelection().toString()'))
      }
    })
    await p.locator('main p').first().evaluate(el=>{
      const node=el.firstChild
      getSelection().setBaseAndExtent(node,2,node,9)
      el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))
    })
    await click('#selection [aria-label="Look Up Selection"]')
    await f.app.evaluate(async()=>{
      const values=await Promise.all(globalThis.lookups)
      if(values.length!==1 || values[0]!=='sampple') throw Error('Look Up received '+values)
    })
  })
  await step('typing checks are opt-in, and the native Edit menu only toggles the source editor',async()=>{
    await shortcut('e')
    await see(editor+'[spellcheck=false]')
    assert.equal((await pref()).spellcheck,false)
    await f.app.evaluate(({Menu})=>{
      const item=Menu.getApplicationMenu().items.find(i=>i.label==='Edit').submenu.items
        .find(i=>i.label==='Check Spelling While Typing')
      if(!item || item.checked) throw Error('Unexpected spelling menu state')
      item.click()
    })
    await see(editor+'[spellcheck=true]')
    assert.equal((await pref()).spellcheck,true)
    await wait(()=>document.querySelector('.cm-content [spellcheck=false]'))
    const rules=await p.locator(editor).evaluate(el=>{
      const result={}
      for(const word of ['sampple','deccription','primitivve','linkk','Pathh','example.invalid','examplee','indentedword']) {
        const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
        for(let node=walker.nextNode();node;node=walker.nextNode()) {
          if(node.data.includes(word)) result[word]=node.parentElement.closest('[spellcheck]')?.spellcheck
        }
      }
      return result
    })
    assert.deepEqual(rules,{sampple:true,deccription:true,primitivve:false,linkk:false,Pathh:false,
      'example.invalid':false,examplee:false,indentedword:false})
    assert.equal(await p.locator(editor).getAttribute('autocorrect'),'off')
    await shortcut('f')
    await see('.edit-find input[spellcheck=false]')
    await key('Escape')
  })
  await step('the settings checkbox updates the Edit menu without changing document text',async()=>{
    await shortcut(',')
    await see('#spell-check')
    assert.equal(await p.isChecked('#spell-check'),true)
    await click('#spell-check')
    await see(editor+'[spellcheck=false]')
    await key('Escape')
    assert.equal((await pref()).spellcheck,false)
    assert.equal(await f.app.evaluate(({Menu})=>Menu.getApplicationMenu().items.find(i=>i.label==='Edit')
      .submenu.items.find(i=>i.label==='Check Spelling While Typing').checked),false)
    await f.saved()
    await f.finish()
    assert.equal(await readFile(doc,'utf8'),code)
  })
  await f.stop()
  f.done()
} finally {await f.cleanup()}
