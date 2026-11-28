import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
test('actual worker JSON-lines transport, no token or direct socket required', {timeout:10000},async t=>{
  const entry=fileURLToPath(new URL('../src/sandbox-worker.mjs',import.meta.url));
  const child=spawn(process.execPath,[entry],{stdio:['pipe','pipe','pipe'],env:{}});
  const exit=new Promise((r,j)=>{child.once('error',j);child.once('exit',r)});
  t.after(()=>{if(child.exitCode===null)child.kill()});
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const send=x=>child.stdin.write(JSON.stringify(x)+'\n');
  const read=async()=>{const x=await lines.next();assert.equal(x.done,false);return JSON.parse(x.value)};
  const respond=(data)=>send({kind:'response',ok:true,data});
  send({kind:'bootstrap',plugin_id:'cloud',version:'0.3.0-test',
    config:{mounts:['/fixture'],allowed_hosts:['cdn.example.com'],drives:[],handoffs:[]}});
  const reg=await read();assert.equal(reg.route,'/v1/plugins/register');assert.equal(reg.body.plugin_id,'cloud');respond({ok:true});
  const beat=await read();assert.equal(beat.route,'/v1/plugins/heartbeat');respond({ok:true});
  const poll=await read();assert.equal(poll.route,'/v1/plugins/poll');
  respond({id:'one',operation:{method:'resolve',url:'openlist:///fixture/file.bin'}});
  const get=await read();assert.equal(get.route,'/api/fs/get');
  assert.deepEqual(get.body,{path:'/fixture/file.bin',refresh:false});
  respond({code:200,data:{name:'file.bin',size:9,is_dir:false,raw_url:'https://cdn.example.com/file',header:'',hashinfo:{SHA256:'a'.repeat(64)}}});
  const completed=await read();assert.equal(completed.route,'/v1/plugins/complete');
  assert.equal(completed.body.reply.kind,'resolved');assert.equal(completed.body.reply.file.size,9);
  respond(null);
  // Revoked grant: controlled worker shutdown, no exception/secret output.
  assert.equal((await read()).route,'/v1/plugins/heartbeat');
  send({kind:'response',ok:false});child.stdin.end();
  assert.equal(await exit,1);
});
