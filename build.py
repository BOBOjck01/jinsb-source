#!/usr/bin/env python3
import hashlib, json, os, shutil
src = json.load(open('source.json'))
os.makedirs('packages', exist_ok=True)
os.makedirs('icons', exist_ok=True)
repo = {'name': src['name'], 'description': src.get('description',''), 'packages': []}
if os.path.isfile('icon.png'):
    repo['icon'] = 'icon.png'
INDEX = ('id','name','version','author','description','section','only','app')
for name in sorted(os.listdir('tweaks')):
    d = os.path.join('tweaks', name)
    pj = os.path.join(d, 'package.json')
    if not os.path.isfile(pj):
        continue
    p = json.load(open(pj))
    js = open(os.path.join(d, 'tweak.js')).read()
    body = {k: p[k] for k in INDEX if k in p}
    body['prefs'] = p.get('prefs', [])
    body['script'] = js
    data = json.dumps(body, ensure_ascii=False, indent=1).encode()
    rel = f"packages/{p['id']}-{p['version']}.json"
    open(rel, 'wb').write(data)
    e = {k: p[k] for k in INDEX if k in p}
    e['file'] = rel
    e['sha256'] = hashlib.sha256(data).hexdigest()
    icon = os.path.join(d, 'icon.png')
    if os.path.isfile(icon):
        shutil.copyfile(icon, f"icons/{p['id']}.png")
        e['icon'] = f"icons/{p['id']}.png"
    repo['packages'].append(e)
json.dump(repo, open('repo.json','w'), ensure_ascii=False, indent=1)
print(len(repo['packages']), 'tweak(s) built')
