import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {CloudAdapter} from '../src/adapter.mjs';

test('OpenList HTTP fixture: list/get/refresh and rejection',async t=>{
  let seq=0;
  let h='a'.repeat(64);
  let host='cdn.example.com';
  let redirect=false;
  let headers={};

  const server=http.createServer(async(req,res)=>{
    assert.equal(req.headers.authorization,'test-only');
    let body='';
    for await(const x of req)body+=x;
    const b=JSON.parse(body);
    assert.ok(b.path.startsWith('/mount'));

    if(redirect){
      res.writeHead(302,{Location:'http://127.0.0.1:1/'});
      res.end();
      return;
    }

    const data=req.url.endsWith('/list')?{
      total:1,content:[{name:'f.bin',size:9,is_dir:false}]
    }:{
      name:'f.bin',is_dir:false,size:9,
      raw_url:`https://${host}/f?${++seq}`,
      hashinfo:{sha256:h},header:headers
    };
    res.end(JSON.stringify({code:200,data}));
  });

  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>new Promise(r=>server.close(r)));

  const a=new CloudAdapter({
    port:server.address().port,token:'test-only',
    mounts:['/mount'],allowed_hosts:['cdn.example.com'],
    drives:[{enabled:true,share_hosts:['pan.example.com']}],
    handoffs:[{
      share_url:'https://pan.example.com/s',
      direct_url:'https://cdn.example.com/handoff',
      filename:'f.bin',size:9
    }]
  });

  assert.equal((await a.run('x',{
    method:'list',path:'/mount'
  })).files[0].path,'/mount/f.bin');

  const r=await a.run('id',{
    method:'resolve',url:'openlist:///mount/f.bin'
  });
  assert.equal(r.file.size,9);
  assert.notEqual((await a.run('x',{
    method:'refresh',download_id:'id'
  })).file.direct_url,r.file.direct_url);

  h='b'.repeat(64);
  await assert.rejects(a.run('x',{
    method:'refresh',download_id:'id'
  }),{code:'identity_mismatch'});

  await assert.rejects(a.run('x',{
    method:'list',path:'/mount-other'
  }),{code:'forbidden'});

  assert.equal((await a.run('x',{
    method:'resolve',url:'https://pan.example.com/s'
  })).file.size,9);

  await assert.rejects(a.run('x',{
    method:'resolve',url:'https://pan.example.com/unknown'
  }),{code:'needs_browser'});

  host='evil.example.com';
  await assert.rejects(a.run('x',{
    method:'resolve',url:'openlist:///mount/f.bin'
  }),{code:'forbidden'});

  host='cdn.example.com';
  headers={Cookie:['fixture']};
  await assert.rejects(a.run('x',{
    method:'resolve',url:'openlist:///mount/f.bin'
  }),{code:'needs_headers'});

  headers={};
  redirect=true;
  await assert.rejects(a.run('x',{
    method:'list',path:'/mount'
  }),{code:'unavailable'});
});
