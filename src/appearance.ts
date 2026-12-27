import {t} from '../shared/i18n'
import {resolveFont} from './fonts'
import {chooseFont} from './font-picker'
import {mountIcons} from './icons'

export const defaults = {theme:'system', font:'sans', size:17, spacing:1.9, width:800,
  layout:'auto',englishWpm:240,customSpacing:false,customWidth:false,
  map:true,previews:true,gestures:true,remember:true, history:true,refresh:true, restore:true, sidebar:true}

export function readSettings():typeof defaults {
  try {
    const saved=JSON.parse(localStorage.getItem('settings') || '{}')
    const values={...defaults,...saved}
    if(saved.theme && !('layout' in saved)) values.layout='zh-CN'
    // Preserve the layout and any custom measurements from 2.4.
    values.customSpacing=saved.customSpacing??(values.spacing!==defaults.spacing)
    values.customWidth=saved.customWidth??(values.width!==defaults.width)
    if(!['auto','en','zh-CN'].includes(values.layout)) values.layout='auto'
    if(!Number.isInteger(values.englishWpm) || values.englishWpm<60 || values.englishWpm>1000) values.englishWpm=240
    return values
  }
  catch {return {...defaults}}
}

export const prefs = readSettings()
const root = document.documentElement
const system = matchMedia('(prefers-color-scheme: dark)')
export function style() {
  root.dataset.theme = prefs.theme === 'system' ? (system.matches?'dark':'light') : prefs.theme
  root.dataset.map=String(prefs.map)
  root.dataset.layout=prefs.layout
  root.style.setProperty('--english-leading',String(prefs.customSpacing?prefs.spacing:1.6))
  root.style.setProperty('--english-width',prefs.customWidth?prefs.width+'px':'66ch')
  const font = resolveFont(prefs.font)
  root.dataset.font = prefs.font = font.id
  root.style.setProperty('--font',font.family)
  root.style.setProperty('--size',prefs.size+'px')
  root.style.setProperty('--leading',String(prefs.spacing))
  root.style.setProperty('--measure',prefs.width+'px')
  root.classList.toggle('collapsed',!prefs.sidebar)
  localStorage.setItem('settings',JSON.stringify(prefs))
}
system.onchange = style

export function changeSize(delta:number) {
  prefs.size = delta ? Math.min(28,Math.max(13,prefs.size+delta)) : defaults.size
  style()
}

export function appearance(menu:HTMLElement) {
  menu.innerHTML = `
    <div class="menu-title">${t('阅读样式')}<button id="reset">${t('恢复默认')}</button></div>
    <div class="themes">
      <button data-theme-name="system"><i data-icon="Monitor"></i>${t('自动')}</button>
      <button data-theme-name="light"><i data-icon="Sun"></i>${t('明亮')}</button>
      <button data-theme-name="paper"><i data-icon="NotebookText"></i>${t('暖纸')}</button>
      <button data-theme-name="dark"><i data-icon="Moon"></i>${t('深色')}</button>
    </div>
    <div class="font-row">${t('字体')}<span class="segments">
      <button data-font-name="sans">${t('黑体')}</button><button data-font-name="serif">${t('宋体')}</button>
      <button id="more-fonts" title="${t('选择本机字体')}"><span>${t('更多')}</span><i data-icon="ChevronDown" data-size="12"></i></button>
    </span></div>
    <label>${t('版式')}<span class="segments">
      <button data-layout-choice="auto">${t('自动识别')}</button>
      <button data-layout-choice="en">${t('英文排版')}</button>
      <button data-layout-choice="zh-CN">${t('中文排版')}</button>
    </span></label>
    <label>${t('字号')}<span class="sizes"><button data-size-delta="-1" aria-label="${t('缩小文字')}"><i data-icon="Minus" data-size="15"></i></button>
    <button data-size-delta="0" title="${t('默认字号')}"></button><button data-size-delta="1" aria-label="${t('放大文字')}"><i data-icon="Plus" data-size="15"></i></button></span></label>
    <label>${t('行距')}<span class="segments">
      <button data-space="1.6">${t('紧凑')}</button><button data-space="1.9">${t('适中')}</button><button data-space="2.2">${t('宽松')}</button>
    </span></label>
    <label>${t('页宽')}<span class="segments">
      <button data-width="660">${t('窄')}</button><button data-width="800">${t('标准')}</button><button data-width="980">${t('宽')}</button>
    </span></label>`
  function refresh() {
    menu.querySelector('[data-size-delta="0"]')!.textContent = prefs.size+' px'
    const picker=menu.querySelector<HTMLButtonElement>('#more-fonts')!
    const local=!['sans','serif'].includes(prefs.font)
    const title=local?resolveFont(prefs.font).name:t('更多')
    picker.ariaPressed=String(local)
    picker.querySelector('span')!.textContent=title
    picker.title=local?title+t(' · 更换字体'):t('选择本机字体')
    picker.onclick=()=>chooseFont(menu,prefs.font,id=>{
      if(id) {prefs.font=id;style()}
      appearance(menu)
      mountIcons(menu)
      menu.querySelector<HTMLButtonElement>('#more-fonts')!.focus({preventScroll:true})
    })
    const page=document.querySelector<HTMLElement>('.edit-source') || document.querySelector<HTMLElement>('main article:not([aria-hidden=true])')
    const english=prefs.layout==='en' || prefs.layout==='auto' && page?.dataset.language==='en'
    const leading=english && !prefs.customSpacing?1.6:prefs.spacing
    for (const btn of menu.querySelectorAll<HTMLButtonElement>('button:not(#more-fonts)')) {
      const {themeName,fontName,space,width,sizeDelta,layoutChoice} = btn.dataset
      if (themeName || fontName || space || width || layoutChoice)
        btn.ariaPressed = String(layoutChoice === prefs.layout || themeName === prefs.theme || fontName === prefs.font ||
          Number(space) === leading || Number(width) === prefs.width)
      btn.disabled = sizeDelta === '1' && prefs.size === 28 || sizeDelta === '-1' && prefs.size === 13
      btn.onclick = () => {
        if (btn.id === 'reset') {
          const {size,font,spacing,width,theme} = defaults
          Object.assign(prefs,{size,font,spacing,width,theme,layout:'auto',customSpacing:false,customWidth:false})
        }
        if (themeName) prefs.theme = themeName
        if (fontName) prefs.font = fontName
        if (space) {prefs.spacing=Number(space);prefs.customSpacing=true}
        if (width) {prefs.width=Number(width);prefs.customWidth=prefs.width!==defaults.width}
        if(layoutChoice) prefs.layout=layoutChoice
        if (sizeDelta) changeSize(Number(sizeDelta))
        else style()
        refresh()
      }
    }
  }
  refresh()
}
