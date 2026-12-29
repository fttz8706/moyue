import {resolveFont} from './fonts'
import {chooseFont} from './font-picker'
import {mountIcons} from './icons'

export const defaults = {theme:'system', font:'sans', size:17, spacing:1.9, width:800,
  map:true,previews:true,gestures:true,remember:true,rememberChanges:false, history:true,refresh:true, restore:true, sidebar:true}

export function readSettings():typeof defaults {
  try { return {...defaults,...JSON.parse(localStorage.getItem('settings') || '{}')} }
  catch {return {...defaults}}
}

export const hasPreferences=localStorage.getItem('settings')!==null
export const prefs = readSettings()
const root = document.documentElement
const system = matchMedia('(prefers-color-scheme: dark)')
export function style() {
  root.dataset.theme = prefs.theme === 'system' ? (system.matches?'dark':'light') : prefs.theme
  root.dataset.map=String(prefs.map)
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
    <div class="menu-title">阅读样式<button id="reset">恢复默认</button></div>
    <div class="themes">
      <button data-theme-name="system"><i data-icon="Monitor"></i>自动</button>
      <button data-theme-name="light"><i data-icon="Sun"></i>明亮</button>
      <button data-theme-name="paper"><i data-icon="NotebookText"></i>暖纸</button>
      <button data-theme-name="dark"><i data-icon="Moon"></i>深色</button>
    </div>
    <div class="font-row">字体<span class="segments">
      <button data-font-name="sans">黑体</button><button data-font-name="serif">宋体</button>
      <button id="more-fonts" title="选择本机字体"><span>更多</span><i data-icon="ChevronDown" data-size="12"></i></button>
    </span></div>
    <label>字号<span class="sizes"><button data-size-delta="-1" aria-label="缩小文字"><i data-icon="Minus" data-size="15"></i></button>
    <button data-size-delta="0" title="默认字号"></button><button data-size-delta="1" aria-label="放大文字"><i data-icon="Plus" data-size="15"></i></button></span></label>
    <label>行距<span class="segments">
      <button data-space="1.6">紧凑</button><button data-space="1.9">适中</button><button data-space="2.2">宽松</button>
    </span></label>
    <label>页宽<span class="segments">
      <button data-width="660">窄</button><button data-width="720">适中</button><button data-width="800">标准</button><button data-width="980">宽</button>
    </span></label>`
  function refresh() {
    menu.querySelector('[data-size-delta="0"]')!.textContent = prefs.size+' px'
    const picker=menu.querySelector<HTMLButtonElement>('#more-fonts')!
    const local=!['sans','serif'].includes(prefs.font)
    const title=local?resolveFont(prefs.font).name:'更多'
    picker.ariaPressed=String(local)
    picker.querySelector('span')!.textContent=title
    picker.title=local?title+' · 更换字体':'选择本机字体'
    picker.onclick=()=>chooseFont(menu,prefs.font,id=>{
      if(id) {prefs.font=id;style()}
      appearance(menu)
      mountIcons(menu)
      menu.querySelector<HTMLButtonElement>('#more-fonts')!.focus({preventScroll:true})
    })
    for (const btn of menu.querySelectorAll<HTMLButtonElement>('button:not(#more-fonts)')) {
      const {themeName,fontName,space,width,sizeDelta} = btn.dataset
      if (themeName || fontName || space || width)
        btn.ariaPressed = String(themeName === prefs.theme || fontName === prefs.font ||
          Number(space) === prefs.spacing || Number(width) === prefs.width)
      btn.disabled = sizeDelta === '1' && prefs.size === 28 || sizeDelta === '-1' && prefs.size === 13
      btn.onclick = () => {
        if (btn.id === 'reset') {
          const {size,font,spacing,width,theme} = defaults
          Object.assign(prefs,{size,font,spacing,width,theme})
        }
        if (themeName) prefs.theme = themeName
        if (fontName) prefs.font = fontName
        if (space) prefs.spacing = Number(space)
        if (width) prefs.width = Number(width)
        if (sizeDelta) changeSize(Number(sizeDelta))
        else style()
        refresh()
      }
    }
  }
  refresh()
}
