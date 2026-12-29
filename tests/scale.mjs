// Correctness checks at sizes where windowing, reuse and search filters are enabled.
// Durations depend on the host, so the separate benchmark measures speed.
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdir,mkdtemp,readFile,realpath,rm,stat,writeFile,utimes,rename} from 'node:fs/promises'
import {writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'

const dir=await realpath(await mkdtemp(join(tmpdir(),'moyue-scale-')))
const root=join(dir,'我的资料'),sub=join(root,'分类')
const nested=join(sub,'子目录.md')
const a=join(dir,'长文甲.md'),b=join(dir,'长文乙.md'),c=join(dir,'阅读摘要.md')
const book=name=>'# '+name+'\n\n'+Array.from({length:500},(_,i)=>
  '## '+name+' 第 '+i+' 节\n\n渡口清晨，竹林尽头的**小径**通向湖心岛。记录 '+i+'。 [回到开头](#'+name+')\n\n').join('')+
  '~~~js\nconst value = 4321\nconst last = 1\n~~~\n\n## '+name+' 末章\n\n最后一段。'
const article='main article:not([aria-hidden])'
const ctrl=process.platform==='darwin'?'Meta':'Control'
let app,p,passed=0
const errors=[]
const step=async(label,fn)=>{
  console.log('RUN',label)
  await fn()
  console.log('PASS',++passed,label)
}
const key=k=>p.keyboard.press(k)
const click=sel=>p.locator(sel).first().click()
const visible=sel=>p.locator(sel).first().waitFor()
const hidden=sel=>p.locator(sel).first().waitFor({state:'hidden'})
const title=async(name)=>p.waitForFunction(([s,name])=>document.querySelector(s+' h1')?.textContent===name,[article,name])
const open=async(file,name)=>{
  await app.evaluate(({dialog},path)=>{dialog.showOpenDialog=async()=>({filePaths:[path],canceled:false})},file)
  await click('[data-action=open]')
  await title(name)
}
const tab=path=>'.tab[data-path="'+path+'"]'
const activate=async(path,name)=>{await click(tab(path)+' button:nth-child(2)');await title(name)}
const resize=(w,h)=>app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(...size),[w,h])
const active=()=>p.evaluate(()=>document.activeElement.dataset.path)
async function select(section) {
  const block=p.locator(article+'>p').nth(section)
  await block.scrollIntoViewIfNeeded()
  await p.waitForTimeout(160)
  await block.evaluate(el=>{
    const node=el.firstChild
    getSelection().setBaseAndExtent(node,0,node,4)
    el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))
  })
  await visible('#selection')
}
async function search(term) {
  return p.evaluate(term=>window.reader.search(term,true,[]),term)
}
try {
  await mkdir(sub,{recursive:true})
  await mkdir('test-results',{recursive:true})
  await writeFile(nested,'# 初次访问\n\n匹配关键字')
  for(let i=0;i<1500;i++)writeFileSync(join(root,'随笔'+i+'.md'),'# 随笔 '+i+'\n\n笔记编号 '+i+' 结束')
  await writeFile(a,book('春日旅途'))
  await writeFile(b,book('秋日归来'))
  await writeFile(c,'# ExportOnly\n\n只保留本页。\n\n相邻\n\n段落\n\n末尾 **文字** 和 \x60代码\x60\n\n'+
    '> 引用中的**深层**文字\n\n| 树梢 | 清风 |\n| --- | --- |\n| 林间 | 小路 |\n')
  const args=[process.env.TEST_ASAR||'.','--user-data-dir='+join(dir,'settings'),c]
  if(process.platform==='linux')args.push('--no-sandbox','--disable-gpu')
  app=await _electron.launch({args,timeout:Number(process.env.MOYUE_TEST_TIMEOUT)||45000})
  p=await app.firstWindow()
  p.setDefaultTimeout(Number(process.env.MOYUE_TEST_TIMEOUT)||15000)
  p.on('pageerror',e=>errors.push(String(e)))
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  await title('ExportOnly')
  await step('windowed directory, distant keyboard targets, small-window resize and parent focus',async()=>{
    await app.evaluate(({dialog},path)=>{dialog.showOpenDialog=async()=>({filePaths:[path],canceled:false})},root)
    await hidden('#sidebar')
    await click('#show-side')
    await visible('#sidebar')
    await click('[data-action=folder]')
    await visible('.tree-file')
    assert.ok(await p.locator('.tree-row').count()<100)
    async function checkTreeHeight(expected) {
      await p.waitForFunction(height=>document.querySelector('#folders .tree-row').offsetHeight===height,expected)
      const actual=await p.locator('#folders').evaluate(host=>host.scrollHeight)
      // 1 root, 1 collapsed folder, 1,500 files, including all offscreen rows.
      assert.equal(actual,1502*expected)
    }
    await checkTreeHeight(34)
    await resize(665,480)
    await checkTreeHeight(30)
    await resize(1220,860)
    await checkTreeHeight(34)
    await p.locator('.tree-root .tree-folder').focus()
    await key('End')
    assert.equal(await active(),join(root,'随笔1499.md'))
    await key('Enter')
    await title('随笔 1499')
    await resize(665,480)
    await p.waitForTimeout(400)
    await visible('.tree-file[aria-current]')
    await p.locator('.tree-file[aria-current]').focus()
    await checkTreeHeight(30)
    await resize(1220,860)
    await checkTreeHeight(34)
    await p.waitForTimeout(250)
    assert.equal(await active(),join(root,'随笔1499.md'))
    assert.ok(await p.locator('.tree-file[aria-current]').evaluate(button=>{
      const item=button.getBoundingClientRect(),panel=document.querySelector('#folders').getBoundingClientRect()
      return item.bottom<=panel.bottom+1 && item.top>=panel.top-1
    }))
    await key('ArrowUp')
    assert.equal(await active(),join(root,'随笔1498.md'))
    await key('ArrowLeft')
    assert.equal(await active(),root)
    await key('ArrowRight')
    assert.equal(await active(),sub)
    await key('ArrowRight')
    await visible('.tree-file[data-path$="/子目录.md"]')
    await key('ArrowLeft')
    await hidden('.tree-file[data-path$="/子目录.md"]')
    await key('Home')
    assert.equal(await active(),root)
    await resize(1220,860)
  })
  await step('real search worker, cancel, change while collapsed, atomic save and fresh paths',async()=>{
    assert.deepEqual((await search('匹配关键字')).map(h=>h.path),[nested])
    assert.deepEqual((await search('笔记编号 1499 结束')).map(h=>h.path),[join(root,'随笔1499.md')])
    const query=await p.evaluate(async()=>{
      const stale=window.reader.search('笔记',true,[])
      window.reader.cancelSearch()
      const last=window.reader.search('笔记编号 777 结束',true,[])
      await stale
      return last
    })
    assert.equal(query[0].path,join(root,'随笔777.md'))
    await key(ctrl+'+Shift+k')
    await visible('#palette input')
    await p.fill('#palette input','笔记编号 1499 结束')
    await visible('#hits .hit mark:text-is("笔记编号 1499 结束")')
    // An uncommitted input method edit must not open a previous result.
    await p.evaluate(()=>{
      const input=document.querySelector('#palette input')
      input.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))
      input.value='次'
      input.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}))
      document.querySelector('#hits .hit button').click()
      input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,isComposing:true}))
    })
    assert.equal(await p.locator('#palette').isVisible(),true)
    await p.evaluate(()=>{
      const input=document.querySelector('#palette input')
      input.value='匹配关键字'
      input.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))
    })
    await visible('#hits .hit mark:text-is("匹配关键字")')
    await p.fill('#palette input','关键词')
    await p.fill('#palette input','笔记编号 17 结束')
    await visible('#hits .hit mark:text-is("笔记编号 17 结束")')
    await p.waitForTimeout(100)
    assert.equal(await p.locator('#hits .hit strong').textContent(),'随笔17.md')
    await key('Escape')
    await hidden('#palette')
    await writeFile(nested,'# 独特新词')
    await p.waitForFunction(async()=> (await window.reader.search('独特新词',true,[])).length===1,null,{polling:100})
    await writeFile(nested+'.swap','# 原子保存词')
    await rename(nested+'.swap',nested)
    await p.waitForFunction(async()=> (await window.reader.search('原子保存词',true,[])).length===1,null,{polling:100})
    assert.deepEqual(await search('独特新词'),[])
    await click('#refresh-folders')
    assert.equal((await search('原子保存词')).length,1)
    await p.hover('.tree-root')
    await click('.close-folder')
    await click('#remove-root')
    await hidden('#folder-panel')
    assert.deepEqual(await search('原子保存词'),[])
  })
  await step('windowed outline follows the final heading, nested branch folding and first section',async()=>{
    await open(a,'春日旅途')
    await hidden('#outline-panel')
    assert.ok(await p.locator('.toc-link').count()<100)
    await p.locator('main').evaluate(el=>el.scrollTop=el.scrollHeight)
    await visible('#percent:text-is("100%")')
    await click('#toggle-outline')
    await visible('.toc-row[aria-current] [title="春日旅途 末章"]')
    await click('#collapse')
    assert.equal(await p.locator('.toc-link').count(),1)
    await click('#collapse')
    await visible('.toc-row[aria-current] [title="春日旅途 末章"]')
    await p.locator('#outline').evaluate(el=>el.scrollTop=0)
    await click('.toc-link[title="春日旅途"]')
    await p.waitForFunction(()=>document.querySelector('main').scrollTop<5)
    await p.waitForTimeout(300)
    await visible('.toc-row[aria-current] [title="春日旅途"]')
  })
  await step('readable text index matches inline nodes, refreshes on line numbering and never joins paragraphs',async()=>{
    await key(ctrl+'+f')
    await p.fill('#find input','尽头的小径通向')
    await p.waitForFunction(()=>document.querySelector('#results').textContent==='1 / 500')
    await p.fill('#find input','4321')
    await p.waitForFunction(()=>document.querySelector('#results').textContent==='1 / 1')
    await click(article+' [title="行号"]')
    await p.waitForFunction(()=>[...CSS.highlights.get('current')][0].toString()==='4321')
    await key('Escape')
    await activate(c,'ExportOnly')
    await key(ctrl+'+f')
    await p.fill('#find input','相邻段落')
    await p.waitForFunction(()=>document.querySelector('#results').textContent==='无匹配')
    await p.fill('#find input','文字 和 代码')
    await p.waitForFunction(()=>document.querySelector('#results').textContent==='1 / 1')
    await p.fill('#find input','林间小路')
    await p.waitForFunction(()=>document.querySelector('#results').textContent==='无匹配')
    await p.fill('#find input','中的深层文字')
    await p.waitForFunction(()=>[...(CSS.highlights.get('current')||[])][0]?.toString()==='中的深层文字')
    await key('Escape')
  })
  await step('repeated highlights survive cached navigation, only active content is selected',async()=>{
    await activate(a,'春日旅途')
    await select(123)
    await click('#selection [data-color=jade]')
    await select(303)
    await click('#selection [data-color=honey]')
    await open(b,'秋日归来')
    assert.equal(await p.locator('main article').count(),2)
    assert.equal(await p.locator('main article[aria-hidden]').evaluate(el=>el.getBoundingClientRect().height),0)
    assert.equal(await p.evaluate(()=>CSS.highlights.has('honey')),false)
    await key(ctrl+'+a')
    const selection=await p.evaluate(()=>getSelection().toString())
    assert.match(selection,/秋日归来 末章/)
    assert.doesNotMatch(selection,/春日旅途/)
    await activate(a,'春日旅途')
    assert.ok(await p.evaluate(()=>{
      const first=[...CSS.highlights.get('jade')][0],second=[...CSS.highlights.get('honey')][0]
      return first.toString()==='渡口清晨'&&second.toString()==='渡口清晨'&&
        first.startContainer.parentElement.textContent.includes('记录 123')&&
        second.startContainer.parentElement.textContent.includes('记录 303')
    }))
    await click(tab(b)+' [title="关闭标签页"]')
    await hidden(tab(b))
    assert.equal(await p.locator('main article').count(),1)
  })
  await step('external same-size, same-mtime replacement is never masked by layout reuse',async()=>{
    await open(b,'秋日归来')
    const data=await stat(a)
    await writeFile(a,book('春日新篇'))
    await utimes(a,data.atime,data.mtime)
    assert.equal(data.size,(await stat(a)).size)
    await activate(a,'春日新篇')
    assert.equal(await p.locator(article+' h2').count(),501)
    await activate(b,'秋日归来')
    await key(ctrl+'+/')
    await visible(article+' pre.raw')
    await key(ctrl+'+/')
    await title('秋日归来')
    assert.ok(await p.locator('main article').count()<=2)
  })
  await step('inactive document excluded from HTML, print, and current-tab search',async()=>{
    await activate(c,'ExportOnly')
    assert.equal(await p.locator('main article').count(),2)
    const html=join(dir,'out.html')
    await app.evaluate(({dialog},filePath)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath})},html)
    await click('header [data-menu=export]')
    await click('#menu button:has-text("导出 HTML")')
    await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('已导出'))
    const text=await readFile(html,'utf8')
    assert.match(text,/ExportOnly/)
    assert.doesNotMatch(text,/秋日归来/)
    await p.emulateMedia({media:'print'})
    assert.equal(await p.locator('main article[aria-hidden]').evaluate(el=>getComputedStyle(el).display),'none')
    await p.emulateMedia({media:'screen'})
    const pdf=Buffer.from(await app.evaluate(async({BrowserWindow})=>[...await BrowserWindow.getAllWindows()[0].webContents.printToPDF({pageSize:'A4'})]))
    const pdfText=spawnSync('pdftotext',['-','-'],{input:pdf,encoding:'utf8'})
    if(!pdfText.error) {
      assert.match(pdfText.stdout,/ExportOnly/)
      assert.doesNotMatch(pdfText.stdout,/秋日归来/)
    }
    await key(ctrl+'+f')
    await p.fill('#find input','秋日归来')
    await p.waitForFunction(()=>document.querySelector('#results').textContent==='无匹配')
    await key('Escape')
    assert.equal(await readFile(b,'utf8'),book('秋日归来'))
    assert.deepEqual(errors,[])
  })
  await step('reuse only the previous text layout, discard older and media pages',async()=>{
    const third=join(dir,'第三篇长文.md'),media=join(dir,'长文含配图.md')
    await writeFile(third,book('雨过天晴'))
    await writeFile(media,book('雪中行')+'\n\n![窗外](https://example.invalid/cover.jpg)')
    await activate(a,'春日新篇')
    await p.locator(article).evaluate(el=>el.dataset.instance='first')
    await activate(b,'秋日归来')
    await activate(a,'春日新篇')
    assert.equal(await p.locator(article).getAttribute('data-instance'),'first')
    await activate(b,'秋日归来')
    await open(third,'雨过天晴')
    assert.equal(await p.locator('main article').count(),2)
    assert.equal(await p.locator('main article[data-instance]').count(),0)
    assert.equal(await p.locator('main article[aria-hidden] h1').textContent(),'秋日归来')
    await open(media,'雪中行')
    await visible(article+' .load-image')
    await activate(third,'雨过天晴')
    assert.equal(await p.locator('main article').count(),1)
    assert.equal(await p.locator('main .load-image').count(),0)
    assert.deepEqual(errors,[])
  })
  console.log(passed+' scale scenarios passed')
} catch(e) {
  await p?.screenshot({path:'test-results/scale-failure.png'}).catch(()=>{})
  console.error(errors)
  throw e
} finally {
  await app?.close()
  await rm(dir,{force:true,recursive:true})
}
