import {_electron} from 'playwright-core'
import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdir,mkdtemp,realpath,rm} from 'node:fs/promises'
import {once} from 'node:events'

export const mod=process.platform==='darwin'?'Meta':'Control'
export const editor='.edit-source .cm-content'
export const timeout=Number(process.env.MOYUE_TEST_TIMEOUT)||30000

export async function fixture(name) {
  const dir=await realpath(await mkdtemp(join(tmpdir(),'moyue-'+name+'-')))
  const profile=join(dir,'profile'),draft=join(profile,'editing-draft.json')
  const root=join(dir,'写作 资料')
  await mkdir(root)
  await mkdir('test-results',{recursive:true})
  const errors=[],requests=[]
  let app,p,steps=0

  async function launch(path) {
    const args=[process.env.TEST_ASAR||'.','--user-data-dir='+profile]
    if(process.platform==='linux') args.push('--no-sandbox','--disable-gpu')
    if(path) args.push(path)
    const startup=Math.max(timeout,60000)
    app=await _electron.launch({args,timeout:startup})
    app.on('window',page=>page.on('pageerror',e=>errors.push(e.message)))
    p=await app.firstWindow({timeout:startup})
    p.setDefaultTimeout(timeout)
    p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
    p.on('console',msg=>{if(msg.type()==='error') console.error(msg.text().slice(0,180))})
    p.on('request',request=>{if(/^https?:/i.test(request.url())) requests.push(request.url())})
    await app.evaluate(({dialog})=>{
      globalThis.choices={save:[],open:[],options:[]}
      dialog.showSaveDialog=async(_win,options)=>{
        globalThis.choices.options.push(options)
        const filePath=globalThis.choices.save.shift()
        return {filePath,canceled:!filePath}
      }
      dialog.showOpenDialog=async()=>{
        const file=globalThis.choices.open.shift()
        return {filePaths:file?[file]:[],canceled:!file}
      }
    })
    await p.waitForSelector('#writing, main article > *, #home:not([hidden])')
  }
  const option=(filePath,mode='save')=>app.evaluate((_e,[file,mode])=>globalThis.choices[mode].push(file),[filePath,mode])
  const lastOptions=()=>app.evaluate(()=>globalThis.choices.options.at(-1))
  const click=s=>p.locator(s).first().click()
  const see=s=>p.locator(s).first().waitFor({state:'visible'})
  const hide=s=>p.locator(s).first().waitFor({state:'hidden'})
  const wait=(fn,arg)=>p.waitForFunction(fn,arg)
  const expectText=(s,text)=>wait(([s,text])=>document.querySelector(s)?.textContent.includes(text),[s,text])
  const key=k=>p.keyboard.press(k)
  const shortcut=k=>key(mod+'+'+k)
  const insert=text=>p.keyboard.insertText(text)
  const dirty=()=>see('#writing[data-dirty=true]')
  const saved=()=>see('#writing[data-dirty=false][data-busy=false]')
  const finish=async()=>{await click('#edit-done');await hide('#writing')}
  const choice=button=>click('#edit-confirm [data-choice='+button+']')
  const discard=async()=>{await click('#edit-done');await choice('discard');await hide('#writing')}
  const tool=name=>click('[data-tool="'+name+'"]')
  const open=path=>app.evaluate(({app},path)=>app.emit('open-file',{preventDefault(){}},path),path)
  const screen=name=>p.screenshot({path:resolve('test-results',name+'.png'),timeout:Math.max(60000,timeout)})
  const resize=async(width,height)=>{
    await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(...size),[width,height])
    await wait(([w,h])=>innerWidth===w && innerHeight===h,[width,height])
  }
  const clip=()=>app.evaluate(({clipboard})=>clipboard.readText())
  async function paste(text,selectAll=false) {
    await p.focus(editor)
    if(selectAll) await shortcut('a')
    await app.evaluate(({clipboard},text)=>clipboard.writeText(text),text)
    await shortcut('v')
  }
  async function copy() {
    await p.focus(editor)
    await shortcut('a')
    await shortcut('c')
    return clip()
  }
  async function stop(crash=false) {
    if(!app) return
    if(crash) {
      const proc=app.process(),terminated=once(proc,'exit')
      proc.kill('SIGKILL')
      await terminated
    } else await app.close()
    app=undefined
  }
  const step=async(title,check)=>{
    console.log('RUN',steps+1,title)
    await check()
    assert.deepEqual(errors,[])
    console.log('PASS',++steps,title)
  }
  const done=()=>{
    assert.deepEqual(errors,[])
    assert.deepEqual(requests,[])
    console.log(steps,name,'scenarios passed')
  }
  async function cleanup() {
    // If startup failed, keep the launch error instead of trying to
    // screenshot a window that was never created.
    if(app && p && !p.isClosed()) {
      await screen(name+'-last').catch(()=>{})
      console.log('At close:',await p.evaluate(()=>[
        document.querySelector('.edit-notice')?.innerText,document.querySelector('#toast')?.innerText,
        document.querySelector('dialog[open]')?.innerText,document.querySelector('.edit-state')?.innerText
      ]).catch(()=>[]))
      await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0]?.destroy()).catch(()=>{})
    }
    if(app) await app.close().catch(()=>{})
    await rm(dir,{recursive:true,force:true,maxRetries:3})
  }
  return {dir,profile,draft,root,errors,requests,get app(){return app},get p(){return p},
    launch,option,lastOptions,click,see,hide,wait,expectText,key,shortcut,insert,dirty,saved,
    finish,choice,discard,tool,open,screen,resize,paste,copy,clip,stop,step,done,cleanup}
}
