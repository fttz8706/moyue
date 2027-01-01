import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,mkdir,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright-core'
import {prepareTrial} from '../scripts/prepare-trial.mjs'
import {reportMarkdown,trialReport} from '../trials/report.mjs'
import {encode,encodeDevice,parse} from '../trials/protocol.mjs'
import {measurements,testBuilds} from './measurement-fixture.mjs'
import {metric} from '../scripts/reading-metrics.mjs'

const temp=await mkdtemp(join(tmpdir(),'moyue-observer-'))
const timeout=Number(process.env.MOYUE_TEST_TIMEOUT)||45000
let browser
try {
  const kit=process.env.MOYUE_TEST_KIT
  const dir=kit?join(kit,'离线试读'):await prepareTrial(temp)
  await mkdir('test-results',{recursive:true})
  browser=await chromium.launch({timeout,executablePath:process.env.MOYUE_CHROMIUM})
  const p=await browser.newPage({viewport:{width:1220,height:860},acceptDownloads:true,reducedMotion:'reduce'})
  p.setDefaultTimeout(timeout)
  const external=[],errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(/^(https?|wss?):/i.test(r.url())) external.push(r.url())})
  const open=()=>p.goto(pathToFileURL(join(dir,'index.html')).href)
  const click=selector=>p.locator(selector).first().click()
  const go=name=>click('nav a[href="#'+name+'"]')
  const field=name=>p.locator('[name="'+name+'"]')
  const text=(selector,part)=>p.locator(selector).filter({hasText:part}).first().waitFor({state:'visible'})
  const shot=name=>p.screenshot({path:join('test-results','trial-'+name+'.png'),fullPage:true})
  await open()
  await text('main','尚未完成八人试读')
  assert.ok(await p.locator('#import').isHidden())
  assert.ok(await p.locator('.brand').evaluate(el=>el.offsetHeight<50))
  await shot('overview')
  await go('reading')
  await field('P01.M.budget').waitFor()
  assert.ok(await field('P01.M.budget').isDisabled())
  await field('P01.consent').check()
  const task=p.context().waitForEvent('page')
  await click('fieldset a')
  const card=await task
  await card.locator('h1').waitFor()
  assert.doesNotMatch(await card.locator('body').innerText(),/8 万元|80,000|核对要点/)
  await card.getByText('下一题',{exact:false}).click()
  await card.getByText('下一题',{exact:false}).click()
  await card.getByText('预算合计 8 万元',{exact:false}).waitFor()
  await card.close()
  await field('P01.M.budget').selectOption('独立完成')
  await field('P01.M.edited').selectOption('无')
  await field('P01.M.private').selectOption('有')
  await text('#warning','暂停试读')
  await field('P01.M.private').selectOption('无')
  await p.getByRole('button',{name:'P02'}).click()
  await field('P02.M.budget').waitFor()
  assert.equal(await field('P02.M.budget').inputValue(),'')
  await go('overview')
  await text('table tr','1 / 8')
  await go('mac')
  await field('arm64.system').fill('无效版本')
  await click('#save')
  await text('#notice','格式不正确')
  await field('arm64.system').fill('15.4')
  const download=p.waitForEvent('download')
  await click('#save')
  const file=await download
  const path=join(temp,'result.json')
  await file.saveAs(path)
  const saved=await readFile(path,'utf8')
  assert.deepEqual(parse(saved),{'P01.consent':'同意','P01.M.budget':'独立完成','P01.M.private':'无','P01.M.edited':'无','arm64.system':'15.4'})
  console.log('PASS 1 consent, separate participants, risk warning and validated export')
  await open()
  await p.setInputFiles('#import',path)
  await text('#notice','已载入记录')
  await p.setInputFiles('#import',{name:'bad.json',mimeType:'application/json',buffer:Buffer.from(saved.replace('独立完成','<b>bad</b>'))})
  await text('#notice','当前内容已保留')
  await go('mac')
  const exportArm=()=>p.getByRole('button',{name:'仅导出Apple 芯片记录'}).click()
  await exportArm()
  await text('#notice','请填好应用版本')
  const arm={'arm64.system':'15.4','arm64.app':'2.4.3','arm64.digest':'0123456789ab',
    'arm64.V0116':'通过','arm64.V0117':'未通过','arm64.V0118':'受阻'}
  await click('main details summary')
  await text('main details p','分栏核对')
  for(const index of [16,17,18]) {
    const name='arm64.V01'+index
    assert.equal(await field(name).inputValue(),'')
    await field(name).selectOption(arm[name])
  }
  await shot('device')
  await field('arm64.app').fill(arm['arm64.app'])
  await field('arm64.digest').fill(arm['arm64.digest'])
  const device=p.waitForEvent('download')
  await exportArm()
  const deviceFile=join(temp,'device.json')
  await (await device).saveAs(deviceFile)
  assert.deepEqual(JSON.parse(await readFile(deviceFile,'utf8')).values,arm)
  const merge=async values=>{
    const pending=p.waitForEvent('filechooser')
    await p.getByRole('button',{name:'合并设备记录'}).click()
    await (await pending).setFiles({name:'intel.json',mimeType:'application/json',buffer:Buffer.from(encodeDevice(values,'x64'))})
  }
  const intel={'x64.system':'14.1','x64.app':'2.4.3','x64.digest':'0123456789ab','x64.V010':'受阻'}
  await merge({...intel,'x64.app':'2.4.0'})
  await text('#notice','未合并')
  await merge(intel)
  await text('#notice','已合并Intel记录')
  await go('report')
  await text('main h1','墨阅试读汇总')
  assert.doesNotMatch(await p.locator('body').innerText(),/P0\d|0123456789ab|Intel|Apple 芯片/)
  await text('#notice','有未导出的记录')
  await go('mac')
  assert.equal(await field('x64.V010').inputValue(),'受阻')
  await merge({...intel,'x64.V010':'通过'})
  await text('#notice','未合并')
  assert.equal(await field('x64.V010').inputValue(),'受阻')
  const combined=p.waitForEvent('download')
  await click('#save')
  const combinedFile=join(temp,'combined.json')
  await (await combined).saveAs(combinedFile)
  assert.deepEqual(parse(await readFile(combinedFile,'utf8')),{...parse(saved),...arm,...intel})
  console.log('PASS 2 single-device export and conflict-safe merge without losing trial data')
  await go('overview')
  for(const [group,passed] of [['V01','1 / 19'],['R13','0 / 5'],['V04','0 / 7']]) {
    const row=p.locator('tr').filter({hasText:group+' · '})
    assert.equal(await row.locator('td').nth(1).textContent(),passed)
  }
  await click('main details summary')
  await text('main details h3','待补资料')
  await text('main details h3','未通过 · 1 项')
  await text('main details h3','受阻 · 1 项')
  await shot('device-summary')
  await p.getByRole('button',{name:/Apple 芯片 · 未通过 · V01 · R19/}).click()
  await field('arm64.V0117').waitFor()
  assert.equal(await p.evaluate(()=>document.activeElement.name),'arm64.V0117')
  assert.equal(await field('arm64.V0117').inputValue(),'未通过')
  await p.goBack()
  await p.locator('main details summary').filter({hasText:'Intel'}).click()
  await p.getByRole('button',{name:'Intel · 待补资料 · 系统构建号'}).click()
  await field('x64.build').waitFor()
  assert.equal(await p.evaluate(()=>document.activeElement.name),'x64.build')
  assert.equal(await field('x64.V010').inputValue(),'受阻')
  console.log('PASS 3 V01 updates, separate speech and signing totals, missing equipment and check results')
  await go('reading')
  assert.equal(await field('P01.M.budget').inputValue(),'独立完成')
  p.once('dialog',dialog=>dialog.accept())
  await field('P01.consent').uncheck()
  await go('overview')
  await text('main','尚未完成八人试读')
  assert.equal(await p.locator('main td').filter({hasText:'1 / 8'}).count(),0)
  console.log('PASS 4 local import, reject unexpected data and erase withdrawn observations')
  await go('report')
  const summary=p.getByRole('button',{name:'下载 Markdown 汇总'})
  assert.ok(await summary.isDisabled())
  await go('width')
  await field('P01.consent').check()
  const widths={}
  for(const w of [800,720]) {
    const prefix='P01.'+w+'.'
    for(const [name,val] of Object.entries({wrap:'顺畅',return:'一次回到原句',comfort:'4'})) {
      await field(prefix+name).selectOption(val)
      widths[prefix+name]=val
    }
    await field(prefix+'answer').fill('17')
    if(w===800) await field(prefix+'time').fill('20')
    widths[prefix+'answer']='17'
    widths[prefix+'time']=w===800?'20':'18'
  }
  await go('overview')
  await p.getByRole('button',{name:'P01 · 720 px · 待补 1 项'}).click()
  assert.equal(await p.evaluate(()=>document.activeElement.name),'P01.720.time')
  assert.equal(await field('P01.800.time').inputValue(),'20')
  await field('P01.720.time').fill('0')
  await go('report')
  assert.ok(await summary.isDisabled())
  await p.getByRole('button',{name:'修正记录格式'}).click()
  assert.equal(await p.evaluate(()=>document.activeElement.name),'P01.720.time')
  assert.equal(await field('P01.720.time').getAttribute('aria-invalid'),'true')
  await field('P01.720.time').fill('18')
  await go('report')
  await text('main','1 人第二次更快')
  const downloadReport=async()=>{
    const downloading=p.waitForEvent('download')
    await summary.click()
    const result=await downloading
    assert.match(result.suggestedFilename(),/^墨阅试读汇总-.*\.md$/)
    const reportFile=join(temp,result.suggestedFilename())
    await result.saveAs(reportFile)
    return readFile(reportFile,'utf8')
  }
  const paired=await downloadReport()
  assert.ok(paired.includes('| 720 px | 1 / 1 | 18 | 1 / 1 | 1 / 1 | 4 |'))
  assert.doesNotMatch(paired,/P01|系统拼音|arm64|0123456789ab/)
  assert.ok(await p.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))))
  await text('#notice','另用页首')
  console.log('PASS 5 incomplete pairs, correcting a field, paired width export and unsaved-record warning')

  const complete={...arm,...widths,'P01.consent':'同意','P02.consent':'同意','P02.M.private':'有'}
  for(const tool of ['M','F']) {
    const row='P01.'+tool+'.'
    for(const task of ['budget','footnote','feedback','updates','back']) {
      complete[row+task]='独立完成'
      complete[row+task+'Issue']='无'
    }
    for(const key of ['intro','money','deleted']) complete[row+key]='已找到'
    for(const key of ['private','edited','lost']) complete[row+key]='无'
    complete[row+'seconds']=tool==='M'?'32':'40'
    complete[row+'errors']='0'
  }
  complete['P01.F.footnoteIssue']='找不到脚注'
  p.once('dialog',dialog=>dialog.accept())
  await p.setInputFiles('#import',{name:'trial.json',mimeType:'application/json',buffer:Buffer.from(encode(complete))})
  await text('#notice','已载入记录')
  await text('main','暂停试读')
  await text('#warning','暂停试读')
  await text('main','已完整记录两轮 1 / 8 人')
  assert.doesNotMatch(await p.locator('body').innerText(),/P0\d|0123456789ab/)
  const draft=await downloadReport()
  assert.equal(draft,reportMarkdown(trialReport(complete)))
  assert.ok(draft.includes('| 脚注返回 | 找不到脚注 | 0 | 1 |'))
  assert.doesNotMatch(draft,/P0\d|0123456789ab|arm64|x64|\.consent/)
  await shot('report')
  await go('overview')
  await text('#warning','P02')
  await p.getByRole('button',{name:/P02 · 墨阅 · 待补/}).click()
  assert.equal(await p.evaluate(()=>document.activeElement.name),'P02.M.budget')
  assert.equal(await field('P02.M.private').inputValue(),'有')
  p.once('dialog',dialog=>dialog.accept())
  await field('P02.consent').uncheck()
  await go('report')
  const updated=await downloadReport()
  assert.doesNotMatch(updated,/暂停试读/)
  assert.equal(await p.locator('#warning').innerText(),'')
  assert.ok(updated.includes('| 复制私人内容 | 0 / 1 | 0 / 1 |'))
  console.log('PASS 6 report preview and Markdown exclude personal and device details and respect withdrawals')
  await go('performance')
  const builds={...testBuilds}
  if(kit) for(const key of Object.keys(builds)) {
    const data=await readFile(join(kit,'mac-comparison',key+'.asar'))
    builds[key]=createHash('sha256').update(data).digest('hex')
  }
  const selectRuns=async(data)=>{
    const chooser=p.waitForEvent('filechooser')
    await p.getByRole('button',{name:'选择测量文件'}).click()
    const files=Object.entries(data).map(([id,run])=>({
      name:id+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(run))
    }))
    await (await chooser).setFiles(files.reverse())
  }
  await selectRuns(measurements(builds,'linux'))
  await text('main','非 Mac 诊断')
  assert.equal(await p.getByRole('button',{name:'核对待确认资料'}).count(),0)
  const mixed=measurements(builds)
  mixed['candidate-b'].environment.experiment='different'
  await selectRuns(mixed)
  await text('main','批次不一致')
  assert.equal(await p.locator('main table').count(),0)
  if(kit) {
    await selectRuns(measurements({...builds,candidate:testBuilds.candidate}))
    await text('main','候选与本工具包的资源摘要不同')
  }
  const runs=measurements(builds)
  runs['candidate-a'][1048576]=metric(Array(30).fill(1100.001))
  await selectRuns({...runs,summary:{withinLimits:true}})
  await text('main','A 轮超标')
  assert.equal(await p.locator('main td').filter({hasText:'超过 10%'}).count(),2)
  await p.getByText('查看四次运行的耗时和系统负载').click()
  await text('main details td','1100.001 / 1100.001')
  assert.deepEqual(await p.locator('main details tr td:first-child').allTextContents(),['main-a','candidate-a','candidate-b','main-b'])
  await text('main',kit?'两份资源摘要均与工具包一致':'请另核对两份资源的完整摘要')
  assert.ok((await p.locator('main .danger').textContent()).includes('1 MiB P95'))
  await text('main td','不一致')
  await p.getByRole('button',{name:'核对待确认资料'}).click()
  assert.equal(await p.evaluate(()=>document.activeElement.name),'arm64.app')
  assert.equal(await field('arm64.app').inputValue(),arm['arm64.app'])
  assert.equal(await field('arm64.digest').inputValue(),arm['arm64.digest'])
  assert.equal(await field('arm64.hot').inputValue(),'')
  await field('arm64.app').fill('2.4.4')
  await field('arm64.digest').fill(builds.candidate.slice(0,12))
  await go('performance')
  await text('main','查看设备记录')
  assert.equal(await p.locator('main td').filter({hasText:/^一致$/}).count(),3)
  await shot('performance')
  await go('report')
  assert.equal(await downloadReport(),updated)
  await go('performance')
  await p.getByRole('button',{name:'清除复核结果'}).click()
  assert.equal(await p.locator('main table').count(),0)
  const precise=measurements(builds)
  precise['candidate-b'][51200]=metric(Array(30).fill(399.998))
  precise['candidate-b'].refresh=metric(Array(30).fill(1999.999))
  await selectRuns(precise)
  await text('main','两轮耗时均在阈值内')
  await click('main details summary')
  await text('main details p',builds.candidate)
  await text('#notice','有未导出的记录')
  console.log('PASS 7 recompute timings offline, reject mixed files and check device fields without changing them')
  for(const width of [665,385,1440]) {
    await p.setViewportSize({width,height:width===1440?960:480})
    for(const section of ['performance','reading','width','mac','overview','report']) {
      await go(section)
      await p.locator('nav a[aria-current][href="#'+section+'"]').waitFor()
      if(section==='performance') {
        if(!await p.locator('main details').first().evaluate(el=>el.open)) await click('main details summary')
        await text('main details p',builds.candidate)
        const runs=p.locator('main details').last()
        if(!await runs.evaluate(el=>el.open)) await runs.locator('summary').click()
        await text('main td','1999.999 ms')
        assert.equal(await runs.getByRole('columnheader').count(),5)
        assert.equal(await runs.locator('.run-label:visible').count(),width<=670?16:0)
        assert.ok(await p.locator('main .scroll').evaluateAll(tables=>
          tables.length===4 && tables.every(el=>el.clientWidth>=el.scrollWidth)),'clipped measurements at '+width)
      }
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),section+' overflow at '+width)
    }
  }
  assert.deepEqual(external,[])
  assert.deepEqual(errors,[])
  console.log('PASS 8 narrow and wide layouts without network traffic')
  console.log('8 trial-ui scenarios passed')
} finally {
  await browser?.close()
  await rm(temp,{force:true,recursive:true})
}
