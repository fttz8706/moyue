import {bundleLanguages,localizeBundle} from './languages.mjs'
import {quicklook} from './quicklook.mjs'
import { packager } from '@electron/packager'
import sharp from 'sharp'
import png2icons from 'png2icons'
import { readFile, writeFile, mkdir, cp, rm, readdir, copyFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { resolve,join } from 'node:path'
import { createHash } from 'node:crypto'
const root = resolve('.build/stage')
const release = resolve('release')
const pkg = JSON.parse(await readFile('package.json','utf8'))
const {name,productName,description,version,main,author} = pkg
const electronVersion = JSON.parse(await readFile('node_modules/electron/package.json','utf8')).version
await rm(root,{recursive:true,force:true})
await mkdir(release,{recursive:true})
await cp('dist',join(root,'dist'),{recursive:true})
await writeFile(join(root,'package.json'),JSON.stringify({name,productName,description,version,main,author}))
const png = await sharp('src/mark.svg',{density:1000}).resize(1024,1024).png().toBuffer()
const icon = resolve('.build/moyue.icns')
await writeFile(icon,png2icons.createICNS(png,png2icons.BICUBIC,0))
const lock = JSON.parse(await readFile('package-lock.json','utf8'))
let notices = ''
for (const [dir,entry] of Object.entries(lock.packages)) {
  if (!dir || entry.dev) continue
  const files = await readdir(dir)
  const legal = files.filter(f=>/^(?:licen[sc]e|notice|third_party_notices)(?:\..*)?$/i.test(f))
  notices += '\n\n'+dir.slice(13)+' '+entry.version+' ('+entry.license+')\n'
  for(const file of legal) notices += await readFile(join(dir,file),'utf8')
}
await writeFile(join(root,'NOTICES.txt'),notices)
const md = ['md','markdown','mdown','mkd','mkdn','mdwn','mdtxt']
const targets = process.argv.slice(2)
const architectures = targets.length ? targets : ['arm64','x64']
const checksums = []
for (const arch of architectures) {
  if (!['arm64','x64'].includes(arch)) throw new Error('Expected arm64 or x64')
  const [dir] = await packager({
    dir:root, name:productName, platform:'darwin',arch,electronVersion,icon,
    appBundleId:'app.moyue.reader', appCategoryType:'public.app-category.productivity',
    out:resolve('.build/packages'), overwrite:true,asar:true,prune:false,osxSign:false,
    extendInfo:{
      ...bundleLanguages,
      CFBundleDocumentTypes:[
        {CFBundleTypeName:'Markdown',CFBundleTypeRole:'Editor',LSHandlerRank:'Alternate',CFBundleTypeExtensions:md,LSItemContentTypes:['net.daringfireball.markdown']},
        {CFBundleTypeName:'Folder',CFBundleTypeRole:'Viewer',LSHandlerRank:'Alternate',LSItemContentTypes:['public.folder']},
        {CFBundleTypeName:'Text',CFBundleTypeRole:'Viewer',LSHandlerRank:'Alternate',CFBundleTypeExtensions:['txt'],LSItemContentTypes:['public.plain-text']}
      ],
      UTImportedTypeDeclarations:[{
        UTTypeIdentifier:'net.daringfireball.markdown',UTTypeDescription:'Markdown',
        UTTypeConformsTo:['public.plain-text'],UTTypeTagSpecification:{'public.filename-extension':md,'public.mime-type':'text/markdown'}
      }]
    }
  })
  const bundle = productName+'.app'
  const path = join(dir,bundle)
  for (const license of ['LICENSE','LICENSES.chromium.html']) {
    await copyFile(join(dir,license),join(path,'Contents','Resources',license))
  }
  await localizeBundle(join(path,'Contents','Resources'))
  await quicklook(path,arch,version)
  if (process.platform==='darwin') {
    execFileSync('codesign',['--force','--deep','--sign','-',path],{stdio:'inherit'})
    execFileSync('codesign',['--verify','--deep','--strict',path],{stdio:'inherit'})
  } else {
    execFileSync('rcodesign',['sign','--entitlements-xml-file','Contents/PlugIns/MoyuePreview.appex:'+resolve('quicklook/Entitlements.plist'),path],{stdio:'inherit'})
  }
  const filename = 'Moyue-'+version+'-'+arch+'.zip'
  const zip = join(release,filename)
  await rm(zip,{force:true})
  execFileSync('zip',['-q','-r','-y',zip,bundle],{cwd:dir})
  execFileSync('unzip',['-tq',zip],{stdio:'inherit'})
  checksums.push(createHash('sha256').update(await readFile(zip)).digest('hex')+'  '+filename)
}
await writeFile(join(release,'SHA256SUMS'),checksums.join('\n')+'\n')
