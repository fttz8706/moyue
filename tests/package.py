"""Static checks on the distributed ZIPs. Gatekeeper and codesign still require a Mac."""
import json
import argparse
import re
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


def nested_executable(z, bundle):
    if bundle.endswith('.framework'):
        versions = bundle+'/Versions/'
        current = z.read(versions+'Current').decode('utf-8')
        assert current not in ('', '.', '..') and '/' not in current, bundle
        prefix = versions+current+'/'
        info = prefix+'Resources/Info.plist'
    elif bundle.endswith(('.app', '.appex')):
        info = bundle+'/Contents/Info.plist'
        prefix = bundle+'/Contents/MacOS/'
    else:
        return bundle
    name = loads(z.read(info))['CFBundleExecutable']
    assert name and '/' not in name, bundle
    return prefix+name


def check_resources(z, root, executables, required_file, required_bundle=None):
    directory = loads(z.read(root+'_CodeSignature/CodeResources'))['files2']
    assert 'hash2' in directory.get(required_file, {}), required_file
    if required_bundle:
        assert 'cdhash' in directory.get(required_bundle, {}), required_bundle
    for name, record in directory.items():
        if 'hash2' in record:
            assert sha256(z.read(root+name)).digest() == record['hash2'], name
        if 'cdhash' in record:
            # A matching digest for some other component cannot validate this entry.
            path = nested_executable(z, root+name)
            assert path in executables and record['cdhash'] == executables[path], path


def check(path, cpu, version, compare_dist=False):
    with ZipFile(path) as z:
        assert len(set(z.namelist())) == len(z.infolist()), 'Duplicate ZIP member'
        assert z.testzip() is None
        base = '墨阅.app/Contents/'
        plist = loads(z.read(base+'Info.plist'))
        assert plist['CFBundleIdentifier'] == 'app.moyue.reader'
        assert plist['CFBundleShortVersionString'] == plist['CFBundleVersion'] == version
        assert plist['CFBundleDocumentTypes'][0]['CFBundleTypeRole'] == 'Viewer'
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
        assert extension['CFBundleExecutable'] == 'MoyuePreview'
        assert extension['CFBundleShortVersionString'] == extension['CFBundleVersion'] == version
        info = extension['NSExtension']
        assert info['NSExtensionPointIdentifier'] == 'com.apple.quicklook.preview'
        assert info['NSExtensionAttributes']['QLIsDataBasedPreview']
        assert info['NSExtensionAttributes']['QLSupportedContentTypes'] == ['net.daringfireball.markdown']
        preview = z.read(ext+'MacOS/MoyuePreview')
        assert b'com.apple.security.app-sandbox' in preview
        assert b'providePreviewForFileRequest:completionHandler:' in preview
        script = z.read(ext+'Resources/preview.js')
        assert b'globalThis.result' in script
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
        check_resources(z, base, executables, 'Resources/app.asar', 'PlugIns/MoyuePreview.appex')
        check_resources(z, ext, executables, 'Resources/preview.js')
        print(path.name, path.stat().st_size, 'bytes, app, ASAR and Quick Look',version,'OK,',
              len(executables),'Mach-O files,',links,'symlinks, deployment',plist['LSMinimumSystemVersion'])
        return sha256(app).digest(), sha256(script).digest()


ARCHITECTURES = {'arm64': 0x100000C, 'x64': 0x1000007}


def read_manifest(text, version, arch=None):
    required = {f'Moyue-{version}-{target}.zip': cpu for target, cpu in ARCHITECTURES.items()
                if arch is None or arch == target}
    entries = {}
    for line in text.splitlines():
        fields = line.split()
        assert len(fields) == 2, 'Malformed SHA256SUMS line'
        digest, filename = fields
        assert filename in required, f'Unexpected package {filename}'
        assert filename not in entries, f'Duplicate package {filename}'
        assert re.fullmatch('[a-f0-9]{64}', digest), f'Invalid SHA-256 for {filename}'
        entries[filename] = (digest, required[filename])
    assert required and entries.keys() == required.keys(), f'Missing packages {required.keys() - entries.keys()}'
    return entries


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Run without -O to enable package checks')
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compare-dist', action='store_true', help='Verify all app bundle files against the local build')
    parser.add_argument('--directory', type=Path, default=root/'release', help='Directory containing the ZIPs and SHA256SUMS')
    parser.add_argument('--arch', choices=ARCHITECTURES, help='Expect a single-architecture manifest (default: require both)')
    options = parser.parse_args()
    folder = options.directory
    version = json.loads((root/'package.json').read_text())['version']
    entries = read_manifest((folder/'SHA256SUMS').read_text(), version, options.arch)
    content = set()
    for filename, (expected, cpu) in entries.items():
        path = folder/filename
        assert path.is_file() and not path.is_symlink(), filename
        assert sha256(path.read_bytes()).hexdigest() == expected, filename
        content.add(check(path, cpu, version, options.compare_dist))
    assert len(content) == 1, 'ASAR or Quick Look script differs between architectures'
    app, script = content.pop()
    print('Verified app.asar SHA-256', app.hex())
    print('Verified preview.js SHA-256', script.hex())
