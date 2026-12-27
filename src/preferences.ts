import {locale,configureLocale,isEnglish,t} from '../shared/i18n'
import type {LanguageChoice,PaperChoice,Preferences} from '../shared/locale'
import {prefs,style} from './appearance'
import {icon} from './icons'
import {el} from './ui'

let pending=Promise.resolve(true)
export function savePreference(values:Partial<Preferences>,apply=false) {
  // Serialize quick successive changes so the latest paper choice cannot
  // accidentally reset a pending language preference (and vice versa).
  pending=pending.then(async()=>{
    const {language,paper,spellcheck,active}=locale
    const next=await window.reader.preferences({language,paper,spellcheck,...values},apply)
    if(!next) return false
    configureLocale(next)
    if(active!==next.active) {
      document.dispatchEvent(new Event('moyue-switch'))
      window.reader.reloadUI()
    }
    if(spellcheck!==next.spellcheck) document.dispatchEvent(new Event('moyue-spelling'))
    return true
  }).catch(()=>false)
  return pending
}

const resolved=(choice:LanguageChoice)=>choice==='system'?locale.systemLanguage:choice
async function confirmLanguage(language:LanguageChoice) {
  const dialog=el('dialog','','sheet')
  dialog.id='language-confirm'
  const symbol=el('div','','folder-symbol')
  symbol.append(icon('Languages',26))
  const heading=el('h2',t('更改界面语言？'))
  heading.id='language-question'
  dialog.setAttribute('aria-labelledby',heading.id)
  const buttons=el('div','','root-actions')
  const target=resolved(language)==='en'?'English':'简体中文'
  const subtitle=el('strong',target)
  const swap=isEnglish()?' / 立即切换':' / Switch Now'
  for(const [id,label] of [['cancel',t('取消')],['later',t('下次启动')],['apply',t('立即切换')+swap]]) {
    const button=el('button',label)
    button.dataset.switch=id
    button.onclick=()=>dialog.close(id)
    button.autofocus=id==='cancel'
    buttons.append(button)
  }
  dialog.append(symbol,heading,subtitle,el('p',t('文档和批注保持原样。若有未保存的编辑，墨阅会先请你确认。')),buttons)
  ;(document.getElementById('writing')||document.body).append(dialog)
  const answer=new Promise<string>(resolve=>dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue)})
  dialog.showModal()
  return answer
}

export function preferenceControls(menu:HTMLElement,beforeSwitch:()=>Promise<boolean>,
    toast:(message:string)=>void,close:()=>void) {
  function row(title:string,id:string,values:string[][],value:string) {
    const label=el('label',title,'choice-row')
    const select=el('select')
    select.id=id
    select.ariaLabel=title
    for(const [v,name] of values) select.add(new Option(name,v))
    select.value=value
    label.append(select)
    menu.append(label)
    return select
  }
  const error=()=>toast(t('无法保存设置，请检查本机存储权限'))
  menu.append(el('small',t('通用'),'section-name'))
  const language=row('Language / 语言','ui-language',
    [['system',t('系统设置')],['en','English'],['zh-CN','简体中文']],locale.language)
  const changeLanguage=async(choice:LanguageChoice)=>{
    close()
    // Pinning the currently displayed language or canceling a deferred
    // switch does not require interrupting or even closing a live editor.
    if(resolved(choice)===locale.active) {
      if(!await savePreference({language:choice})) error()
      return
    }
    const action=await confirmLanguage(choice)
    if(action!=='apply' && action!=='later') return
    if(action==='apply' && !await beforeSwitch()) return
    if(!await savePreference({language:choice},action==='apply')) error()
    else if(action==='later') toast(t('下次启动时生效'))
  }
  language.onchange=()=>void changeLanguage(language.value as LanguageChoice)
  if(resolved(locale.language)!==locale.active) {
    const deferred=el('div',t('下次启动时生效'),'pending-language')
    const button=el('button',t('立即切换'))
    button.onclick=()=>void changeLanguage(locale.language)
    deferred.append(button)
    menu.append(deferred)
  }
  const paper=row(t('PDF 纸张'),'pdf-paper',[['auto',t('自动')],['Letter','US Letter'],['A4','A4']],locale.paper)
  paper.onchange=async()=>{
    if(!await savePreference({paper:paper.value as PaperChoice})) {paper.value=locale.paper;error()}
  }
  const speed=row(t('英文阅读速度'),'reading-speed',[120,160,180,200,220,240,260,280,300,350,400,500]
    .map(n=>[String(n),n+' '+t('词/分')]),String(prefs.englishWpm))
  speed.title=t('阅读速度按英文词数计算')
  speed.onchange=()=>{
    prefs.englishWpm=Number(speed.value)
    style()
    document.dispatchEvent(new Event('moyue-statistics'))
  }
  if(locale.textServices) {
    const label=el('label',t('输入时检查拼写'))
    label.title=t('使用 macOS 的拼写词典')
    const check=el('input')
    check.id='spell-check'
    check.type='checkbox'
    check.checked=locale.spellcheck
    check.onchange=async()=>{
      if(!await savePreference({spellcheck:check.checked})) {check.checked=locale.spellcheck;error()}
    }
    label.append(check)
    menu.append(label)
  }
  menu.append(el('hr'))
}
