import assert from 'node:assert/strict'
import {join} from 'node:path'
import {copyFile,readFile,writeFile} from 'node:fs/promises'
import {encode} from 'iconv-lite'
import {fixture,editor} from './editor-fixture.mjs'

const f=await fixture('editor-input')
const {root,step,click,see,hide,wait,expectText,shortcut,finish,option,dirty,saved,insert,paste,
  copy,open,choice,discard,screen,resize}=f
const read=path=>readFile(path,'utf8')
const doc=join(root,'在路上.md')
const openEdit=async path=>{
  await open(path)
  await expectText('#filename',path.split('/').at(-1))
  await shortcut('e')
  await see(editor)
}
const top=async()=>{await f.p.focus(editor);await shortcut('a');await f.key('ArrowLeft')}
const bottom=async()=>{await f.p.focus(editor);await shortcut('a');await f.key('ArrowRight')}
const menu=label=>f.app.evaluate(({Menu},label)=>{
  const items=Menu.getApplicationMenu().items.flatMap(i=>i.submenu?.items||[])
  const command=items.find(i=>i.label===label)
  if(!command) throw new Error('Missing item '+label)
  command.click()
},label)

try {
  await writeFile(doc,'# 走在路上\n\n落叶随风。\n')
  await f.launch(doc)
  const p=f.p
  await step('Chinese composition, literal Markdown and emoji commit once; undo/redo via Edit menu',async()=>{
    await menu('编辑当前文档')
    await see(editor)
    await bottom()
    const cdp=await p.context().newCDPSession(p)
    await cdp.send('Input.imeSetComposition',{text:'lin',selectionStart:3,selectionEnd:3})
    await cdp.send('Input.imeSetComposition',{text:'林间',selectionStart:2,selectionEnd:2})
    await cdp.send('Input.insertText',{text:'林间小径'})
    await cdp.detach()
    await expectText(editor,'林间小径')
    await insert(' 🍂')
    await dirty()
    assert.equal(await copy(),'# 走在路上\n\n落叶随风。\n林间小径 🍂')
    await paste('全新内容',true)
    await expectText(editor,'全新内容')
    await menu('撤销')
    await expectText(editor,'林间小径')
    await menu('重做')
    await expectText(editor,'全新内容')
    await menu('保存')
    await saved()
    await finish()
    await expectText('main article','全新内容')
    assert.equal(await read(doc),'全新内容')
  })
  await step('UTF-16, BOM, GB18030 and original CRLF line breaks survive real renderer-to-disk round trips',async()=>{
    const original='第一行：你好\r\n第二行：春天\r\n'
    const changed='第一行：往事\r\n第二行：冬天\r\n'
    const formats=[
      ['UTF-8 BOM',v=>Buffer.from('\ufeff'+v)],
      ['UTF-16LE',v=>Buffer.from('\ufeff'+v,'utf16le')],
      ['UTF-16BE',v=>Buffer.from('\ufeff'+v,'utf16le').swap16()],
      ['GB18030',v=>encode(v,'gb18030')]
    ]
    for(const [name,bytes] of formats) {
      const path=join(root,name+'.md')
      await writeFile(path,bytes(original))
      await openEdit(path)
      await expectText('.edit-encoding',name)
      await expectText('.edit-encoding','CRLF')
      assert.equal(await copy(),original.replaceAll('\r\n','\n'))
      await paste(changed.replaceAll('\r\n','\n'),true)
      await dirty()
      await shortcut('s')
      await saved()
      assert.deepEqual(await readFile(path),bytes(changed))
      await finish()
      await expectText('main article','第二行：冬天')
    }
  })
  await step('mixed line endings require confirmation and can be canceled without any disk changes',async()=>{
    const path=join(root,'混合换行.md'),body='一\r\n二\r\n三\n'
    await writeFile(path,body)
    await openEdit(path)
    await expectText('.edit-notice','换行符')
    await bottom()
    await insert('四')
    await shortcut('s')
    await choice('cancel')
    await see('#writing[data-dirty=true][data-busy=false]')
    assert.equal(await read(path),body)
    await shortcut('s')
    await choice('confirm')
    await saved()
    assert.equal(await read(path),'一\r\n二\r\n三\r\n四')
    await finish()
  })
  await step('source and preview stay aligned on scroll in both directions and after a font-size change',async()=>{
    const path=join(root,'滚动.md')
    const long=Array.from({length:100},(_,i)=>'## 第 '+(i+1)+' 节\n\n'+('春天的林间小道，树影婆娑。').repeat(2+i%3)+
      (i%5?'':'\n\n> 静坐片刻，看看山色。\n\n```js\nlet i = '+i+'\n```')).join('\n\n')
    await writeFile(path,long)
    await openEdit(path)
    await resize(1190,800)
    await click('button[data-layout=both]')
    await see('.edit-preview h2')
    const scroll=(selector,ratio)=>p.locator(selector).evaluate((el,r)=>{el.scrollTop=(el.scrollHeight-el.clientHeight)*r},ratio)
    const near=(selector,target)=>wait(([s,r])=>{
      const el=document.querySelector(s)
      return Math.abs(el.scrollTop/(el.scrollHeight-el.clientHeight)-r)<.08
    },[selector,target])
    await scroll('.cm-scroller',.47)
    await near('.edit-preview',.47)
    await scroll('.edit-preview',.73)
    await near('.cm-scroller',.73)
    await shortcut('=')
    await scroll('.cm-scroller',1)
    await near('.edit-preview',1)
    await shortcut('0')
    await top()
    await near('.edit-preview',0)
    await finish()
    assert.equal(await read(path),long)
  })
  await step('large-document editing uses a virtual viewport and explicit preview refresh without changing the file',async()=>{
    const path=join(root,'大稿.md')
    const long='# 大稿\n\n'+'山河有信，风月无边。'.repeat(40)+'\n\n'+Array.from({length:660},(_,i)=>
      '第 '+i+' 段　'+'沿途的风景写在纸上。'.repeat(37)).join('\n\n')
    assert.ok(long.length>220000)
    await writeFile(path,long)
    await openEdit(path)
    await see('#writing[data-layout=source]')
    assert.ok(await p.locator('.cm-line').count()<160)
    await click('button[data-layout=both]')
    await expectText('.edit-preview h1','大稿')
    await top()
    await insert('试')
    await dirty()
    await see('.edit-refresh')
    await click('.edit-refresh')
    await hide('.edit-refresh')
    await expectText('.edit-preview article','试# 大稿')
    await discard()
    assert.equal(await read(path),long)
  })
  await step('code, formula, local image, tasks, HTML cleanup and source use the reading renderer',async()=>{
    const path=join(root,'渲染.markdown')
    await copyFile('src/mountains.webp',join(root,'mountains.webp'))
    const content='---\ntitle: 测试\n---\n\n# 一章\n\n$E = mc^2$\n\n![山](mountains.webp)\n\n- [x] 出门\n\n```js\nlet value = true\n```\n\n<script>bad()</script>'
    await writeFile(path,content)
    await openEdit(path)
    await click('button[data-layout=both]')
    await see('.edit-preview .katex')
    await see('.edit-preview .hljs-keyword')
    await see('.edit-preview article input[disabled]:checked')
    await wait(()=>document.querySelector('.edit-preview article img')?.naturalWidth>0)
    assert.equal(await p.locator('.edit-preview script').count(),0)
    await screen('editor-media')
    await finish()
    await see('main .katex')
    assert.equal(await read(path),content)
  })
  await step('new document menu, empty save, Unicode filename, copy and session history persist on restart',async()=>{
    await menu('新建 Markdown')
    await see(editor)
    const empty=join(root,'第一篇 🌿.md')
    await option(empty)
    await shortcut('s')
    await see('bdi.edit-name:text-is("第一篇 🌿")')
    assert.equal(await read(empty),'')
    await insert('# 第一篇 🌿')
    await dirty()
    const target=join(root,'留档.md')
    await option(target)
    await shortcut('Shift+s')
    await saved()
    await finish()
    await expectText('#filename','留档.md')
    await f.stop()
    await f.launch()
    await expectText('#filename','留档.md')
    await see('main h1')
    await hide('#writing')
    assert.equal(await read(empty),'')
    assert.equal(await read(target),'# 第一篇 🌿')
  })
  await f.stop()
  f.done()
} finally {await f.cleanup()}
