import assert from 'node:assert/strict'
import {mkdtemp,mkdir,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright-core'
import {prepareTrial} from '../scripts/prepare-trial.mjs'
import {encodeDevice,parse} from '../trials/protocol.mjs'

const temp=await mkdtemp(join(tmpdir(),'moyue-observer-'))
const timeout=Number(process.env.MOYUE_TEST_TIMEOUT)||45000
let browser
try {
  const dir=await prepareTrial(temp)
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
  await text('#notice','已合并')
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
  for(const width of [665,385,1440]) {
    await p.setViewportSize({width,height:width===1440?960:480})
    for(const section of ['reading','width','mac','overview']) {
      await go(section)
      await p.locator('nav a[aria-current][href="#'+section+'"]').waitFor()
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),section+' overflow at '+width)
    }
  }
  assert.deepEqual(external,[])
  assert.deepEqual(errors,[])
  console.log('PASS 5 narrow and wide layouts without network traffic')
  console.log('5 trial-ui scenarios passed')
} finally {
  await browser?.close()
  await rm(temp,{force:true,recursive:true})
}
