import {strict as assert} from 'node:assert'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {reader} from './reader-fixture.mjs'

const f=await reader('accessibility')
const {step,key,shortcut,click,see,hide,wait,resize}=f
const path=join(f.root,'岸边读书会.md')
const headline='# 岸边读书会'
const body=[headline,'## 分组','### 分组地点','北门有遮阳棚。','### 分组预算','布置费 860 元。',
  '## 路线','每组由领队带队。','沿路增设三个路标。','在码头集合。',
  ...Array.from({length:500},(_,i)=>'## 站点 '+(i+1)+'\n\n沿岸设有座椅，供读者休息。')].join('\n\n')
const updated=body.replace('860','680').replace('沿路增设三个路标。\n\n','')
try {
  await writeFile(path,body)
  await f.start(path)
  const {p}=f
  await resize(1220,860)
  const active=async selector=>assert.ok(await p.evaluate(selector=>document.activeElement.matches(selector),selector),
    'Expected '+selector+', focused '+await p.evaluate(()=>document.activeElement.outerHTML.slice(0,160)))
  const focus=async(k,selector)=>{await key(k);await active(selector)}
  const link=title=>'.toc-link[title="'+title+'"]'
  const top=()=>p.locator('main').evaluate(el=>el.scrollTop)
  // Inspect what Chromium actually exposes, including computed descriptions.
  const cdp=await p.context().newCDPSession(p)
  async function ax(selector) {
    const {root}=await cdp.send('DOM.getDocument',{depth:0})
    const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector})
    const {nodes:[node]}=await cdp.send('Accessibility.getPartialAXTree',{nodeId,fetchRelatives:false})
    assert.ok(node && !node.ignored,selector)
    return {role:node.role.value,name:node.name?.value,description:node.description?.value}
  }
  await step('F6 skips hidden panes and leaves menus, find and the picker in control',async()=>{
    await p.focus('main')
    const outline=()=>p.locator('main').evaluate(el=>getComputedStyle(el).outlineStyle)
    assert.equal(await outline(),'none')
    await focus('F6','#progress-nav')
    assert.match((await ax('#progress-nav')).description,/当前章节，岸边读书会/)
    await key('Enter')
    await see('#section-picker')
    await key('F6')
    await active('#section-picker, #section-picker *')
    await key('Escape')
    await hide('#section-picker')
    await p.focus('#progress-nav')
    await focus('F6','#filename')
    await focus('F6','main')
    assert.equal(await outline(),'solid')
    await focus('Shift+F6','#filename')
    await focus('Shift+F6','#progress-nav')
    await shortcut('f')
    await see('#find')
    await focus('F6','#find input')
    await key('Escape')
    await shortcut('t')
    await see('#menu')
    await focus('F6','#menu *')
    assert.equal((await ax('[data-width="720"]')).name,'适中，720 像素')
    assert.equal((await ax('[data-space="1.9"]')).name,'适中，行高 1.9')
    await key('Escape')
  })
  await step('browse, collapse, expand and leave the outline without moving the document',async()=>{
    await click('#toggle-outline')
    await see('#outline.windowed')
    await p.focus('main')
    await focus('F6',link('岸边读书会'))
    const heading=await ax('.toc-link:focus')
    assert.equal(heading.name,'岸边读书会')
    assert.match(heading.description,/当前章节，1 级标题，第 1 项，共 505 项，已展开/)
    await focus('ArrowRight',link('分组'))
    await focus('ArrowDown',link('分组地点'))
    await focus('ArrowLeft',link('分组'))
    await focus('ArrowLeft',link('分组'))
    assert.match((await ax('.toc-link:focus')).description,/已折叠/)
    await focus('ArrowDown',link('路线'))
    await focus('ArrowUp',link('分组'))
    await focus('ArrowRight',link('分组'))
    await focus('ArrowRight',link('分组地点'))
    await focus('Escape','main')
    assert.equal(await top(),0)
    await see('#outline')
    assert.equal((await ax('main')).name,'阅读区')
  })
  await step('navigate beyond the mounted window at minimum size, Enter jumps once',async()=>{
    await resize(665,480)
    await focus('F6',link('岸边读书会'))
    await focus('End',link('站点 500'))
    assert.ok(await p.locator('.toc-link').count()<100)
    await focus('PageUp','.toc-link')
    assert.doesNotMatch((await ax('.toc-link:focus')).name,/500/)
    await focus('PageDown',link('站点 500'))
    await focus('Home',link('岸边读书会'))
    await focus('End',link('站点 500'))
    assert.equal(await top(),0)
    await focus('Enter','main')
    await wait(()=>document.querySelector('main').ariaDescription==='当前章节，站点 500')
    assert.match((await ax('main')).description,/站点 500/)
    await focus('F6',link('站点 500'))
    await focus('F6','#progress-nav')
    await focus('Shift+F6',link('站点 500'))
    await focus('Escape','main')
    await shortcut('[')
    await wait(()=>document.querySelector('main').scrollTop===0)
    await f.screen('reader-keyboard')
  })
  await step('adjustable separators expose the rendered width even when constrained',async()=>{
    const side='#outline-panel'
    const check=()=>wait(side=>{
      const element=document.querySelector(side)
      const grip=element.querySelector('.resize')
      return Number(grip.ariaValueNow)===element.offsetWidth && grip.ariaValueText===element.offsetWidth+' 像素' &&
        Number(grip.ariaValueMin)<=element.offsetWidth && Number(grip.ariaValueMax)>=element.offsetWidth
    },side)
    await check()
    await resize(1440,940)
    await check()
    const width=()=>p.locator(side).evaluate(el=>el.offsetWidth)
    const before=await width()
    await p.locator(side+' .resize').press('ArrowLeft')
    await check()
    assert.equal(await width(),before+12)
    await resize(665,480)
    await check()
    await click('#toggle-outline')
  })
  await step('keyboard review announces type, count and actual chapter, including deletion',async()=>{
    await writeFile(path,updated)
    await f.expectText('.change-entry','2 处更新')
    await p.focus('main')
    await focus('F6','.change-entry')
    await focus('Enter','#changes [title="下一处"]')
    const next=await ax('#changes [title="下一处"]')
    assert.equal(next.name,'下一处')
    assert.match(next.description,/修改，第 1 处，共 2 处，分组预算/)
    await key('Enter')
    await f.expectText('.change-status','此处删去 1 段')
    assert.match((await ax('.change-back')).description,/此处删去 1 段，第 2 处，共 2 处，路线/)
    await focus('Escape','main')
    await wait(()=>document.querySelector('main').scrollTop===0)
    await see('.change-entry')
    assert.equal(await readFile(path,'utf8'),updated)
  })
  await step('focus mode has an exit and restores navigation on return',async()=>{
    await shortcut('Shift+f')
    await see('#focus-tools')
    await focus('F6','#focus-tools button')
    await focus('Shift+F6','main')
    await key('Escape')
    await hide('#focus-tools')
    await focus('F6','.change-entry')
  })
  let route=join(f.root,'江上行.md')
  const routeIntro='# 江上行\n\n第一节导语。'
  const stops=Array.from({length:520},(_,i)=>'## 第 '+(i+1)+' 站\n\n'+
    '沿江两公里，经过市集。'.repeat(5)+'\n\n请留意站牌 '+i+'。').join('\n\n')
  const painted=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  const saveRoute=async(text,notice)=>{
    await writeFile(route,text)
    await f.expectText('main article:not([aria-hidden])',notice)
    await painted()
  }
  await step('a stable outline destination survives inserted headings and the next keyboard command',async()=>{
    await writeFile(route,routeIntro+'\n\n'+stops)
    await f.open(route)
    await f.expectText('main article:not([aria-hidden]) h1','江上行')
    await click('#toggle-outline')
    await see('#outline.windowed')
    await p.focus('main')
    await focus('F6',link('江上行'))
    await focus('End',link('第 520 站'))
    await saveRoute(routeIntro+'\n\n## 前言\n\n换乘安排。\n\n'+stops,'换乘安排。')
    await active(link('第 520 站'))
    assert.match((await ax('.toc-link:focus')).description,/第 522 项，共 522 项/)
    assert.equal(await top(),0)
    await focus('ArrowUp',link('第 519 站'))
    await focus('ArrowDown',link('第 520 站'))
  })
  await step('scrolling the article keeps the focused outline row mounted until Escape',async()=>{
    await resize(665,480)
    await p.locator('main').evaluate(el=>el.scrollTop=el.scrollHeight/3)
    await wait(()=>document.querySelector('main').ariaDescription?.includes('站'))
    await painted()
    await active(link('第 520 站'))
    assert.ok(await p.locator('.toc-link').count()<100)
    assert.ok(await p.locator('.toc-link:focus').evaluate(el=>{
      const box=el.closest('nav').getBoundingClientRect(),r=el.getBoundingClientRect()
      return r.top>=box.top-1 && r.bottom<=box.bottom+1
    }))
    await f.screen('outline-keyboard-update')
    const at=await top()
    await focus('Escape','main')
    await wait(()=>{
      const current=document.querySelector('#outline [aria-current] .toc-link')
      return current && '当前章节，'+current.title===document.querySelector('main').ariaDescription
    })
    assert.ok(Math.abs(await top()-at)<2)
    await resize(1220,860)
  })
  await step('shorter outlines resume following the article without blurring a retained fold button',async()=>{
    const current=routeIntro+'\n\n'+stops.split('## 第 261 站')[0]+'终点在这里。'
    await saveRoute(current,'终点在这里。')
    await hide('#outline.windowed')
    await p.locator('main').evaluate(el=>el.scrollTop=0)
    await wait(()=>document.querySelector('main').ariaDescription==='当前章节，江上行')
    await p.focus('main')
    await focus('F6',link('江上行'))
    await focus('End',link('第 260 站'))
    await p.locator('main').evaluate(el=>el.scrollTop=el.scrollHeight/3)
    await wait(()=>document.querySelector('main').ariaDescription.includes('站'))
    await active(link('第 260 站'))
    await focus('Escape','main')
    await wait(()=>{
      const row=document.querySelector('#outline [aria-current]')?.getBoundingClientRect()
      const nav=document.querySelector('#outline').getBoundingClientRect()
      return row && row.top>=nav.top-1 && row.bottom<=nav.bottom+1
    })
    const button=p.locator('main article:not([aria-hidden]) h1 .section-toggle')
    await button.focus()
    const original=await button.elementHandle()
    await original.evaluate(el=>el.addEventListener('blur',()=>{el.lost=true},{once:true}))
    await saveRoute(current.replace('第一节导语','新的导语'),'新的导语。')
    assert.ok(await original.evaluate(el=>el===document.activeElement && !el.lost))
    await original.dispose()
  })
  await step('markers and fold controls keep focus, with safe fallbacks for ambiguous and missing chapters',async()=>{
    route=join(f.root,'渡船.md')
    const small=routeIntro+'\n\n## 换乘\n\n东岸站。\n\n### 班次\n\n七点开船。'
    await writeFile(route,small)
    await f.open(route)
    await f.expectText('main article:not([aria-hidden])','七点开船。')
    await p.locator('main').evaluate(el=>el.scrollTop=0)
    const twist='#outline .twist[aria-label="折叠或展开 换乘"]'
    await p.focus(twist)
    const later=small.replace('东岸站','西岸站')
    await saveRoute(later,'西岸站。')
    await active(twist)
    const marker='.toc-change[title^="换乘，"]'
    await p.focus(marker)
    const latest=small.replace('东岸站','南岸站')
    await saveRoute(latest,'南岸站。')
    await active(marker)
    await saveRoute(small,'东岸站。')
    await active(link('换乘'))
    const oldLink=await p.locator(link('换乘')).elementHandle()
    await shortcut('r')
    await wait(el=>!el.isConnected,oldLink)
    await oldLink.dispose()
    await active(link('换乘'))
    await saveRoute(latest+'\n\n## 换乘\n\n第二处换乘。','第二处换乘。')
    await active(link('江上行'))
    await saveRoute('临时通知，今天停航。','今天停航。')
    await active('main')
    await click('#toggle-outline')
  })
  await step('a focused fold button stays usable when reloading a closed chapter',async()=>{
    const original=routeIntro+'\n\n## 换乘\n\n第一班船。\n\n## 返程\n\n原路返回。'
    await saveRoute(original,'第一班船。')
    const fold='main article:not([aria-hidden]) h2 .section-toggle'
    await p.locator(fold).first().focus()
    await focus('Enter',fold+'[aria-expanded=false]')
    await saveRoute(original.replace('第一班','第二班'),'第二班船。')
    await active(fold+'[aria-expanded=false]')
    assert.match((await ax('main .section-toggle:focus')).description,/2 级标题，换乘/)
    await focus('Enter',fold+'[aria-expanded=true]')
    await see('main p:text-is("第二班船。")')
    await saveRoute(routeIntro+'\n\n## 返程\n\n末班车。','末班车。')
    await active('main')
  })
  await step('row labels track the sticky header in a wide table, without covering wide or merged cells',async()=>{
    await resize(665,480)
    const tablePath=join(f.root,'明细.md')
    const labels=['站点','人数','预约','借出','归还','到站时间','剩余件数','最后班次','结算金额','确认人员']
    const columns=cells=>'| '+cells.join(' | ')+' |'
    const table=first=>[columns([first,...labels.slice(1)]),columns(labels.map(()=>'---')),
      ...Array.from({length:24},(_,i)=>columns(['站点'+i,...labels.slice(1).map(()=>123)]))].join('\n')
    await writeFile(tablePath,['# 明细',table('站点'),table('特别长的第一列表头不能挡住后面的数字'),
      '<table><thead><tr><th>站点</th><th>件数</th><th>时间</th></tr></thead><tbody><tr><td colspan="3">合计</td></tr></tbody></table>'].join('\n\n'))
    await f.open(tablePath)
    await see('main .table-scroll.pin-label')
    const verify=async selector=>{
      const scroll=p.locator(selector).first()
      await scroll.evaluate(el=>{
        const main=el.closest('main')
        if(main) main.scrollTop+=el.getBoundingClientRect().top-main.getBoundingClientRect().top+280
        else el.scrollTop=280
        el.scrollLeft=el.scrollWidth
      })
      await wait(selector=>{
        const el=document.querySelector(selector)
        const left=el.getBoundingClientRect().left
        const head=el.querySelector('th').getBoundingClientRect()
        const row=el.querySelector('td').getBoundingClientRect()
        const top=(el.closest('main')??el).getBoundingClientRect().top
        return el.scrollLeft>0 && Math.abs(row.left-left)<=1 && Math.abs(head.left-row.left)<1 && Math.abs(head.top-top)<=1
      },selector)
    }
    await verify('main .table-scroll')
    assert.deepEqual(await p.locator('main .table-scroll').evaluateAll(rows=>rows.map(el=>el.classList.contains('pin-label'))),[true,false,false])
    await click('main .table-box>button')
    await see('#wide article.pin-label')
    await active('#wide th:first-child')
    await focus('ArrowDown','#wide tbody tr:first-child td:first-child')
    await focus('End','#wide tbody tr:first-child td:last-child')
    assert.match((await ax('#wide td:focus')).description,/站点0，确认人员，第 2 行，第 10 列/)
    await key('Enter')
    await f.app.evaluate(async({clipboard})=>{
      for(let n=0;n<100 && clipboard.readText()!=='123';n++) await new Promise(done=>setTimeout(done,30))
    })
    assert.equal(await f.clip(),'123')
    await focus('ArrowLeft','#wide tbody tr:first-child td:nth-child(9)')
    await focus('Home','#wide tbody tr:first-child td:first-child')
    await focus('ArrowRight','#wide tbody tr:first-child td:nth-child(2)')
    assert.ok(await p.locator('#wide td:focus').evaluate(el=>{
      const rect=el.getBoundingClientRect()
      return rect.left>=el.previousElementSibling.getBoundingClientRect().right-1
    }))
    assert.equal(await p.locator('#wide [tabindex="0"]').count(),1)
    await verify('#wide article')
    await key('Escape')
    await hide('#wide')
    assert.equal(await p.locator('#wide .pin-label').count(),0)
    await resize(1440,920)
    await see('main .table-scroll')
    await click('main .table-box>button')
    await see('#wide article')
    assert.ok(await p.locator('#wide article').evaluate(el=>el.scrollWidth===el.clientWidth && !el.classList.contains('pin-label')))
    await key('Escape')
  })
  await step('a queued close cannot clear a second table opened immediately in the same dialog',async()=>{
    await hide('#wide')
    await resize(665,480)
    await click('main .table-box>button')
    await see('#wide article.pin-label')
    const state=await p.evaluate(async()=>{
      const dialog=document.querySelector('#wide')
      const copy=dialog.querySelector('article')
      const closed=new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}))
      dialog.querySelector('button').click()
      const cleared=!copy.firstElementChild && !copy.classList.contains('pin-label') && !copy.onscroll
      const next=document.querySelectorAll('main .table-box>button')[1]
      next.focus()
      next.click()
      await closed
      await new Promise(resolve=>requestAnimationFrame(resolve))
      return {cleared,open:dialog.open,heading:copy.querySelector('th')?.textContent,
        pinned:copy.classList.contains('pin-label'),active:document.activeElement===copy.querySelector('th')}
    })
    assert.deepEqual(state,{cleared:true,open:true,heading:'特别长的第一列表头不能挡住后面的数字',
      pinned:false,active:true})
    await focus('ArrowDown','#wide tbody tr:first-child td:first-child')
    await key('Escape')
    await hide('#wide')
    assert.equal(await p.locator('#wide table').count(),0)
    assert.equal(await p.locator('main .table-box>button').nth(1).evaluate(el=>document.activeElement===el),true)
    await resize(1440,920)
  })
  await step('a clipped 45 cannot be read as 5, and exports keep the entire table',async()=>{
    const file=join(f.root,'站点.md')
    const source=(await readFile('examples/沿河流动图书馆.md','utf8')).split('\n').filter(row=>row.startsWith('|')).join('\n')
      .replace('| 35 | 41 |','| [35](#站点) | 41 |')
    await writeFile(file,source)
    await resize(1220,860)
    await f.open(file)
    const selector='main .pin-label tbody tr:nth-child(2)'
    await see(selector)
    const row=p.locator(selector)
    assert.equal(await row.locator('td:nth-child(5)').innerText(),'45')
    // Stop with the frozen label bisecting the number, regardless of font.
    await row.evaluate(tr=>{
      const range=document.createRange()
      range.selectNodeContents(tr.cells[4])
      const bounds=range.getBoundingClientRect()
      tr.closest('.pin-label').scrollLeft+=(bounds.left+bounds.right)/2-tr.cells[0].getBoundingClientRect().right
    })
    await wait(selector=>{
      const tr=document.querySelector(selector)
      const label=tr.cells[0].getBoundingClientRect()
      const cut=tr.cells[4].getBoundingClientRect()
      const y=(cut.top+cut.bottom)/2
      const at=x=>document.elementFromPoint(x,y)?.closest('td')
      const next=tr.cells[5].getBoundingClientRect()
      return cut.left<label.right && cut.right>label.right+4 && at(label.right-4)===tr.cells[0] &&
        !at(label.right+4) && at((next.left+next.right)/2)===tr.cells[5]
    },selector)
    const html=join(f.root,'站点.html')
    await f.option(html)
    await click('header [data-menu=export]')
    await click('#menu [data-command=html]')
    await f.expectText('#toast','网页已导出')
    const page=await readFile(html,'utf8')
    const body=page.slice(page.indexOf('<body>'))
    assert.match(body,/楝树湾[\s\S]*?>45<\/td>[\s\S]*?>17<\/td>/)
    assert.doesNotMatch(body,/pin-label|--visible-columns/)
    const link=p.locator('main .pin-label tbody a').first()
    await link.focus()
    await wait(()=>{
      const link=document.querySelector('main .pin-label tbody a')
      const rect=link.getBoundingClientRect()
      return document.elementFromPoint((rect.left+rect.right)/2,(rect.top+rect.bottom)/2)===link
    })
    await row.evaluate(tr=>tr.closest('.pin-label').scrollLeft=0)
    await wait(selector=>{
      const cell=document.querySelector(selector).cells[4]
      const rect=cell.getBoundingClientRect()
      return document.elementFromPoint((rect.left+rect.right)/2,(rect.top+rect.bottom)/2)===cell
    },selector)
    assert.equal(await readFile(file,'utf8'),source)
  })
  await cdp.detach()
  f.done()
  await f.stop()
} finally {await f.cleanup()}
