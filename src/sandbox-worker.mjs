// AppContainer worker: no socket transport, no account or Prism bearer.
// All requests cross inherited stdin/stdout to the trusted host broker.
import {createInterface} from 'node:readline';
import {setTimeout as sleep} from 'node:timers/promises';
import {CloudAdapter,CloudError} from './sandbox-adapter.mjs';

const lines=createInterface({input:process.stdin,crlfDelay:Infinity})[Symbol.asyncIterator]();
async function receive(){
  const l=await lines.next();
  if(l.done||Buffer.byteLength(l.value)>512*1024)throw Error('protocol');
  return JSON.parse(l.value);
}
function send(obj){
  const line=JSON.stringify(obj);
  if(Buffer.byteLength(line)>64*1024)throw Error('protocol');
  process.stdout.write(line+'\n');
}
async function rpc(route,body){
  send({kind:'request',route,body});
  const r=await receive();
  if(r.kind!=='response'||!r.ok)throw new CloudError('unavailable');
  return r.data;
}
try{
  const b=await receive();
  if(b.kind!=='bootstrap'||b.plugin_id!=='cloud'||typeof b.version!=='string')throw Error('bootstrap');
  // Adapter's transport argument replaces all local HTTP calls. Its dummy
  // port/auth fields cannot convey credentials; broker ignores them.
  const a=new CloudAdapter({...b.config,port:1,token:'broker-only'},(_port,route,body)=>rpc(route,body));
  const post=(name,body)=>rpc(`/v1/plugins/${name}`,body);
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
