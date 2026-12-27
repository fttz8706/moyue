import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

// The established regression suites check Chinese copy. Pin that preference
// only in their temporary profiles, regardless of the computer running them.
export async function localizeProfile(args,language='zh-CN') {
  if(!language) return
  const profile=args.find(a=>a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length)
  await mkdir(profile,{recursive:true})
  const settings={language,paper:language==='zh-CN'?'A4':'auto',spellcheck:false}
  await writeFile(join(profile,'localization.json'),JSON.stringify(settings),{flag:'wx',mode:0o600})
    .catch(e=>{if(e.code!=='EEXIST') throw e})
}
