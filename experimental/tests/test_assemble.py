"""assemble.py on a made-up app: python3 experimental/tests/test_assemble.py"""
import os, plistlib, struct, sys, tempfile, unittest, zipfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import assemble as A


def lib(name, cmd=0x0C):
    t = name.encode() + b'\0'
    n = (24 + len(t) + 7) & ~7
    return struct.pack('<IIIIII', cmd, n, 24, 0, 0, 0) + t.ljust(n - 24, b'\0')


def program(libs, crypt=0, room=4096):
    section = b'__text'.ljust(16, b'\0') + b'__TEXT'.ljust(16, b'\0') + struct.pack('<QQIIIIIIII', 0, 4, room, 0, 0, 0, 0, 0, 0, 0)
    seg = struct.pack('<II', 0x19, 72 + 80) + b'__TEXT'.ljust(16, b'\0') + struct.pack('<QQQQiiII', 0, 8192, 0, 8192, 5, 5, 1, 0) + section
    cmds = [seg, struct.pack('<IIIIII', 0x2C, 24, 0, 0, crypt, 0)] + [lib(x) for x in libs]
    body = b''.join(cmds)
    return (struct.pack('<IIIIIIII', 0xFEEDFACF, 0x0100000C, 0, 2, len(cmds), len(body), 0, 0) + body).ljust(room, b'\0') + b'CODE' * 64


def loads(d):
    n, pos, out = struct.unpack_from('<I', d, 16)[0], 32, []
    for _ in range(n):
        cmd, size = struct.unpack_from('<II', d, pos)
        if cmd == 0x0C: out.append(d[pos + 24:pos + size].split(b'\0')[0].decode())
        pos += size
    assert pos == 32 + struct.unpack_from('<I', d, 20)[0]
    return out


class T(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        kit = self.kit = os.path.join(self.d, 'kit')
        os.makedirs(kit + '/SignalLayer.bundle/Web')
        for f, b in (('SignalLayer.dylib', b'DYLIB'), ('SignalIcon60x60@2x.png', b'P'), ('SignalLayer.bundle/Web/index.html', b'<p>'),
                     ('SignalLayer.bundle/Info.plist', plistlib.dumps({'CFBundleShortVersionString': '0.1', 'CFBundleVersion': '1'}))):
            open(os.path.join(kit, f), 'wb').write(b)

    def ipa(self, main=None, ytkace=True):
        p = os.path.join(self.d, 'in.ipa')
        info = {'CFBundleIdentifier': 'com.google.ios.youtube', 'CFBundleExecutable': 'YouTube', 'CFBundleShortVersionString': '21.51.1', 'UILaunchStoryboardName': 'L', 'CFBundleIconName': 'yt',
                'CFBundleURLTypes': [{'CFBundleURLSchemes': ['youtube', 'com.google.sso.1']}, {'CFBundleURLSchemes': ['vnd.youtube']}]}
        with zipfile.ZipFile(p, 'w') as z:
            z.writestr('Payload/YouTube.app/Info.plist', plistlib.dumps(info))
            z.writestr('Payload/YouTube.app/YouTube', main or program(['/usr/lib/a.dylib', '@rpath/YTKACE.dylib']))
            if ytkace: z.writestr('Payload/YouTube.app/Frameworks/YTKACE.dylib', b'Y')
            z.writestr('Payload/YouTube.app/PlugIns/X.appex/X', b'x'); z.writestr('Payload/YouTube.app/_CodeSignature/CodeResources', b'x'); z.writestr('iTunesMetadata.plist', b'x')
        return p

    def test_whole(self):
        out = os.path.join(self.d, 'out.ipa')
        self.assertIn('Experimental 0.1 (build 1) on YouTube 21.51.1', A.assemble(self.ipa(), self.kit, out))
        with zipfile.ZipFile(out) as z:
            n = set(z.namelist()); main = z.read('Payload/YouTube.app/YouTube'); p = plistlib.loads(z.read('Payload/YouTube.app/Info.plist'))
            self.assertEqual(z.getinfo('Payload/YouTube.app/YouTube').external_attr >> 16 & 0o777, 0o755)
        self.assertEqual(loads(main), ['/usr/lib/a.dylib', '@rpath/SignalLayer.dylib', '@rpath/YTKACE.dylib'])
        self.assertEqual(main[4096:], b'CODE' * 64)
        self.assertFalse([x for x in n if 'PlugIns' in x or '_CodeSignature' in x or 'iTunes' in x])
        self.assertIn('Payload/YouTube.app/SignalLayer.bundle/Web/index.html', n)
        self.assertEqual((p['CFBundleIdentifier'], p['CFBundleDisplayName'], p['CFBundleShortVersionString']), ('app.signal.experimental', 'Experimental', '21.51.1'))
        self.assertEqual((p['UILaunchScreen'], p['UIUserInterfaceStyle']), ({}, 'Dark'))
        self.assertNotIn('UILaunchStoryboardName', p)
        self.assertTrue(p['CADisableMinimumFrameDurationOnPhone'])
        self.assertEqual(p['CFBundleURLTypes'], [{'CFBundleURLSchemes': ['com.google.sso.1']}])

    def test_refusals(self):
        out = os.path.join(self.d, 'no.ipa')
        for kw in ({'main': program(['@rpath/YTKACE.dylib'], crypt=1)}, {'main': program(['/usr/lib/a'])}, {'ytkace': False}, {'main': b'x' * 99}, {'main': program(['@rpath/YTKACE.dylib'], room=300)}):
            with self.assertRaises(A.Problem): A.assemble(self.ipa(**kw), self.kit, out)
            self.assertFalse(os.path.exists(out))


unittest.main()
