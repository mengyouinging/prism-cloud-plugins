from pathlib import Path
import json,urllib.request,os,re

r=Path(__file__).resolve().parents[1]
p=r/'upstream-lock.json'
lock=json.loads(p.read_text(encoding='utf-8'))

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kw):
        return None

opener=urllib.request.build_opener(NoRedirect)

for k,repo in [
    ('LinkSwift','hmjz100/LinkSwift'),
    ('OpenList','OpenListTeam/OpenList')
]:
    h={
        'Accept':'application/vnd.github+json',
        'User-Agent':'prism-cloud-watch'
    }
    if os.environ.get('GH_TOKEN'):
        h['Authorization']='Bearer '+os.environ['GH_TOKEN']

    req=urllib.request.Request(
        f'https://api.github.com/repos/{repo}/releases/latest',
        headers=h
    )
    with opener.open(req,timeout=20) as f:
        raw=f.read(2_000_001)

    if len(raw)>2_000_000:
        raise ValueError('release response too large')

    x=json.loads(raw)
    tag=x['tag_name']

    if x['draft'] or x['prerelease'] or not re.fullmatch(
        r'v[0-9]+(?:\.[0-9]+){1,4}',tag
    ):
        raise ValueError('unexpected release')

    lock[k]={
        'repo':repo,'tag':tag,
        'assets':[
            {'name':a['name'],'digest':a['digest']}
            for a in x.get('assets',[])
            if re.fullmatch(r'sha256:[a-f0-9]{64}',a.get('digest') or '')
        ]
    }

p.write_text(json.dumps(lock,indent=2)+'\n',encoding='utf-8')
