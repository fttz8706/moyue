import {localizeProfile} from './locale-fixture.mjs'
import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { mkdir,mkdtemp,realpath,writeFile,readFile,copyFile,rm,rename } from 'node:fs/promises'
const dir=await realpath(await mkdtemp(join(tmpdir(),'moyue-folder-ui-')))
const root=join(dir,'山水游记')
const sub=join(root,'江南行记')
const other=join(dir,'读书笔记')
const nested=join(sub,'湖畔清晨.md')
const output=resolve('test-results')
const ctrl=process.platform==='darwin'?'Meta':'Control'
await mkdir(output,{recursive:true})
await mkdir(sub,{recursive:true})
await mkdir(other)
await writeFile(join(root,'目录.md'),'# 旅行目录\n\n[晨光](江南行记/湖畔清晨.md)')
await writeFile(join(root,'出发清单.MD'),'# 出发清单')
await writeFile(join(root,'关于这本游记.markdown'),'# 关于')
await writeFile(join(root,'草稿.txt'),'# 不展示')
await writeFile(join(root,'其他.pdf'),'not a document')
await writeFile(join(other,'阅读计划.md'),'# 阅读计划')
await writeFile(join(sub,'雨中访茶.md'),'# 雨中访茶')
await writeFile(join(sub,'渡口随笔.md'),'# 渡口随笔')
await writeFile(join(sub,'图片.png'),'test')
await copyFile('src/mountains.webp',join(sub,'湖.webp'))
const content=`# 湖畔清晨

天刚亮，湖面还笼着一层薄雾。沿石阶走到水边，正好看见一叶小舟从对岸驶来。

![远山](湖.webp)

> 行到水穷处，坐看云起时。　—— 王维《终南别业》

## 初见远山

日头从山谷升起，几只白鹭掠过松梢。船夫收了篙，让小船顺着水流慢慢漂。

## 沿湖而行

小路绕过一片茶园，转弯就是渡口。

## 归途

傍晚再来时，岸边已经亮起了灯。`
await writeFile(nested,content)

let app,p,n=0
const errors=[]
const step=async (name,fn)=>{
  console.log('RUN',name)
  await fn()
  console.log('PASS',++n,name)
}
async function start(launchPath) {
  const args = [process.env.TEST_ASAR || '.', '--user-data-dir='+join(dir,'profile')]
  if (process.platform==='linux') args.push('--no-sandbox','--disable-gpu')
  if (launchPath) args.push(launchPath)
  await localizeProfile(args)
  app=await _electron.launch({args,timeout:Number(process.env.MOYUE_TEST_TIMEOUT)||20000})
  p=await app.firstWindow()
  p.setDefaultTimeout(Number(process.env.MOYUE_TEST_TIMEOUT)||6500)
  p.on('pageerror',e=>errors.push(e.message))
  await p.waitForSelector('main article h1, #home:not([hidden])')
  if(!launchPath && await p.locator('#home').isVisible()) await p.locator('#home .home-top button:has-text("快速入门")').click()
  if(!launchPath) await p.waitForSelector('main article h1')
}
const stop=async()=>{await app.close();app=null}
const choose=paths=>app.evaluate(({dialog},paths)=>{
  dialog.showOpenDialog=async(_win,options)=>{
    if (!options.properties.includes('openDirectory') || !options.properties.includes('multiSelections'))
      throw new Error('folder picker flags')
    return {filePaths:paths,canceled:!paths.length}
  }
},paths)
const visible=selector=>p.locator(selector).first().waitFor({state:'visible'})
const hidden=selector=>p.locator(selector).first().waitFor({state:'hidden'})
const click=selector=>p.locator(selector).first().click()
const row=path=>'#folders [data-path="'+path+'"]'
const open='[data-action=folder]'
const title=async text=>p.waitForFunction(t=>document.querySelector('article h1')?.textContent===t,text)
const size=(width,height)=>app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(...size),[width,height])
const screen=name=>p.screenshot({path:join(output,name+'.png')})
async function drop(paths){
  const client=await p.context().newCDPSession(p)
  for(const type of ['dragEnter','dragOver','drop'])
    await client.send('Input.dispatchDragEvent',{type,x:350,y:300,data:{items:[],files:paths,dragOperationsMask:1}})
  await client.detach()
}

try{
  await start()
  await step('cancel keeps guide and no empty panel',async()=>{
    await choose([])
    await click(open)
    await hidden('#folder-panel')
    await title('欢迎使用墨阅')
  })
  await step('multi-select roots, filter non-Markdown at root, subfolder loads on demand',async()=>{
    await choose([root,other])
    await click(open)
    await visible(row(join(other,'阅读计划.md')))
    await visible(row(sub))
    await hidden(row(nested))
    await title('欢迎使用墨阅')
    assert.equal(await p.locator('.tree-root').count(),2)
    assert.equal(await p.locator('.tree-file').count(),4)
    assert.doesNotMatch(await p.locator('#folders').innerText(),/txt|png|pdf|webp/i)
  })
  await step('navigate nested Markdown, show relative images and active file, independent outline',async()=>{
    await click(row(other))
    await click(row(sub))
    await click(row(nested))
    await title('湖畔清晨')
    await visible(row(nested)+'[aria-current=page]')
    await p.waitForFunction(()=>document.querySelector('article img')?.naturalWidth>0)
    assert.equal(await p.locator('.toc-link').count(),4)
    assert.doesNotMatch(await p.locator('#folders').innerText(),/txt|png|pdf|webp/i)
    await p.waitForTimeout(600)
    await screen('folders')
    await click('#toggle-outline')
    await hidden('#outline')
    await visible(row(nested))
    await click('#toggle-outline')
    await visible('#outline')
  })
  await step('root and nested disclosure preserve other states and current article',async()=>{
    await click(row(root))
    await hidden(row(sub))
    await title('湖畔清晨')
    await click(row(root))
    await visible(row(nested))
    await click(row(sub))
    await hidden(row(nested))
    await visible(row(join(root,'目录.md')))
    await click('#fold-folders')
    await hidden('.tree-file')
    await click('#fold-folders')
    await visible(row(join(other,'阅读计划.md')))
    await hidden(row(nested))
    await click(row(sub))
    await visible(row(nested))
  })
  await step('add, rename, delete and extension changes update only the visible Markdown rows',async()=>{
    const temp=join(sub,'新增.md')
    const temp2=join(sub,'改名.MARKDOWN')
    await writeFile(temp,'# 新增')
    await visible(row(temp))
    await rename(temp,temp2)
    await visible(row(temp2))
    await hidden(row(temp))
    await rename(temp2,temp+'.txt')
    await hidden(row(temp2))
    await hidden(row(temp+'.txt'))
    await writeFile(temp,'# test')
    await visible(row(temp))
    await rm(temp)
    await hidden(row(temp))
    await title('湖畔清晨')
  })
  await step('keyboard folder picker reopens hidden sidebar, deduplicates and preserves article',async()=>{
    await choose([root])
    await click('aside [data-action=sidebar]')
    await hidden('#sidebar')
    await p.keyboard.press(ctrl+'+Alt+o')
    await visible('#sidebar')
    await visible(row(nested))
    assert.equal(await p.locator('.tree-root').count(),2)
    await title('湖畔清晨')
  })
  await step('file navigation follows links, back and forward update the tree selection',async()=>{
    const index=join(root,'目录.md')
    await click(row(index))
    await title('旅行目录')
    await click('article a')
    await title('湖畔清晨')
    await visible(row(nested)+'[aria-current=page]')
    await click('[data-action=back]')
    await visible(row(index)+'[aria-current=page]')
    await click('[data-action=forward]')
    await visible(row(nested)+'[aria-current=page]')
  })
  await step('keyboard navigation, expand, parent, and open a file',async()=>{
    await p.locator(row(sub)).focus()
    await p.keyboard.press('ArrowLeft')
    await hidden(row(nested))
    await p.keyboard.press('ArrowRight')
    await visible(row(nested))
    await p.keyboard.press('ArrowRight')
    assert.equal(await p.evaluate(()=>document.activeElement.textContent),'渡口随笔.md')
    await p.keyboard.press('ArrowDown')
    await p.keyboard.press('Enter')
    await title('湖畔清晨')
    await p.waitForFunction(()=>document.activeElement.textContent==='湖畔清晨.md')
    await p.keyboard.press('ArrowLeft')
    assert.equal(await p.evaluate(()=>document.activeElement.textContent),'江南行记')
  })
  await step('compact window, long tree scrolls without hiding outline and bottom actions',async()=>{
    await size(665,480)
    await p.waitForTimeout(300)
    assert.ok(await p.evaluate(()=>['#folders','#outline','#brandbar'].every(s=>{
      const r=document.querySelector(s).getBoundingClientRect()
      return r.top>=0 && r.bottom<=innerHeight && r.height>22
    })))
    await click(row(join(other,'阅读计划.md')))
    await title('阅读计划')
    await p.waitForTimeout(420)
    await screen('folders-compact')
    await size(1220,860)
    await click(row(root))
    await hidden(row(nested))
  })
  await step('restore groups, nested disclosure and active document across restart',async()=>{
    await stop()
    await start()
    await title('阅读计划')
    await visible(row(root)+'[aria-expanded=false]')
    await visible(row(join(other,'阅读计划.md'))+'[aria-current=page]')
    await click(row(root))
    await visible(row(nested))
  })
  await step('closing requires confirmation, cancellation and Escape keep the folder expanded',async()=>{
    const close='[aria-label="移除文件夹 山水游记"]'
    await click(close)
    await visible('#close-root')
    assert.equal(await p.locator('#close-root-title bdi').textContent(),'山水游记')
    assert.equal(await p.evaluate(()=>document.activeElement.id),'keep-root')
    await visible(row(nested))
    await p.waitForTimeout(400)
    await screen('confirm-folder')
    await p.keyboard.press('Enter')
    await hidden('#close-root')
    await visible(row(nested))
    await click(close)
    await click('#keep-root')
    await hidden('#close-root')
    await visible(row(nested))
    await click(close)
    await p.keyboard.press('Escape')
    await hidden('#close-root')
    await visible(row(nested))
    await click(close)
    await p.mouse.click(20,100)
    await hidden('#close-root')
    assert.deepEqual(await p.evaluate(()=>window.reader.roots()),[root,other])
    await title('阅读计划')
  })
  await step('removing roots leaves original files and current document intact',async()=>{
    await click('[aria-label="移除文件夹 山水游记"]')
    await visible('#close-root')
    // A directory change redraws the tree behind the modal while the reader decides.
    const added=join(root,'新游记.md')
    await writeFile(added,'# 新游记')
    await visible(row(added))
    assert.equal(await p.evaluate(()=>document.activeElement.id),'keep-root')
    await click('#remove-root')
    await hidden(row(root))
    assert.equal(await p.evaluate(()=>document.activeElement.dataset.path),other)
    assert.equal(await readFile(added,'utf8'),'# 新游记')
    assert.equal(await readFile(nested,'utf8'),content)
    await click('[aria-label="移除文件夹 读书笔记"]')
    await visible('#close-root')
    await click('#remove-root')
    await hidden('#folder-panel')
    await title('阅读计划')
    assert.equal(await readFile(join(other,'阅读计划.md'),'utf8'),'# 阅读计划')
    await stop()
    await start()
    await hidden('#folder-panel')
  })
  await step('drop multiple real directories including one with no Markdown',async()=>{
    const empty=join(dir,'只有图片')
    await mkdir(empty)
    await writeFile(join(empty,'photo.jpg'),'test')
    await drop([root,empty])
    await visible(row(sub))
    await visible('.tree-hint')
    assert.match(await p.locator('.tree-hint').first().textContent(),/没有 Markdown/)
    await hidden(row(join(empty,'photo.jpg')))
    await rm(empty,{recursive:true})
    await click('#refresh-folders')
    await visible('.tree-hint:has-text("文件夹已移动或删除")')
    await title('阅读计划')
  })
  await step('launch with a folder argument and independently close unavailable root',async()=>{
    await stop()
    await start(other)
    await visible(row(join(other,'阅读计划.md')))
    await click('[aria-label="移除文件夹 只有图片"]')
    await visible('#close-root')
    await click('#remove-root')
    await hidden('.tree-hint')
    assert.deepEqual(errors,[])
  })
  console.log(n+' folder scenarios passed')
} catch(e) {
  if(p && !p.isClosed()) await screen('folders-failure').catch(()=>{})
  console.error(errors)
  throw e
} finally {
  if (app) await stop()
  await rm(dir,{recursive:true,force:true})
}
