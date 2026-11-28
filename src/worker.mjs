// Development fixture only. Not production-enabled.
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {CloudAdapter,CloudError,localPost} from './adapter.mjs';

if(!process.argv.includes('--integration-test'))process.exit(2);

try{
  const b=JSON.parse(readFileSync(0,'utf8'));
  const a=new CloudAdapter(b.config);
  const post=(path,body)=>localPost(
    b.port,`/v1/plugins/${path}`,body,`Bearer ${b.token}`
  );

  await post('register',{
    plugin_id:b.plugin_id,version:b.version,
    protocol:1,capabilities:['resolve','list','refresh']
  });

  for(;;){
    await post('heartbeat',{plugin_id:b.plugin_id});
    const j=await post('poll',{plugin_id:b.plugin_id});
    if(j){
      let reply;
      try{reply=await a.run(j.id,j.operation)}
      catch(e){
        reply={
          kind:'error',
          code:e instanceof CloudError?e.code:'unavailable'
        }
      }
      await post('complete',{
        plugin_id:b.plugin_id,id:j.id,reply
      });
    }
    await sleep(300);
  }
}catch{process.exitCode=1}
