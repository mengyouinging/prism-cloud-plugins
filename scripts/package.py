from pathlib import Path
import hashlib
import json
import re
import zipfile

r = Path(__file__).resolve().parents[1]
d = r / 'dist'
d.mkdir(exist_ok=True)
def read(p):
    return json.loads(p.read_text(encoding='utf-8'))

expected = {'baidu','ali','quark','123','mobile','tianyi','xunlei','uc'}
configs = sorted(r.glob('drives/*.json'))
if {p.stem for p in configs} != expected:
    raise SystemExit('Expected exactly eight drive configs')
hosts = set()
share_hosts = set()
def domain(h):
    if not isinstance(h,str) or len(h)>253 or h.lower()!=h or '.' not in h:
        return False
    if h.endswith(('.localhost','.local','.internal')) or re.fullmatch(r'[0-9.]+',h):
        return False
    parts=h.split('.')
    return all(re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', x) for x in parts) and bool(re.search('[a-z]',parts[-1]))
for p in configs:
    x=read(p)
    if x.get('id')!=p.stem or type(x.get('enabled')) is not bool or type(x.get('threads')) is not int or not 1<=x['threads']<=32:
        raise SystemExit('Invalid drive config: '+p.stem)
    for k in ('share_hosts','direct_hosts'):
        values=x.get(k)
        if not isinstance(values,list) or any(not domain(h) for h in values) or len(values)!=len(set(values)):
            raise SystemExit('Invalid exact domain list: '+p.stem)
        if k=='share_hosts':
            if not values or share_hosts.intersection(values):
                raise SystemExit('Duplicate or missing share host: '+p.stem)
            share_hosts.update(values)
        hosts.update(values)
if not 0<len(hosts)<=128:
    raise SystemExit('Manifest host count out of range')

files=sorted([*r.glob('src/*.mjs'),*configs,r/'upstream-lock.json',r/'LICENSE'])
z=d/'cloud-payload.zip'
with zipfile.ZipFile(z,'w',compression=zipfile.ZIP_STORED) as f:
    for p in files:
        i=zipfile.ZipInfo(p.relative_to(r).as_posix(),(2026,1,1,0,0,0))
        i.external_attr=0o100644<<16
        f.writestr(i,p.read_bytes())
digest=hashlib.sha256(z.read_bytes()).hexdigest()
lock=read(r/'upstream-lock.json')
m=dict(
    id='cloud',name='聚合网盘',
    # Content identity, not just upstream metadata. Any payload hotfix
    # generates a distinct candidate version and checksum.
    version='0.3.0-dev.'+digest[:16],
    upstream_repo='https://github.com/mengyouinging/prism-cloud-plugins',
    upstream_version_or_commit='; '.join(k+'='+v['tag'] for k,v in sorted(lock.items())),
    update_url='https://github.com/mengyouinging/prism-cloud-plugins/releases',
    checksum=digest,capabilities=['resolve','list','refresh'],
    allowed_domains=sorted(hosts))
(d/'manifest.json').write_text(json.dumps(m,ensure_ascii=False,indent=2)+'\n',encoding='utf-8',newline='\n')
(d/'SHA256SUMS.txt').write_text(''.join(
    hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.name+'\n'
    for p in [z,d/'manifest.json']),encoding='ascii',newline='\n')
print('Candidate packaged:',m['version'])
