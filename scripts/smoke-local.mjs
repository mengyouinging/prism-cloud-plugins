// Explicit, trusted local diagnostic. NOT a production sandbox or launcher.
// Reads one JSON request from stdin; no direct URL/credential on stdout.
import {CloudAdapter,CloudError} from '../src/adapter.mjs';
try{
  const chunks=[];let n=0;
  for await(const c of process.stdin){n+=c.length;if(n>65536)throw Error();chunks.push(c)}
  const b=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const a=new CloudAdapter(b.config);
  const first=await a.run('local-smoke',b.operation);
  let refresh='not_requested',chosen=first;
  if(b.refresh===true&&first.kind==='resolved'){
    try{
      const result=await a.run('local-smoke-refresh',{method:'refresh',download_id:'local-smoke'});
      refresh=result.kind==='resolved'?'candidate_verified':'not_verified';
      if(result.kind==='resolved')chosen=result;
    }catch(e){refresh=e instanceof CloudError?e.code:'unavailable'}
  }
  // The private stdout pipe may carry a URL ONLY for an explicit clipboard
  // handoff to the trusted PowerShell wrapper; never run this mode directly.
  const summary=first.kind==='listed'?{kind:'listed',count:first.files.length}:
    {kind:'resolved',size:first.file.size,refresh,
      ...(b.private_clipboard_handoff===true?{direct_url:chosen.file.direct_url}:{})};
  process.stdout.write(JSON.stringify(summary));
}catch(e){
  process.stdout.write(JSON.stringify({kind:'error',code:e instanceof CloudError?e.code:'unavailable'}));
  process.exitCode=1;
}
