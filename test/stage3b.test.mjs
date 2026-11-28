import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {CloudAdapter,prepareHandoff,hostOk} from '../src/adapter.mjs';

test('OpenList documented shape, real HTTP, forced refresh, strict identity and policy',async t=>{
  let seq=0, forced=false, hash='a'.repeat(64), header='', raw=null, mode='normal';
  const s=http.createServer(async(req,res)=>{
    const chunks=[];for await(const c of req)chunks.push(c);
    const b=JSON.parse(Buffer.concat(chunks));
    if(req.headers.authorization!=='fixture'){res.writeHead(401);res.end();return}
    if(mode==='redirect'){res.writeHead(302,{Location:'https://cdn.example.com/'});res.end();return}
    let data;
    if(req.url==='/api/fs/list'){
      assert.equal(b.per_page,40);
      data=mode==='overflow'?{total:41,content:[]}:
        mode==='empty'?{total:0,content:null}:
        {total:1,content:[{name:'测试.bin',size:9,is_dir:false}]};
    }else{
      forced=b.refresh===true;
      data={name:'测试.bin',size:9,is_dir:false,
        raw_url:raw??`https://cdn.example.com/f?version=${forced?++seq:seq}`,
        hashinfo:'null',hash_info:{SHA256:hash},header};
    }
    res.end(JSON.stringify({code:200,data}));
  });
  await new Promise(r=>s.listen(0,'127.0.0.1',r));
  t.after(()=>new Promise(r=>s.close(r)));
  const a=new CloudAdapter({port:s.address().port,token:'fixture',mounts:['/mount'],
    allowed_hosts:['cdn.example.com']});
  const resolve=(id)=>a.run(id,{method:'resolve',url:'openlist:///mount/%E6%B5%8B%E8%AF%95.bin'});
  assert.equal((await a.run('l',{method:'list',path:'/mount'})).files[0].path,'/mount/测试.bin');
  mode='empty';assert.deepEqual((await a.run('l',{method:'list',path:'/mount'})).files,[]);
  mode='overflow';await assert.rejects(a.list('/mount'),{code:'too_many_entries'});
  mode='normal';
  const r=await resolve('job');
  assert.equal(forced,false);
  const rr=await a.run('next',{method:'refresh',download_id:'job'});
  assert.equal(forced,true);assert.notEqual(rr.file.direct_url,r.file.direct_url);
  hash='b'.repeat(64);await assert.rejects(a.run('next',{method:'refresh',download_id:'job'}),{code:'identity_mismatch'});
  hash='a'.repeat(64);
  header='nonempty';await assert.rejects(resolve('header'),{code:'needs_headers'});header='';
  raw='http://127.0.0.1:5244/p/mount/file';await assert.rejects(resolve('proxy'),{code:'forbidden'});raw=null;
  await assert.rejects(a.run('t',{method:'resolve',url:'openlist:///mount/%2e%2e/mount/x'}),{code:'invalid_input'});
  mode='redirect';await assert.rejects(a.list('/mount'),{code:'unavailable'});
});

test('explicit LinkSwift handoff: per-drive approval, no commands or credentials',async()=>{
  const h={share_url:'https://pan.example.com/s/fixture',direct_url:'https://cdn.example.com/f',
    filename:'fixture.bin',size:3};
  const drives=[{enabled:true,share_hosts:['pan.example.com'],direct_hosts:['cdn.example.com']}];
  const hosts=['cdn.example.com','other.example.com'];
  assert.equal(prepareHandoff(h,drives,hosts).filename,'fixture.bin');
  for(const patch of [
    {direct_url:'https://other.example.com/f'},
    {direct_url:'https://user@cdn.example.com/f'},
    {direct_url:'https://cdn.example.com.evil.net/f'},
    {direct_url:'curl https://cdn.example.com/f'},
    {headers:{Cookie:['fixture']}},
    {expires_at:'2020-01-01T00:00:00Z'},
    {extra:'unrecognized'}
  ])assert.throws(()=>prepareHandoff({...h,...patch},drives,hosts));
  assert.throws(()=>prepareHandoff(h,[{...drives[0],enabled:false}],hosts));
  assert.equal(hostOk('127.0.0.1'),false);assert.equal(hostOk('*.example.com'),false);
  const a=new CloudAdapter({port:1,token:'fixture',mounts:[],allowed_hosts:hosts,drives,handoffs:[h]});
  const r=await a.run('one',{method:'resolve',url:h.share_url});
  assert.equal(r.file.size,3);
  await assert.rejects(a.run('two',{method:'refresh',download_id:'one'}),{code:'identity_mismatch'});
});
