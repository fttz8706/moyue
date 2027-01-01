import {_electron} from 'playwright-core'
import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {mkdtemp,writeFile,readFile,copyFile,mkdir,rm,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import sharp from 'sharp'
const temp=await mkdtemp(join(tmpdir(),'moyue-v2-'))
const shelf=join(temp,'山水游记'), root=join(temp,'读书笔记')
const first=join(shelf,'湖畔清晨.md'),second=join(shelf,'出发清单.md'),sub=join(root,'冬日')
const other=join(sub,'雪中行记.md')
const ctrl=process.platform==='darwin'?'Meta':'Control'
const content=`# 湖畔清晨

天刚亮，湖面还笼着一层薄雾。沿石阶走到水边，正好看见一叶小舟从对岸驶来。

![远山](湖.webp)

> 行到水穷处，坐看云起时。　—— 王维《终南别业》

## 初见远山

日头从山谷升起，几只白鹭掠过松梢。船夫收了篙，让小船顺着水流慢慢漂。

## 沿湖而行

小路绕过一片茶园，转弯就是渡口。详见[出发清单](出发清单.md)和[归途](#归途)。

| 时刻 | 地点 |
| --- | --- |
| 早晨 | 湖畔 |

\`\`\`js
const lake = 'Taihu'
console.log(lake)
\`\`\`

![山水](湖.webp)

## 归途

傍晚再来时，岸边已经亮起了灯。`
const plan=`# 出发清单

从湖州出发，沿着太湖南岸的水乡走三天。

## 随身行李

- [x] 身份证和车票
- [x] 一件防风外套
- [x] 相机、备用电池与存储卡
- [ ] 速写本和钢笔

## 行程安排

| 日期 | 路线 | 计划 |
| --- | --- | --- |
| 第一天 | 湖州 → 南浔 | 走访古镇，傍晚临河散步 |
| 第二天 | 南浔 → 湖畔 | 看日出，坐船去对岸 |
| 第三天 | 茶山 → 湖州 | 访茶园，整理游记 |

> 出发前记得留意天气。清晨湖面多雾，等到视线清楚再上船。`
for(const dir of [shelf,sub,resolve('test-results')]) await mkdir(dir,{recursive:true})
for(const [path,data] of [[first,content],[second,plan],[other,'# 雪中行记\n\n薄雾'+('\n\n走进林间。'.repeat(60))+'\n\n薄雾尽头是白雪。'],[join(sub,'hidden.txt'),'薄雾'],[join(shelf,'渡口随笔.md'),'# 渡口随笔\n\n曾经来到湖畔。'],[join(shelf,'雨中访茶.md'),'# 雨中访茶\n\n雨滴落在湖畔茶田。']])await writeFile(path,data)
await copyFile('src/mountains.webp',join(shelf,'湖.webp'))
let app,p,passed=0
const errors=[],remote=[]
const wait=(fn,arg)=>p.waitForFunction(fn,arg)
const click=selector=>p.locator(selector).first().click()
const key=k=>p.keyboard.press(k)
const visible=s=>p.locator(s).first().waitFor()
const hidden=s=>p.locator(s).first().waitFor({state:'hidden'})
const shows=(s,t)=>wait(([s,t])=>document.querySelector(s)?.textContent.includes(t),[s,t])
const action=k=>click('[data-action="'+k+'"]:visible')
const screen=async name=>{await p.waitForTimeout(400);await p.screenshot({path:resolve('test-results/'+name+'.png')})}
const check=async(name,fn)=>{console.log('RUN',name);await fn();console.log('PASS',++passed,name)}
async function launch() {
  const args=[process.env.TEST_ASAR||'.','--user-data-dir='+join(temp,'profile')]
  if(process.platform==='linux') args.push('--no-sandbox','--disable-gpu')
  app=await _electron.launch({args,timeout:Number(process.env.MOYUE_TEST_TIMEOUT)||30000})
  p=await app.firstWindow()
  p.setDefaultTimeout(Number(process.env.MOYUE_TEST_TIMEOUT)||15000)
  p.on('pageerror',e=>{errors.push(String(e));console.error(e)})
  p.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url())})
  await visible('main article h1, #home:not([hidden])')
  if(await p.locator('#home').isVisible()) await click('#home .home-top button:has-text("快速入门")')
  await visible('main article h1')
}
async function select(text) {
  await p.evaluate(t=>{
    const block=document.querySelector('main article > p')
    const n=block.firstChild,offset=n.data.indexOf(t)
    if(offset<0) throw new Error('Text missing')
    getSelection().setBaseAndExtent(n,offset,n,offset+t.length)
    block.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))
  },text)
  await visible('#selection')
}
async function save(format,label) {
  const dest=join(temp,'output.'+format)
  await app.evaluate(({dialog},filePath)=>dialog.showSaveDialog=async()=>({filePath,canceled:false}),dest)
  await click('header [data-menu=export]')
  await click('#menu button:has-text("'+label+'")')
  for(let i=0;i<120;i++) {
    if((await stat(dest).catch(()=>null))?.size>500) return dest
    await p.waitForTimeout(200)
  }
  throw new Error('Export missing '+format+' '+await p.locator('#toast').textContent())
}
try {
  await launch()
  await check('collapsed folders included in fuzzy search and hover preview',async()=>{
    await app.evaluate(({dialog},paths)=>{dialog.showOpenDialog=async()=>({filePaths:paths,canceled:false})},[shelf,root])
    await action('folder')
    await visible('.tree-file')
    await key(ctrl+'+k')
    await visible('#palette')
    await p.fill('#palette input','湖晨')
    await shows('.hit strong','湖畔清晨')
    await key('Enter')
    await shows('main h1','湖畔清晨')
    await p.hover('.tree-file:has-text("出发清单")')
    await shows('#excerpt','从湖州出发')
    await screen('hover-v2')
    await p.mouse.move(600,15)
    await hidden('#excerpt')
  })
  await check('recursive full-text, multiple occurrences, locate the second paragraph',async()=>{
    await key(ctrl+'+Shift+k')
    await p.fill('#palette input','薄雾')
    await wait(()=>document.querySelectorAll('.hit').length===3)
    await screen('search-v2')
    await click('.hit button:has-text("薄雾尽头")')
    await shows('#results','2 / 2')
    await wait(()=>document.querySelector('main').scrollTop>500)
    await key('Escape')
    await click('.tree-file:has-text("湖畔清晨")')
    await shows('main h1','湖畔清晨')
  })
  await check('pin, favorite document and root, split, swap sides, independent reading positions',async()=>{
    await click('.tab[aria-current] [title="固定标签页"]')
    await action('star')
    await p.hover('.tree-root:first-child')
    await click('.tree-root:first-child .folder-star')
    await action('stars')
    await wait(()=>document.querySelectorAll('.hit').length===2)
    await key('Escape')
    await action('split')
    await click('.hit button:has-text("出发清单")')
    await shows('#secondary h1','出发清单')
    await p.waitForTimeout(950)
    await screen('split-v2')
    assert.ok(await p.evaluate(()=>Math.abs(document.querySelector('main h1').getBoundingClientRect().top-document.querySelector('#secondary h1').getBoundingClientRect().top)<2))
    await click('#swap')
    await shows('#secondary h1','湖畔清晨')
    await shows('main h1','出发清单')
    await click('#swap')
    await shows('#secondary h1','出发清单')
    await action('split')
    await hidden('#compare')
  })
  await check('right pane relative links and left pane isolation',async()=>{
    await p.locator('.tree-file:has-text("湖畔清晨")').click({modifiers:['Alt']})
    await shows('#secondary h1','湖畔清晨')
    await click('#secondary a:has-text("出发清单")')
    await shows('#secondary h1','出发清单')
    await shows('main h1','湖畔清晨')
    await action('split')
    await hidden('#compare')
    await p.waitForTimeout(450)
  })
  await check('opening a comparison from quick search stops the focus tool timer',async()=>{
    await key(ctrl+'+Shift+f')
    await visible('#focus-tools')
    await key(ctrl+'+k')
    await visible('#palette')
    await p.fill('#palette input','出发清单')
    await visible('#hits .hit:only-child[aria-current] strong:text-is("出发清单.md")')
    await key('Alt+Enter')
    await hidden('#palette')
    await shows('#secondary h1','出发清单')
    await hidden('#focus-tools')
    await p.focus('main')
    await p.mouse.move(320,250)
    await p.waitForTimeout(2700)
    assert.equal(await p.locator('#focus-tools').evaluate(bar=>bar.classList.contains('quiet')),false)
    await key('Escape')
    await hidden('#compare')
  })
  await check('selection, persistent highlight, notes, bookmark, bilingual consent',async()=>{
    await select('湖面还笼着一层薄雾')
    await screen('selection-v2')
    await click('#selection [data-color=honey]')
    await wait(()=>CSS.highlights.has('honey'))
    const [x,y]=await p.evaluate(()=>{
      const b=[...CSS.highlights.get('honey')][0].getBoundingClientRect()
      return [b.left+b.width/2,b.top+b.height/2]
    })
    await p.mouse.click(x,y)
    await visible('#note textarea')
    await key('Escape')
    await select('一叶小舟从对岸驶来')
    await click('#selection [title=写批注]')
    await p.fill('#note textarea','下次也想乘船去看日出。')
    await screen('note-v2')
    await click('#note .primary')
    await wait(()=>CSS.highlights.has('jade'))
    await key(ctrl+'+d')
    await wait(()=>JSON.parse(localStorage['moyue.annotations']).length===3)
    await select('沿石阶走到水边')
    await click('#selection [title=中英对照]')
    await shows('#note','MyMemory')
    await app.evaluate(()=>{
      globalThis.translationCalls=[]
      globalThis.fetch=async(url,opts)=>{
        globalThis.translationCalls.push({url,body:opts.body})
        if(url.endsWith('/tags')) return {json:async()=>({models:[{name:'offline'}]})}
        if(url.endsWith('/generate')) {
          await globalThis.holdTranslation
          return {json:async()=>({response:'Local result'})}
        }
        return {ok:true,json:async()=>({responseStatus:200,responseData:{translatedText:'Online result'}})}
      }
    })
    await click('#note .primary')
    await shows('#note','Local result')
    await click('#note button:has-text("发送选段")')
    await shows('#note','Online result')
    const calls=await app.evaluate(()=>globalThis.translationCalls)
    assert.equal(calls.length,3)
    assert.match(calls[0].url,/127.0.0.1:11434/)
    assert.equal(JSON.parse(calls[1].body).prompt,'沿石阶走到水边')
    assert.equal(new URL(calls[2].url).searchParams.get('q'),'沿石阶走到水边')
    await key('Escape')
    await key(ctrl+'+f')
    await p.fill('#find input','薄雾')
    await shows('#results','1 / 1')
    await key('Escape')
    await wait(()=>CSS.highlights.has('jade') && CSS.highlights.has('honey'))
    await action('notes')
    await shows('#hits','下次也想乘船去看日出')
    // The indicator is transient. Begin watching before the click and check
    // that it actually points at the annotated words.
    const [pulse]=await Promise.all([
      wait(()=>Array.from(CSS.highlights.get('pulse')||[])[0]?.toString()),
      click('.hit button:has-text("下次也想")')
    ])
    assert.equal(await pulse.jsonValue(),'一叶小舟从对岸驶来')
  })
  await check('closing a note cannot cancel a new translation opened before the close event',async()=>{
    await select('天刚亮')
    await click('#selection [title=写批注]')
    await visible('#note textarea')
    await app.evaluate(()=>{
      globalThis.holdTranslation=new Promise(resolve=>globalThis.releaseTranslation=resolve)
    })
    await p.evaluate(async()=>{
      const dialog=document.querySelector('#note')
      const closed=new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}))
      dialog.close()
      const node=document.querySelector('main article > p').firstChild
      getSelection().setBaseAndExtent(node,0,node,3)
      document.dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowRight',shiftKey:true}))
      document.querySelector('#selection [title=中英对照]').click()
      dialog.querySelector('.primary').click()
      await closed
    })
    await shows('#note blockquote','天刚亮')
    await shows('#note .translation','正在翻译')
    await app.evaluate(()=>globalThis.releaseTranslation())
    await shows('#note .translation','Local result')
    assert.equal(await p.locator('#note .primary').isEnabled(),true)
    await key('Escape')
    await hidden('#note')
  })
  await check('fold and reveal during find, code controls and clipboard integrity',async()=>{
    await click('main h2 .section-toggle')
    await visible('main h2 [aria-expanded=false]')
    await key(ctrl+'+f')
    await p.fill('#find input','白鹭')
    await shows('#results','1 / 1')
    await hidden('main h2 [aria-expanded=false]')
    await key('Escape')
    const code=await p.locator('main pre code').textContent()
    for(const title of ['行号','自动换行','切换代码配色','折叠或展开代码']) await click('main .code-head [title="'+title+'"]')
    await hidden('main pre code')
    await click('main .fold-code')
    await visible('main pre .code-line')
    await click('main [title=复制代码]')
    await p.waitForTimeout(150)
    assert.equal(await app.evaluate(({clipboard})=>clipboard.readText()),code)
    await screen('code-v2')
  })
  await check('pinch event adjusts text, horizontal gesture follows history, long document map jumps',async()=>{
    await p.evaluate(()=>document.querySelector('main').dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,deltaY:-18,cancelable:true})))
    await wait(()=>getComputedStyle(document.querySelector('main article')).fontSize==='18px')
    await key(ctrl+'+0')
    await p.evaluate(()=>document.querySelector('main').dispatchEvent(new WheelEvent('wheel',{deltaX:-150})))
    await shows('main h1','出发清单')
    await key(ctrl+'+]')
    await shows('main h1','湖畔清晨')
    await click('.tab button:has-text("雪中行记")')
    await visible('#map')
    await p.locator('#map').click()
    await wait(()=>document.querySelector('main').scrollTop>450)
    await click('.tab button:has-text("湖畔清晨")')
    await shows('main h1','湖畔清晨')
  })
  await check('table view, sticky head, copy cell, image gallery and keyboard',async()=>{
    await p.hover('main table')
    await click('main [title=放大表格]')
    await visible('#wide th')
    assert.equal(await p.locator('#wide th').first().evaluate(el=>getComputedStyle(el).position),'sticky')
    // The label is set only after the main process acknowledges the copy.
    // Record it on mutation so a slow test driver cannot miss the short hint.
    const feedback=await p.locator('#wide>div span').evaluateHandle(hint=>{
      const result={text:''}
      const observer=new MutationObserver(()=>{
        result.text=hint.textContent
        observer.disconnect()
      })
      observer.observe(hint,{childList:true})
      return result
    })
    await click('#wide td')
    await wait(result=>!!result.text,feedback)
    assert.equal((await feedback.jsonValue()).text,'已复制单元格')
    await feedback.dispose()
    assert.equal(await app.evaluate(({clipboard})=>clipboard.readText()),'早晨')
    await key('Escape')
    await click('main img')
    await shows('#img-count','1 / 2')
    await key('ArrowRight')
    await shows('#img-count','2 / 2')
    await key('Escape')
  })
  await check('a reopened gallery ignores the previous close event and partial swipe',async()=>{
    await click('main img')
    await shows('#img-count','1 / 2')
    const cleared=await p.evaluate(async()=>{
      const dialog=document.querySelector('#preview'),image=dialog.querySelector('img')
      const closed=new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}))
      const swipe=()=>dialog.dispatchEvent(new WheelEvent('wheel',{deltaX:55}))
      swipe()
      dialog.querySelector('#close-preview').click()
      const cleared=!image.hasAttribute('src') && !image.alt
      document.querySelectorAll('main img')[1].click()
      swipe()
      await closed
      return cleared
    })
    assert.equal(cleared,true)
    await wait(()=>document.querySelector('#preview[open] img[alt="山水"]')?.naturalWidth>0)
    await shows('#img-count','2 / 2')
    await key('ArrowLeft')
    await shows('#img-count','1 / 2')
    await key('Escape')
    await hidden('#preview')
    assert.equal(await p.locator('#preview img[src]').count(),0)
  })
  await check('self-contained HTML and full content tall PNG with no annotations',async()=>{
    const html=await readFile(await save('html','导出 HTML'),'utf8')
    assert.ok(html.includes('data:image/webp;base64,') && html.includes('岸边已经亮起了灯'))
    assert.ok(!html.includes('下次也想乘船') && !html.includes('<script') && !html.includes('src="blob:'))
    const png=await save('png','保存长图')
    const size=await sharp(png).metadata()
    assert.equal(size.width,2240)
    assert.ok(size.height>2400)
    await sharp(png).resize(390).png().toFile('test-results/long-image.png')
  })
  await check('re-anchor after file update, tab cycle, restore window, marks and pinned tab',async()=>{
    await writeFile(first,content.replace('天刚亮','今晨天刚亮'))
    await shows('main p','今晨天刚亮')
    await wait(()=>[...CSS.highlights.get('honey')][0].toString()==='湖面还笼着一层薄雾')
    await key('Control+Tab')
    await wait(()=>document.querySelector('main h1').textContent!=='湖畔清晨')
    await click('.pinned button:nth-child(2)')
    await shows('main h1','湖畔清晨')
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1058,734))
    await p.waitForTimeout(350)
    await app.close()
    await launch()
    await shows('main h1','湖畔清晨')
    assert.equal(await p.evaluate(()=>innerWidth),1058)
    await visible('.tab.pinned')
    await wait(()=>CSS.highlights.has('jade'))
    await action('notes')
    await shows('#hits','下次也想')
    await click('.hit:has-text("下次也想") button[title=编辑批注]')
    await click('#note [title=删除]')
    await wait(()=>!CSS.highlights.has('jade'))
  })
  await check('folder reorder, tab reorder, unpin, close, no unexpected traffic or source writes',async()=>{
    await p.locator('.tree-root').first().dragTo(p.locator('.tree-root').last())
    await shows('.tree-root','读书笔记')
    await click('.tab.pinned button:first-child')
    const last=await p.locator('.tab button:nth-child(2)').last().textContent()
    await p.locator('.tab').last().dragTo(p.locator('.tab').first())
    await shows('.tab',last)
    const n=await p.locator('.tab').count()
    await key(ctrl+'+w')
    await wait(m=>document.querySelectorAll('.tab').length===m-1,n)
    assert.deepEqual(errors,[]);assert.deepEqual(remote,[])
    assert.equal(await readFile(first,'utf8'),content.replace('天刚亮','今晨天刚亮'))
  })
  await check('one document can keep separate left and right positions, clearing or disabling storage forgets the reference',async()=>{
    const file=join(shelf,'双栏对读.md')
    const source='# 双栏对读\n\n'+Array.from({length:120},(_,i)=>'地点编号 '+i+'。请核对地图上的注记。').join('\n\n')
    await writeFile(file,source)
    await app.evaluate(({app},path)=>app.emit('open-file',{preventDefault(){}},path),file)
    await shows('main h1','双栏对读')
    const pair=async()=>{
      await p.locator('.tree-file:has-text("双栏对读")').click({modifiers:['Alt']})
      await shows('#secondary h1','双栏对读')
    }
    const close=async()=>{
      await click('#compare [data-action=split]')
      await hidden('#compare')
    }
    const move=(where,n)=>p.locator(where+' article:not([aria-hidden]) p').nth(n).evaluate(el=>el.scrollIntoView({block:'start'}))
    const at=(where,n)=>wait(([where,n])=>{
      const pane=document.querySelector(where)
      const para=pane.querySelectorAll('article:not([aria-hidden]) p')[n]
      return para && Math.abs(para.getBoundingClientRect().top-pane.getBoundingClientRect().top)<30
    },[where,n])
    const top=()=>wait(()=>document.querySelector('#secondary').scrollTop===0)
    const remembered=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('moyue.referencePlaces')||'{}')[document.querySelector('#filename').title])
    await pair()
    await move('main',21)
    await move('#secondary',78)
    await close()
    assert.ok((await remembered()).anchor)
    await pair()
    await at('main',21)
    await at('#secondary',78)
    await key(ctrl+'+Shift+o')
    await click('#menu .recent-row:has-text("双栏对读") [aria-label^=从记录移除]')
    await key('Escape')
    assert.equal(await remembered(),undefined)
    if(await p.isVisible('#compare')) await close()
    assert.equal(await remembered(),undefined)
    await pair()
    await top()
    await move('#secondary',50)
    await close()
    assert.ok((await remembered()).anchor)
    await pair()
    await at('#secondary',50)
    await key(ctrl+'+,')
    await p.uncheck('#menu label:has-text("记住阅读位置") input')
    await key('Escape')
    await close()
    assert.equal(await p.evaluate(()=>localStorage.getItem('moyue.referencePlaces')),null)
    await pair()
    await top()
    await move('#secondary',73)
    await close()
    assert.equal(await p.evaluate(()=>localStorage.getItem('moyue.referencePlaces')),null)
    assert.equal(await readFile(file,'utf8'),source)
    assert.deepEqual(errors,[])
  })
  await check('split captions stay distinct after closing the reference tab, including keyboard labels',async()=>{
    const a=join(shelf,'行程.md'),b=join(root,'行程.md')
    for(const [path,text] of [[a,'东岸'],[b,'西岸']]) {
      await writeFile(path,'# '+text)
      await app.evaluate(({app},path)=>app.emit('open-file',{preventDefault(){}},path),path)
      await shows('main h1',text)
    }
    const east='.tab:has(small:text-is("山水游记"))'
    await p.locator(east+' button:nth-child(2)').click({modifiers:['Alt']})
    await shows('#secondary h1','东岸')
    await click(east+' button[title=关闭标签页]')
    await hidden(east)
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(665,480))
    await visible('.tab[aria-current] small:text-is("读书笔记")')
    await visible('#compare-name small:text-is("山水游记")')
    await wait(()=>{
      const rect=document.querySelector('.tab[aria-current] small').getBoundingClientRect()
      const tabs=document.querySelector('#tabs').getBoundingClientRect()
      return innerWidth===665 && rect.left>=tabs.left && rect.right<=tabs.right
    })
    assert.equal(await p.getAttribute('#compare-name','aria-label'),'山水游记 / 行程.md')
    await screen('titles-split')
    await click('#compare [data-action=split]')
    await hidden('.tab[aria-current] small')
    await shows('main h1','西岸')
    assert.deepEqual(errors,[])
  })
  console.log(passed+' workspace scenarios passed')
} catch(error) {
  await screen('failed-v2').catch(()=>{})
  throw error
} finally {await app?.close().catch(()=>{}); await rm(temp,{recursive:true,force:true})}
