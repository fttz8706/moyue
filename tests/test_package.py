import unittest
from hashlib import sha256
from plistlib import dumps
from types import SimpleNamespace
from package import check_resources, read_manifest


class Manifest(unittest.TestCase):
    version = '2.4.3'
    arm = 'f' * 64 + '  Moyue-2.4.3-arm64.zip\n'
    intel = 'a' * 64 + '  Moyue-2.4.3-x64.zip\n'

    def test_architectures(self):
        packages = read_manifest(self.intel + self.arm, self.version)
        self.assertEqual(packages['Moyue-2.4.3-arm64.zip'], ('f' * 64, 0x100000C))
        self.assertEqual(packages['Moyue-2.4.3-x64.zip'], ('a' * 64, 0x1000007))
        self.assertEqual(len(read_manifest(self.arm, self.version, 'arm64')), 1)

    def test_incomplete_or_ambiguous(self):
        for text in ('', self.arm, self.intel, self.arm * 2 + self.intel,
                     self.arm + self.intel.replace('2.4.3', '2.4.2'),
                     self.arm + self.intel.replace('Moyue', '../Moyue'),
                     self.arm[1:] + self.intel, self.arm + self.intel + '\n'):
            with self.subTest(text=text), self.assertRaises(AssertionError):
                read_manifest(text, self.version)
        with self.assertRaises(AssertionError):
            read_manifest(self.intel, self.version, 'arm64')


class Resources(unittest.TestCase):
    def test_match_the_named_executable_and_the_preview_script(self):
        root = 'Contents/'
        bundle = 'PlugIns/MoyuePreview.appex'
        ext = root+bundle+'/Contents/'
        framework = 'Frameworks/Mantle.framework'
        version = root+framework+'/Versions/A/'
        script = 'Resources/preview.js'
        app = 'Resources/app.asar'
        code = '_CodeSignature/CodeResources'
        files = {root+app: b'app', ext+script: b'preview',
                 ext+'Info.plist': dumps({'CFBundleExecutable': 'MoyuePreview'}),
                 root+framework+'/Versions/Current': b'A',
                 version+'Resources/Info.plist': dumps({'CFBundleExecutable': 'Mantle'})}
        archive = SimpleNamespace(read=files.__getitem__)
        executables = {ext+'MacOS/MoyuePreview': b'a'*20, version+'Mantle': b'b'*20}
        directory = {app: {'hash2': sha256(files[root+app]).digest()},
                     bundle: {'cdhash': b'a'*20}, framework: {'cdhash': b'b'*20}}
        files[root+code] = dumps({'files2': directory})
        files[ext+code] = dumps({'files2': {script: {'hash2': sha256(files[ext+script]).digest()}}})
        check_resources(archive, root, executables, app, bundle)
        check_resources(archive, ext, executables, script)
        files[ext+script] = b'changed'
        with self.assertRaises(AssertionError):
            check_resources(archive, ext, executables, script)
        directory[bundle] = directory[framework]
        files[root+code] = dumps({'files2': directory})
        with self.assertRaises(AssertionError):
            check_resources(archive, root, executables, app, bundle)
        del directory[bundle]
        files[root+code] = dumps({'files2': directory})
        with self.assertRaises(AssertionError):
            check_resources(archive, root, executables, app, bundle)


if __name__ == '__main__':
    unittest.main()
