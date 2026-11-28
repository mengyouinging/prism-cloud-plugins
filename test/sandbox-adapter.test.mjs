import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CloudAdapter} from '../src/sandbox-adapter.mjs';
test('sandbox adapter receives only dummy auth and injected transport; forced refresh',async()=>{
  const calls=[];let i=0;
  const a=new CloudAdapter({port:1,token:'broker-only',mounts:['/mount'],allowed_hosts:['cdn.example.com']},
    async(p,route,b,auth)=>{
      calls.push({p,route,b,auth});
      return {code:200,data:{name:'file.bin',size:9,is_dir:false,header:'',
        raw_url:'https://cdn.example.com/file?seq='+ ++i,hashinfo:{SHA256:'a'.repeat(64)}}};
    });
  const first=await a.run('fixture-id',{method:'resolve',url:'openlist:///mount/file.bin'});
  const second=await a.run('refresh',{method:'refresh',download_id:'fixture-id'});
  assert.notEqual(first.file.direct_url,second.file.direct_url);
  assert.deepEqual(calls.map(x=>x.b.refresh),[false,true]);
  assert(calls.every(x=>x.p===1&&x.auth==='broker-only'));
});
