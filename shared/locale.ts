export type Language='en'|'zh-CN'
export type LanguageChoice=Language|'system'
export type Paper='A4'|'Letter'
export type PaperChoice=Paper|'auto'
export type Preferences={language:LanguageChoice,paper:PaperChoice,spellcheck:boolean}
export interface LocaleInfo extends Preferences {
  active:Language
  systemLanguage:Language
  region:string
  automaticPaper:Paper
  textServices:boolean
  hour12?:boolean
}

export function languageFor(choice:LanguageChoice,preferred:readonly string[]):Language {
  if(choice!=='system') return choice
  for(const name of preferred) {
    try {
      const locale=new Intl.Locale(name.replaceAll('_','-'))
      if(locale.language==='en') return 'en'
      if(locale.language==='zh' && locale.maximize().script==='Hans') return 'zh-CN'
    } catch { /* Ignore malformed locale IDs and continue in preference order. */ }
  }
  return 'en'
}

// Prefer a recognized printer default. Otherwise use the CLDR paperSize territories.
const letter=new Set('BZ CA CL CO CR GT MX NI PA PH PR SV US VE'.split(' '))
export function paperFor(region:string,defaultPaper=''):Paper {
  if(/(?:^|[^a-z])(?:us[-_ ]?)?letter(?:$|[^a-z])/i.test(defaultPaper)) return 'Letter'
  if(/(?:^|[^a-z])a4(?:$|[^a-z0-9])/i.test(defaultPaper)) return 'A4'
  try {
    const territory=new Intl.Locale(region.replaceAll('_','-')).maximize().region
    return territory && letter.has(territory)?'Letter':'A4'
  } catch {return 'A4'}
}

export function validPreferences(value:unknown):value is Preferences {
  if(!value || typeof value!=='object') return false
  const {language,paper,spellcheck}=value as Preferences
  return ['system','en','zh-CN'].includes(language) && ['auto','Letter','A4'].includes(paper) &&
    typeof spellcheck==='boolean'
}

export function preferences(value:unknown,upgrading:boolean):Preferences {
  if(validPreferences(value)) return {language:value.language,paper:value.paper,spellcheck:value.spellcheck}
  return {language:upgrading?'zh-CN':'system',paper:upgrading?'A4':'auto',spellcheck:false}
}
