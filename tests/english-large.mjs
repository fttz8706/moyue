// Separate from short editing tests to allow time for the packaged worker
// to start and to exercise the no-live-preview path on long manuscripts.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import {fixture,editor} from './editor-fixture.mjs'

const f=await fixture('english-large','en')
const {step,shortcut,see,paste,dirty,key,wait,insert,option,saved,expectText}=f
const source="Don’t stop. See [the map](https://example.invalid/map) and `code` continue.\n\n"
const parts=15000
const book=source.repeat(parts)
const draft=join(f.dir,'Book.md')
try {
  assert.ok(book.length>1000000)
  await f.launch()
  const p=f.p
  const language=await p.evaluate(()=>window.reader.locale.region)
  const formatted=n=>new Intl.NumberFormat(language).format(n)
  const count=async(n,selected=false)=>{
    const label=formatted(n)+' words'+(selected?' selected':'')
    await wait(expected=>[expected,'Count unavailable'].includes(document.querySelector('.edit-footer .word-count')?.textContent),label)
    assert.equal(await p.innerText('.edit-footer .word-count'),label)
  }
  await step('the bundled worker counts a million characters while the virtual editor stays editable',async()=>{
    await shortcut('n')
    await see(editor)
    await expectText('.edit-footer .word-count','0 words')
    await paste(book)
    await dirty()
    await count(parts*7)
    assert.ok(await p.locator('.cm-line').count()<200)
    await see('.edit-source[data-language=en]')
    assert.equal(await p.locator(editor).getAttribute('spellcheck'),'false')
    await p.focus(editor)
    await shortcut('a')
    await count(parts*7,true)
    await key('ArrowRight')
    await count(parts*7)
  })
  await step('stale counts cannot replace the newest result, and the worker never changes source or save data',async()=>{
    await insert('A')
    await insert(' small')
    await insert(' note.')
    await count(parts*7+3)
    await option(draft)
    await shortcut('s')
    await saved()
    assert.equal(await readFile(draft,'utf8'),book+'A small note.')
    await p.focus(editor)
    await shortcut('a')
    await insert('changed')
    await dirty()
    await expectText('.edit-footer .word-count','1 word')
    await shortcut('z')
    await key('ArrowRight')
    await count(parts*7+3)
    await saved()
  })
  await step('a pending count is canceled when the editor is discarded',async()=>{
    const inserted='\n\n'+source.repeat(1300)
    await insert(inserted)
    await dirty()
    assert.ok(await p.locator('.cm-line').count()<200)
    await shortcut('z')
    await saved()
    await insert(inserted)
    await dirty()
    await f.discard()
    await f.hide('#writing')
    await expectText('#count',formatted(parts*7+3)+' words')
    assert.equal(await readFile(draft,'utf8'),book+'A small note.')
    await f.stop()
  })
  f.done()
} finally {await f.cleanup()}
