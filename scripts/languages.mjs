import {mkdir,readdir,rmdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

export const bundleLanguages={
  CFBundleDevelopmentRegion:'en',
  CFBundleLocalizations:['en','zh-Hans']
}

async function strings(dir,table,values) {
  const text=Object.entries(values).map(([key,value])=>
    JSON.stringify(key)+' = '+JSON.stringify(value)+';').join('\n')
  await writeFile(join(dir,table+'.strings'),'\ufeff'+text+'\n','utf16le')
}
export async function localizeBundle(resources,preview=false) {
  // Electron's template advertises many empty language directories at the
  // application level. Never remove an actual resource or touch the framework.
  for(const entry of await readdir(resources,{withFileTypes:true})) {
    if(entry.isDirectory() && entry.name.endsWith('.lproj')) {
      const dir=join(resources,entry.name)
      if(!(await readdir(dir)).length) await rmdir(dir)
    }
  }
  for(const lang of bundleLanguages.CFBundleLocalizations) {
    const dir=join(resources,lang+'.lproj')
    await mkdir(dir,{recursive:true})
    const name=lang==='en'?(preview?'Moyue Preview':'Moyue'):(preview?'墨阅预览':'墨阅')
    await strings(dir,'InfoPlist',{CFBundleName:name,CFBundleDisplayName:name})
    if(preview) await strings(dir,'Localizable',{image:lang==='en'?'Image':'图片'})
  }
}
