import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile,writeFile,rename} from 'node:fs/promises'
import {reader} from './reader-fixture.mjs'

const f=await reader('reader-edges')
const {root,start,click,see,hide,shortcut,key,step,wait,expectText,select,height,scrollTo,open,option,screen,resize}=f
const path=join(root,'长篇报告 · 第四次会议修改记录.md')
const phrase='雨天统一前往会展大厅。'
const long=Array.from({length:150},(_,i)=>'摊位编号 '+i+'。开放当天，现场有志愿者引导。').join('\n\n')
const a='# 会议议程\n\n## 东区\n\n'+phrase+'\n\n这里是原先的安排。\n\n## 预算\n\n总计八万元。\n\n## 现场\n\n'+long
const b=a.replace('总计八万','总计九万')
const c=b.replace('原先的安排','后来的安排')
const entry='.change-entry'
const count=async n=>{await see(entry);await expectText(entry,n+' 处更新')}
const at=(original,actual)=>assert.ok(Math.abs(actual-original)<33,'expected '+original+', got '+actual)

try {
  await writeFile(path,a)
  await start(path)
  const {p}=f
  await step('Tab goes from a passage to its action, keyboard save and nested Escape keep focus local',async()=>{
    await p.focus('main')
    await select(phrase)
    await key('Tab')
    await wait(()=>document.activeElement.matches('#selection .annotate'))
    await key('Enter')
    await see('#note')
    await p.fill('#note textarea','仅东区需要确认。')
    await key('Tab')
    await wait(()=>document.activeElement.matches('#note input[type=checkbox]'))
    await key('Space')
    await shortcut('Enter')
    await hide('#note')
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('moyue.annotations'))[0].feedback),true)
    await p.focus('main')
    await select('总计八万元。')
    await key('Tab')
    await key('Escape')
    await hide('#selection')
    await wait(()=>document.activeElement.matches('main'))
    await p.evaluate(()=>getSelection().removeAllRanges())
  })
  await step('paragraph focus leaves selections, annotations and find results readable',async()=>{
    await shortcut('t')
    await p.focus('#paragraph-focus')
    await key('Space')
    await key('Escape')
    await see('main.tracking-passage')
    await wait(()=>CSS.highlights.get('jade')?.size===1)
    await select('总计八万元。')
    assert.equal(await p.evaluate(()=>getSelection().toString()),'总计八万元。')
    await shortcut('f')
    await expectText('#results','1 / 1')
    assert.equal(await p.evaluate(()=>[...CSS.highlights.get('current')][0].toString()),'总计八万元。')
    assert.equal(await p.evaluate(()=>[...CSS.highlights.get('jade')][0].toString()),phrase)
    await p.evaluate(()=>getSelection().removeAllRanges())
    await hide('#selection')
    await key('Escape')
    await hide('#find')
  })
  await step('confirming only the visible version leaves a newer save pending and undo restores both changes',async()=>{
    await writeFile(path,b)
    await count(1)
    await click(entry)
    await see('main p[data-change=edit]')
    assert.ok(await p.locator('main p[data-change=edit]').evaluate(el=>
      getComputedStyle(el).color===getComputedStyle(el.closest('article')).color))
    await writeFile(path,c)
    await expectText('#external-update','又有更新')
    await click('.change-done')
    await see('#changes [title=撤销上次确认]')
    await click('#external-update button')
    await count(1)
    await click('#changes [title=撤销上次确认]')
    await count(2)
    await click(entry)
    await click('#changes [title=下一处]')
    await expectText('.change-status','2 / 2')
    await shortcut('f')
    await see('#find')
    await key('Escape')
    await hide('#find')
    await see('.change-back')
    await key('Escape')
    await count(2)
  })
  await step('a reused filename and matching phrase in another document cannot inherit the feedback',async()=>{
    const other='# 其他协作项目\n\n## 西区\n\n'+phrase+'\n\n这是不同的安排。'
    await writeFile(path,other)
    await expectText('main article:not([aria-hidden])','其他协作项目')
    await wait(()=>!CSS.highlights.has('jade'))
    await shortcut('Shift+m')
    await expectText('#hits','原句待确认')
    await click('#open-feedback')
    await expectText('.unlinked',phrase)
    assert.equal(await p.textContent('#feedback-preview'),'')
    await key('Escape')
    await writeFile(path,c)
    await expectText('main article:not([aria-hidden])','会议议程')
    await wait(()=>CSS.highlights.has('jade'))
  })
  await step('late local media preserves the anchored line and a later reader-initiated scroll takes priority',async()=>{
    // Delay a local image reply, without ever contacting an external host.
    const image=await readFile('src/mountains.webp')
    await f.app.evaluate(({ipcMain},data)=>{
      ipcMain.removeHandler('image')
      globalThis.pendingImages=[]
      ipcMain.handle('image',()=>new Promise(accept=>globalThis.pendingImages.push(()=>accept(Buffer.from(data,'base64')))))
    },image.toString('base64'))
    const showImage=()=>f.app.evaluate(()=>globalThis.pendingImages.shift()())
    const pending=async()=>{
      await see('main article:not([aria-hidden]) h1')
      await wait(()=>document.querySelector('main article:not([aria-hidden]) img:not([src])'))
      assert.ok(await f.app.evaluate(()=>globalThis.pendingImages.length>0))
    }
    const ready=async()=>{
      await wait(()=>document.querySelector('main article:not([aria-hidden]) img')?.naturalHeight>0)
      await p.waitForTimeout(370)
    }
    const before='摊位编号 41。'
    await scrollTo(before,22)
    const original=await height(before)
    const picture='![本地图片](第一张.webp)\n\n'
    await writeFile(path,picture+c)
    await pending()
    await showImage()
    await ready()
    at(original,await height(before))
    await writeFile(path,picture.replace('第一','第二')+c)
    await pending()
    const after='摊位编号 80。'
    await scrollTo(after,22)
    const moved=await height(after)
    await showImage()
    await ready()
    at(moved,await height(after))
  })
  await step('a save between an image reflow and the next paint keeps the last reading anchor',async()=>{
    const [before,after]=await p.evaluate(path=>{
      const save=()=>{
        window.dispatchEvent(new Event('beforeunload'))
        return JSON.parse(localStorage.getItem('moyue.places'))[path].anchor.hash
      }
      const before=save()
      // Force the size change and the save into one task, before the
      // ResizeObserver can correct the scroll offset for the new height.
      document.querySelector('main article:not([aria-hidden]) img').style.height='96px'
      return [before,save()]
    },path)
    assert.ok(before)
    assert.equal(after,before)
    at(22,await height('摊位编号 80。'))
  })
  await step('lost original reports an approximate return and multiple panes at minimum width keep active controls in bounds',async()=>{
    const revised=c.replace('摊位编号 80。','已调整的区域。')
    await writeFile(path,revised)
    await expectText('main article:not([aria-hidden])','已调整的区域')
    await expectText('#toast','原段落有变动')
    assert.ok(Math.abs(await height('摊位编号 81。'))<80)
    await resize(665,480)
    await click('#show-side')
    await click('#toggle-outline')
    await click(entry)
    await writeFile(path,revised+'\n\n新版本。')
    await expectText('#external-update','又有更新')
    await screen('reader-minimum')
    for(const selector of ['header','main','footer']) {
      const overflow=await p.locator(selector).first().evaluate(el=>el.scrollWidth-el.clientWidth)
      assert.ok(overflow<=1,selector+' overflows '+overflow+' px')
    }
    await see('.change-menu')
    await see('.change-back')
    await click('.change-back')
    await click('#external-update button')
    await expectText('main article:not([aria-hidden])','新版本')
  })
  await step('failed open preserves the document and offers an explicit replacement without adding a broken visit',async()=>{
    const another=join(root,'新位置.md')
    await writeFile(another,'# 重新选择的文章')
    await open(join(root,'丢失的文章.md'))
    await expectText('#toast','找不到文件')
    await expectText('main article:not([aria-hidden])','会议议程')
    await option(another,'open')
    await click('#toast button:text-is("重新选择")')
    await expectText('main article:not([aria-hidden])','重新选择的文章')
    await shortcut('[')
    await expectText('main article:not([aria-hidden])','会议议程')
  })
  const proposal=join(root,'方案.md')
  const common='最终金额以合同为准。',opinion='请向学校确认接力赛经费。'
  const school='# 学校运动会\n\n## 预算\n\n学校今年要为接力赛采购新跑道和奖品。\n\n'+common+'\n\n付款人是学校财务处。'
  const river='# 河道工程\n\n## 预算\n\n工程公司计划重新铺设河堤和巡检步道。\n\n'+common+'\n\n合同约定按工程进度结算。'
  const record=()=>f.p.evaluate(path=>JSON.parse(localStorage.getItem('moyue.annotations')).find(m=>m.path===path),proposal)
  async function checkPending() {
    await expectText('main article:not([aria-hidden])','河道工程')
    assert.equal(await f.p.evaluate(()=>CSS.highlights.has('jade')),false)
    await shortcut('Shift+m')
    await expectText('#hits','原句待确认')
    await click('#open-feedback')
    await expectText('.unlinked',opinion)
    await expectText('.unlinked',common)
    assert.equal(await f.p.textContent('#feedback-preview'),'')
    assert.ok(await f.p.isDisabled('#copy-feedback'))
  }
  await step('same path, section and generic quote do not carry feedback into a different project',async()=>{
    await writeFile(proposal,school)
    await open(proposal)
    await expectText('main article:not([aria-hidden])','学校运动会')
    await f.note(common,opinion,true)
    const old=await record()
    await writeFile(proposal,river)
    await checkPending()
    await click('.unlinked button')
    await select(common)
    await click('#selection .annotate')
    await expectText('#note','新原文')
    await click('#note .cancel')
    await click('#relink button')
    assert.deepEqual(await record(),old)
    await f.stop()
    await start(proposal)
    await checkPending()
    await key('Escape')
    assert.deepEqual(await record(),old)
    assert.equal(await readFile(proposal,'utf8'),river)
  })
  await step('restored context survives an insertion and a heading rename',async()=>{
    const revised=school.replace('## 预算','## 经费说明\n\n本周讨论新增项目。')
    await writeFile(proposal,revised)
    await expectText('main article:not([aria-hidden])','本周讨论')
    await wait(()=>CSS.highlights.get('jade')?.size===1)
    await shortcut('Shift+m')
    await click('#open-feedback')
    await expectText('#feedback-preview',opinion)
    await expectText('#feedback-preview','经费说明')
    assert.ok(await f.p.isEnabled('#copy-feedback'))
  })
  await step('a known file rename preserves the resolved quote, section and feedback',async()=>{
    await key('Escape')
    await option(root,'open')
    await shortcut('Alt+o')
    await see('.tree-file[data-path="'+proposal+'"]')
    const moved=join(root,'运动会方案.md')
    await rename(proposal,moved)
    await wait(path=>document.querySelector('#filename').title===path,moved)
    await wait(()=>CSS.highlights.get('jade')?.size===1)
    await shortcut('Shift+m')
    await click('#open-feedback')
    await expectText('#feedback-preview','《运动会方案.md》')
    await expectText('#feedback-preview',opinion)
    await expectText('#feedback-preview','经费说明')
    assert.ok(await f.p.isEnabled('#copy-feedback'))
  })
  await step('a shared pair of headings alone cannot confirm a quote, even with a truncated section label',async()=>{
    await key('Escape')
    const path=join(root,'项目简报.md')
    const shared='\n\n## '+'项目资金安排'.repeat(32)+'及**预算**\n\n'+common+
      '\n\n## 付款及后续合同履行说明\n\n'
    await writeFile(path,'# 学校运动会'+shared+'由学校财务处付款。')
    await open(path)
    await expectText('main article:not([aria-hidden])','由学校财务处付款')
    await f.note(common,opinion,true)
    await writeFile(path,'# 河道工程'+shared+'按工程进度结算。')
    await checkPending()
  })
  await step('a shared full stop and heading in the last ten characters are insufficient',async()=>{
    await key('Escape')
    const path=join(root,'项目清单.md')
    const ending='\n\n## 项目经费清单表\n\n'+common
    await writeFile(path,'# 学校运动会\n\n接力赛。'+ending)
    await open(path)
    await expectText('main article:not([aria-hidden])','接力赛')
    await f.note(common,opinion,true)
    await writeFile(path,'# 河道工程\n\n巡检步道。'+ending)
    await checkPending()
  })
  await step('matching several consecutive headings still provides no independent paragraph context',async()=>{
    await key('Escape')
    const path=join(root,'合同条款.md')
    const terms='\n\n## 项目预算\n\n### 合同条款\n\n'+common+'\n\n### 付款时间\n\n#### 首笔款项\n\n'
    await writeFile(path,'# 学校运动会'+terms+'开赛前付款。')
    await open(path)
    await expectText('main article:not([aria-hidden])','开赛前付款')
    await f.note(common,opinion,true)
    await writeFile(path,'# 河道工程'+terms+'完工后结算。')
    await checkPending()
  })
  f.done()
  await f.stop()
} finally {await f.cleanup()}
