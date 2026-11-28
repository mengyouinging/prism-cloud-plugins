// Development fixture only. Not production-enabled.
import {setTimeout as sleep} from 'node:timers/promises';
import {CloudAdapter,CloudError,localPost} from './adapter.mjs';

if(!process.argv.includes('--integration-test'))process.exit(2);
try{
  const chunks=[];let bytes=0;
  for await(const chunk of process.stdin){
    bytes+=chunk.length;
    if(bytes>64*1024)throw Error('bootstrap');
    chunks.push(chunk);
  }
  const b=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(!Number.isInteger(b.port)||b.port<1||b.port>65535||
      !/^[0-9a-f]{64}$/.test(b.token)||b.plugin_id!=='cloud'||
      typeof b.version!=='string'||b.version.length>64||
      b.config.port===b.port)throw Error('bootstrap');
  const a=new CloudAdapter(b.config);
  const post=(path,body)=>localPost(b.port,`/v1/plugins/${path}`,body,`Bearer ${b.token}`);
  await post('register',{plugin_id:b.plugin_id,version:b.version,
    protocol:1,capabilities:['resolve','list','refresh']});
  for(;;){
    await post('heartbeat',{plugin_id:b.plugin_id});
    const j=await post('poll',{plugin_id:b.plugin_id});
    if(j){
      let reply;
      try{reply=await a.run(j.id,j.operation)}
      catch(e){reply={kind:'error',code:e instanceof CloudError?e.code:'unavailable'}}
      await post('complete',{plugin_id:b.plugin_id,id:j.id,reply});
    }
    await sleep(300);
  }
}catch{process.exitCode=1}
