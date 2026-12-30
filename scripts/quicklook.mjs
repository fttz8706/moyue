import { build } from 'esbuild'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import plist from 'plist'

// Only the public symbols imported by Preview.m. All runtime libraries are supplied by macOS.
const imports={
  '/usr/lib/libobjc.A.dylib': '_objc_release _objc_retain _objc_alloc _objc_alloc_init _objc_retainAutoreleasedReturnValue _objc_autoreleaseReturnValue _objc_autorelease _objc_msgSend __objc_empty_cache _OBJC_METACLASS_$_NSObject _objc_storeStrong _objc_retainAutoreleaseReturnValue _objc_retainAutorelease _objc_unsafeClaimAutoreleasedReturnValue',
  Foundation:'_NSExtensionMain _NSURLFileSizeKey _OBJC_CLASS_$_NSString _OBJC_CLASS_$_NSError _OBJC_CLASS_$_NSBundle',
  CoreFoundation:'___CFConstantStringClassReference',
  Quartz:'_OBJC_CLASS_$_QLPreviewProvider _OBJC_METACLASS_$_QLPreviewProvider _OBJC_CLASS_$_QLPreviewReply',
  UniformTypeIdentifiers:'_UTTypeHTML',
  JavaScriptCore:'_OBJC_CLASS_$_JSContext'
}
export async function quicklook(root,arch,version,scratch) {
  const ext=join(root,'Contents','PlugIns','MoyuePreview.appex','Contents')
  const bin=join(ext,'MacOS','MoyuePreview')
  const work=join(scratch??resolve('.build'),'ql-'+arch)
  for(const dir of [join(ext,'MacOS'),join(ext,'Resources'),work]) await mkdir(dir,{recursive:true})
  const plistData=plist.build({
    CFBundleExecutable:'MoyuePreview',CFBundlePackageType:'XPC!',CFBundleInfoDictionaryVersion:'6.0',
    CFBundleIdentifier:'app.moyue.reader.preview',CFBundleName:'墨阅预览',CFBundleShortVersionString:version,
    CFBundleVersion:version,LSMinimumSystemVersion:'12.0',CFBundleDevelopmentRegion:'zh_CN',
    NSExtension:{NSExtensionPointIdentifier:'com.apple.quicklook.preview',NSExtensionPrincipalClass:'MoyuePreview',
      NSExtensionAttributes:{QLSupportedContentTypes:['net.daringfireball.markdown'],QLIsDataBasedPreview:true}}
  })
  await writeFile(join(ext,'Info.plist'),plistData)
  await build({entryPoints:['quicklook/preview.js'],outfile:join(ext,'Resources','preview.js'),bundle:true,
    minify:true,format:'iife',target:'safari15',footer:{js:'globalThis.result;'}})
  const flags=['-fblocks','-fobjc-arc','-fapplication-extension','-Oz','quicklook/Preview.m','-o',bin]
  if(process.platform==='darwin') {
    execFileSync('xcrun',['clang','-arch',arch==='arm64'?'arm64':'x86_64','-mmacosx-version-min=12.0',
      ...flags,'-framework','Foundation','-framework','Quartz','-framework','UniformTypeIdentifiers','-framework','JavaScriptCore'],{stdio:'inherit'})
    execFileSync('codesign',['--force','--sign','-','--entitlements','quicklook/Entitlements.plist',resolve(ext,'..')],{stdio:'inherit'})
  } else {
    const libs=[]
    for(const [name,syms] of Object.entries(imports)) {
      const path=name.startsWith('/')?name:'/System/Library/Frameworks/'+name+'.framework/Versions/A/'+name
      const file=join(work,'link'+libs.length+'.tbd')
      await writeFile(file,`--- !tapi-tbd
tbd-version: 4
targets: [ x86_64-macos, arm64-macos ]
install-name: '${path}'
exports:
  - targets: [ x86_64-macos, arm64-macos ]
    symbols: [ ${syms.split(' ').join(', ')} ]
...
`)
      libs.push(file)
    }
    // Keep the preview's object files and compiler runtime together. A shared
    // cache being pruned during the link can leave stale paths in the index.
    const env=scratch?{...process.env,ZIG_GLOBAL_CACHE_DIR:join(scratch,'zig-cache'),
      ZIG_LOCAL_CACHE_DIR:join(work,'zig-local')}:process.env
    execFileSync(process.env.ZIG||'zig',['cc','-target',(arch==='arm64'?'aarch64':'x86_64')+'-macos.12.0',...flags,...(arch==='x64'?['-Wl,-headerpad,0x400']:[]),...libs],{stdio:'inherit',env})
  }
}
