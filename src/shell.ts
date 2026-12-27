import {locale,isEnglish,t,type Message} from '../shared/i18n'
import {english} from '../shared/messages'

// Called exactly once on the packaged shell, before any file, recent item,
// editor or user-controlled node is mounted. The shortcut suffix is invariant.
export function shellLabel(text:string):string {
  const key=text.trim()
  if(!/\p{Script=Han}/u.test(key)) return text
  const [label,...suffix]=key.split('  ')
  if(!Object.hasOwn(english,label)) throw new Error('Missing shell label '+label)
  const result=[t(label as Message),...suffix.map(s=>s==='空格'?t('空格'):s)].join('  ')
  return text.replace(key,()=>result)
}

export function localizeShell() {
  document.documentElement.lang=locale.active
  document.title=t('墨阅')
  if(!isEnglish()) return
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
  for(let node=walker.nextNode();node;node=walker.nextNode()) {
    node.nodeValue=shellLabel(node.nodeValue||'')
  }
  for(const node of document.querySelectorAll('[title],[aria-label],[placeholder]')) {
    for(const attr of ['title','aria-label','placeholder']) {
      const label=node.getAttribute(attr)
      if(label) node.setAttribute(attr,shellLabel(label))
    }
  }
  for(const [selector,key] of [
    ['.library [data-action=stars]','收藏列表'],['.library [data-action=notes]','批注列表'],
    ['.filters [data-mode=quick]','文件列表'],['.filters [data-mode=stars]','收藏列表']
  ] as const) document.querySelector(selector)!.lastChild!.textContent=t(key)
}
