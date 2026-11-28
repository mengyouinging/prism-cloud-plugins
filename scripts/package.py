from pathlib import Path
import zipfile,hashlib,json

r=Path(__file__).resolve().parents[1]
d=r/'dist'
d.mkdir(exist_ok=True)

files=sorted([
    *r.glob('src/*.mjs'),
    *r.glob('drives/*.json'),
    r/'upstream-lock.json',
    r/'LICENSE'
])
z=d/'cloud-payload.zip'

with zipfile.ZipFile(z,'w',compression=zipfile.ZIP_STORED) as f:
    for p in files:
        i=zipfile.ZipInfo(p.relative_to(r).as_posix(),(2026,1,1,0,0,0))
        i.external_attr=0o100644<<16
        f.writestr(i,p.read_bytes())

lockbytes=(r/'upstream-lock.json').read_bytes()
lock=json.loads(lockbytes)

hosts=sorted({
    h for p in r.glob('drives/*.json')
    for h in json.loads(p.read_text(encoding='utf-8'))['share_hosts']
})

m=dict(
    id='cloud',
    name='聚合网盘',
    version='0.2.0-dev.'+hashlib.sha256(lockbytes).hexdigest()[:12],
    upstream_repo='https://github.com/mengyouinging/prism-cloud-plugins',
    upstream_version_or_commit='; '.join(k+'='+v['tag'] for k,v in lock.items()),
    update_url='https://github.com/mengyouinging/prism-cloud-plugins/releases',
    checksum=hashlib.sha256(z.read_bytes()).hexdigest(),
    capabilities=['resolve','list','refresh'],
    allowed_domains=hosts
)

(d/'manifest.json').write_text(
    json.dumps(m,ensure_ascii=False,indent=2)+'\n',
    encoding='utf-8'
)
(d/'SHA256SUMS.txt').write_text(
    ''.join(
        hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.name+'\n'
        for p in [z,d/'manifest.json']
    ),
    encoding='ascii'
)
