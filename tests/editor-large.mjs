// Run separately from the everyday editing suite. This exercises the full
// document size limit, including a checkpoint larger than the saved document.
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {fixture,editor} from './editor-fixture.mjs'

const f=await fixture('editor-large')
const {root,step,see,expectText,shortcut,insert,dirty,saved,paste}=f
const doc=join(root,'长文.md'),other=join(root,'另一个文件.md')
const original='# 长文\n\n'+('正文'.repeat(64)+'\n').repeat(8200)
const boundary=('山'.repeat(1023)+'\n\n\n').repeat(4096)
const bytes=Buffer.from(boundary)
const exact=async expected=>{
  const value=await readFile(doc)
  assert.equal(value.length,expected.length)
  assert.ok(value.equals(expected),'disk content differs from the requested revision')
}
try {
  assert.ok(original.length>1000000)
  assert.equal(bytes.length,12*1024*1024)
  await writeFile(doc,original)
  await writeFile(other,'# 另一份文件')
  await f.launch(doc)
  await step('more than a million source characters can be edited at the end and saved byte-for-byte',async()=>{
    await expectText('main h1','长文')
    await shortcut('e')
    await see('#writing[data-layout=source] .cm-content')
    assert.ok(await f.p.locator('.cm-line').count()<200)
    await f.p.focus(editor)
    await shortcut('a')
    await f.key('ArrowRight')
    await insert('终章 🍃')
    await dirty()
    await shortcut('s')
    await saved()
    await exact(Buffer.from(original+'终章 🍃'))
  })
  await step('paste and save exactly 12 MiB of Chinese Markdown',async()=>{
    await paste(boundary,true)
    await dirty()
    await shortcut('s')
    await saved()
    await exact(bytes)
    await assert.rejects(readFile(f.draft),{code:'ENOENT'})
    assert.ok(await f.p.locator('.cm-line').count()<200)
  })
  await step('one extra Chinese character keeps the buffer dirty, updates the draft and leaves the original intact',async()=>{
    await f.p.focus(editor)
    await shortcut('a')
    await f.key('ArrowRight')
    await insert('尾')
    await dirty()
    await shortcut('s')
    await expectText('.edit-notice','文档超过')
    await see('#writing[data-dirty=true][data-busy=false]')
    await exact(bytes)
    const snapshot=JSON.parse(await readFile(f.draft,'utf8'))
    assert.ok(snapshot.text===boundary+'尾')
    assert.equal(snapshot.cursor,boundary.length+1)
  })
  await step('the oversized draft survives a process kill and can be trimmed and saved normally',async()=>{
    await f.stop(true)
    await f.launch(other)
    await see(editor)
    await expectText('.edit-notice','已恢复')
    await see('bdi.edit-name:text-is("长文")')
    await f.p.focus(editor)
    await f.key('Backspace')
    await shortcut('s')
    await saved()
    await exact(bytes)
    await assert.rejects(readFile(f.draft),{code:'ENOENT'})
    assert.equal(await readFile(other,'utf8'),'# 另一份文件')
    await f.stop(true)
  })
  f.done()
} finally {await f.cleanup()}
