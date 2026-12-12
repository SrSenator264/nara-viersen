#!/usr/bin/env python3
"""Setzt Versionsnummer und Flamo-Icon/Startbild in das generierte Android-Projekt.
versionCode kommt aus package.json (1.2.3 -> 10203) und muss bei jeder neuen APK steigen, sonst bietet die App kein Update an."""
import json, os, re, shutil, sys
here = os.path.dirname(os.path.abspath(__file__))
app = os.path.join(sys.argv[1], 'app')
version = json.load(open(os.path.join(here, 'package.json'), encoding='utf-8'))['version']
major, minor, patch = (int(x) for x in version.split('.'))
code = major * 10000 + minor * 100 + patch
g = os.path.join(app, 'build.gradle')
s = open(g, encoding='utf-8').read()
s, a = re.subn(r'versionCode \d+', 'versionCode %d' % code, s)
s, b = re.subn(r'versionName "[^"]*"', 'versionName "%s"' % version, s)
assert a == 1 and b == 1, 'versionCode/versionName nicht gefunden'
open(g, 'w', encoding='utf-8').write(s)
# Vorlagen-Icons und -Startbilder raus, unsere rein (eine grosse Aufloesung reicht, Android verkleinert selbst)
res = os.path.join(app, 'src', 'main', 'res')
for d in os.listdir(res):
    if re.match(r'(mipmap-(m|h|xh|xxh|xxxh)dpi|drawable-(land|port)-.*)$', d):
        shutil.rmtree(os.path.join(res, d))
for f in ('drawable/splash.png', 'values/ic_launcher_background.xml'):
    if os.path.exists(os.path.join(res, f)):
        os.remove(os.path.join(res, f))
shutil.copytree(os.path.join(here, 'res'), res, dirs_exist_ok=True)
print('version', version, 'code', code)