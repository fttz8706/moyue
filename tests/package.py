"""Static checks on the distributed ZIPs. Gatekeeper and codesign still require a Mac."""
import json
import argparse
from pathlib import Path
from hashlib import sha256
from struct import unpack_from
from zipfile import ZipFile
from plistlib import loads
from stat import S_ISLNK, S_ISREG


def check_executable(data, cpu):
    magic, actual_cpu, _, _, count = unpack_from('<5I', data)
    assert magic == 0xFEEDFACF and actual_cpu == cpu
    offset = 32
    for _ in range(count):
        cmd, size = unpack_from('<II', data, offset)
        if cmd == 0x1D:  # LC_CODE_SIGNATURE
            start, length = unpack_from('<II', data, offset + 8)
            break
        offset += size
    else:
        raise AssertionError('No Mach-O signature found')
    sig = data[start:start+length]
    magic, _, entries = unpack_from('>3I', sig)
    assert magic == 0xFADE0CC0
    for i in range(entries):
        kind, addr = unpack_from('>II', sig, 12 + i * 8)
        if kind == 0:  # CodeDirectory
            break
    else:
        raise AssertionError('No code directory found')
    magic, total, _, _, first, _, _, slots, code_limit, unit, algo, _, exponent = unpack_from('>9I4B', sig, addr)
    assert magic == 0xFADE0C02 and algo == 2 and unit == 32
    page_size = 1 << exponent
    assert code_limit == start and slots == (code_limit + page_size - 1) // page_size
    for i in range(slots):
        pos = addr + first + i * unit
        page = data[i * page_size:min((i+1)*page_size, code_limit)]
        assert sig[pos:pos+unit] == sha256(page).digest()
    return sha256(sig[addr:addr+total]).digest()[:20]


def check_languages(z, base, plist, preview=False):
    assert plist['CFBundleDevelopmentRegion'] == 'en'
    assert plist['CFBundleLocalizations'] == ['en', 'zh-Hans']
    prefix = base + 'Resources/'
    for lang, name in (('en', 'Moyue'), ('zh-Hans', '墨阅')):
        folder = prefix + lang + '.lproj/'
        text = z.read(folder+'InfoPlist.strings').decode('utf-16')
        if preview:
            name += ' Preview' if lang == 'en' else '预览'
            label = 'Image' if lang == 'en' else '图片'
            assert '"image" = "' + label + '";' in z.read(folder+'Localizable.strings').decode('utf-16')
        for key in ('CFBundleName', 'CFBundleDisplayName'):
            assert '"' + key + '" = "' + name + '";' in text
    # The Electron framework has its own independent Chromium resource set.
    languages = {p[len(prefix):].split('/')[0] for p in z.namelist()
                 if p.startswith(prefix) and p[len(prefix):].split('/')[0].endswith('.lproj')}
    assert languages == {'en.lproj', 'zh-Hans.lproj'}, languages


def check(path, cpu, version, compare_dist=False):
    with ZipFile(path) as z:
        assert z.testzip() is None
        base = '墨阅.app/Contents/'
        plist = loads(z.read(base+'Info.plist'))
        assert plist['CFBundleIdentifier'] == 'app.moyue.reader'
        check_languages(z, base, plist)
        assert plist['CFBundleShortVersionString'] == plist['CFBundleVersion'] == version
        assert plist['CFBundleDocumentTypes'][0]['CFBundleTypeRole'] == 'Editor'
        assert plist['CFBundleDocumentTypes'][2]['CFBundleTypeRole'] == 'Viewer'
        assert 'md' in plist['CFBundleDocumentTypes'][0]['CFBundleTypeExtensions']
        assert any('public.folder' in t['LSItemContentTypes'] for t in plist['CFBundleDocumentTypes'])
        assert z.read(base+'Resources/'+plist['CFBundleIconFile']).startswith(b'icns')
        app = z.read(base+'Resources/app.asar')
        header = json.loads(app[16:16 + unpack_from('<I', app, 12)[0]])['files']
        # ASAR stores file offsets as decimal strings relative to the data
        # that follows its padded header. Check the payload, not just its name.
        start = 8 + unpack_from('<I', app, 4)[0]
        def contents(entry):
            pos = start + int(entry['offset'])
            return app[pos:pos + entry['size']]
        package = json.loads(contents(header['package.json']))
        assert package['version'] == version and package['main'] == 'dist/native/main.cjs'
        for notice in (b'pinyin-pro ', b'@codemirror/state ', b'@codemirror/view ', b'iconv-lite '):
            assert notice in contents(header['NOTICES.txt'])
        assets = header['dist']['files']['assets']['files']
        for suffix in ('.js', '.css'):
            assert any(name.startswith('editor-') and name.endswith(suffix) and entry['size'] > 0
                       for name, entry in assets.items())
        workers = [name for name in assets if name.startswith('count-worker-') and name.endswith('.js')]
        assert len(workers) == 1 and assets[workers[0]]['size'] > 0
        assert any(workers[0].encode() in contents(assets[name]) for name in assets if name.startswith('editor-'))
        assert package['productName'] == '墨阅'
        native = header['dist']['files']['native']['files']
        for name in ('main.cjs', 'preload.cjs', 'search-worker.cjs', 'pinyin.cjs', 'encoding.cjs'):
            assert native[name]['size'] > 0 and not native[name].get('unpacked')
        if compare_dist:
            dist = Path(__file__).resolve().parents[1]/'dist'
            local = {p.relative_to(dist).as_posix(): p for p in dist.rglob('*') if p.is_file()}
            def files(entries, parent=''):
                for name, entry in entries.items():
                    key = parent + name
                    if 'files' in entry:
                        yield from files(entry['files'], key + '/')
                    else:
                        yield key, entry
            bundled = dict(files(header['dist']['files']))
            assert local.keys() == bundled.keys(), local.keys() ^ bundled.keys()
            for name, entry in bundled.items():
                assert contents(entry) == local[name].read_bytes(), name
            print(path.name, 'exactly matches', len(local), 'files in dist')
        assert 'node_modules' not in header
        ext = base + 'PlugIns/MoyuePreview.appex/Contents/'
        extension = loads(z.read(ext+'Info.plist'))
        assert extension['CFBundleIdentifier'] == 'app.moyue.reader.preview'
        check_languages(z, ext, extension, True)
        assert extension['CFBundleShortVersionString'] == extension['CFBundleVersion'] == version
        info = extension['NSExtension']
        assert info['NSExtensionPointIdentifier'] == 'com.apple.quicklook.preview'
        assert info['NSExtensionAttributes']['QLIsDataBasedPreview']
        assert info['NSExtensionAttributes']['QLSupportedContentTypes'] == ['net.daringfireball.markdown']
        preview = z.read(ext+'MacOS/MoyuePreview')
        assert b'com.apple.security.app-sandbox' in preview
        assert b'providePreviewForFileRequest:completionHandler:' in preview
        assert b'globalThis.result' in z.read(ext+'Resources/preview.js')
        directory = loads(z.read(base+'_CodeSignature/CodeResources'))['files2']
        executables = {}
        links = 0
        for entry in z.infolist():
            mode = entry.external_attr >> 16
            if S_ISLNK(mode):
                links += 1
            elif S_ISREG(mode) and mode & 0o111:
                executables[entry.filename] = check_executable(z.read(entry),cpu)
        assert links >= 10 and len(executables) >= 12
        assert base+'MacOS/'+plist['CFBundleExecutable'] in executables
        for name, record in directory.items():
            if 'hash2' in record:
                assert sha256(z.read(base+name)).digest() == record['hash2']
            if 'cdhash' in record:
                assert record['cdhash'] in executables.values(), name
        print(path.name, path.stat().st_size, 'bytes, app, ASAR and Quick Look',version,'OK,',
              len(executables),'Mach-O files,',links,'symlinks, deployment',plist['LSMinimumSystemVersion'])
        return sha256(app).digest()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compare-dist', action='store_true', help='Verify all app bundle files against the local build')
    options = parser.parse_args()
    folder = Path(__file__).resolve().parents[1]/'release'
    version = json.loads((folder.parent/'package.json').read_text())['version']
    content = set()
    for line in (folder/'SHA256SUMS').read_text().splitlines():
        expected, filename = line.split()
        assert filename in (f'Moyue-{version}-arm64.zip', f'Moyue-{version}-x64.zip')
        path = folder/filename
        assert sha256(path.read_bytes()).hexdigest() == expected
        content.add(check(path,0x100000C if 'arm64' in filename else 0x1000007,version,options.compare_dist))
    assert len(content) == 1
    print('Verified app.asar SHA-256',content.pop().hex())
