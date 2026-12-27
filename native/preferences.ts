import {app,systemPreferences} from 'electron'
import {execFile} from 'node:child_process'
import {existsSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {configureLocale,locale} from '../shared/i18n'
import {languageFor,paperFor,preferences,validPreferences,type Preferences,type Paper} from '../shared/locale'

const mac=process.platform==='darwin'
// The OS dictionary panel and native spelling corrections need real Mac
// sign-off. Exercise them in macOS development builds until then.
const textServices=mac && !app.isPackaged
const settingsFile=()=>join(app.getPath('userData'),'localization.json')
function preferred() {
  if(mac) {
    try {
      // Includes the app-specific override in Language & Region.
      const list=systemPreferences.getUserDefault('AppleLanguages','array')
      if(Array.isArray(list) && list.some(l=>typeof l==='string')) return list.filter(l=>typeof l==='string') as string[]
    } catch { /* Fall back to Electron if the system preference isn't available. */ }
  }
  try {return app.getPreferredSystemLanguages()} catch {return []}
}
function systemClock() {
  if(!mac) return
  try {
    if(systemPreferences.getUserDefault('AppleICUForce24HourTime','boolean')) return false
    if(systemPreferences.getUserDefault('AppleICUForce12HourTime','boolean')) return true
  } catch { /* Intl uses the region's usual time format. */ }
}
function save(settings:Preferences) {
  const target=settingsFile()
  try {
    writeFileSync(target+'.tmp',JSON.stringify(settings),{mode:0o600})
    renameSync(target+'.tmp',target)
    return true
  } catch {return false}
}
export function loadPreferences() {
  // Check before opening a renderer (Chromium creates its own storage on first use).
  const profile=app.getPath('userData')
  let saved:unknown
  try {saved=JSON.parse(readFileSync(settingsFile(),'utf8'))} catch { /* 2.4 and earlier */ }
  const fromLegacy=!validPreferences(saved) && ['window.json','history.json','active.json','folders.json',
    'library.json','editing-draft.json','Local Storage/leveldb/CURRENT'].some(file=>existsSync(join(profile,file)))
  const settings=preferences(saved,fromLegacy)
  if(!validPreferences(saved)) save(settings)
  let region='en-US'
  try {region=new Intl.Locale(app.getSystemLocale().replaceAll('_','-')).toString()} catch { /* OS fallback */ }
  const hour12=systemClock()
  const systemLanguage=languageFor('system',preferred())
  configureLocale({...settings,systemLanguage,active:settings.language==='system'?systemLanguage:settings.language,textServices,region,hour12,
    automaticPaper:paperFor(region)})
}
export function updatePreferences(input:unknown,apply=false) {
  if(!validPreferences(input)) return null
  const config=preferences(input,false)
  if(!save(config)) return null
  const active=apply?(config.language==='system'?locale.systemLanguage:config.language):locale.active
  configureLocale({...locale,...config,active})
  return locale
}

// Read the existing printer preference only when exporting a PDF. On machines
// without a configured printer, macOS may have no DefaultPaperID.
export async function pdfPaper():Promise<Paper> {
  if(locale.paper!=='auto') return locale.paper
  if(!mac) return locale.automaticPaper
  return new Promise(resolve=>execFile('/usr/bin/defaults',['read','com.apple.print.PrintingPrefs','DefaultPaperID'],
    {timeout:1500,maxBuffer:4096},(error,out)=>resolve(paperFor(locale.region,error?'':out.trim()))))
}
