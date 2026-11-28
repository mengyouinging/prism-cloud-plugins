import http from 'node:http';
import {isIP} from 'node:net';

export class CloudError extends Error {
  constructor(code){super(code);this.code=code}
}
const fail=code=>{throw new CloudError(code)};
const size=n=>Number.isSafeInteger(n)&&n>=0;
const name=s=>typeof s==='string'&&s.length>0&&Buffer.byteLength(s)<=255
  &&!/[\\/\x00-\x1f\x7f]/.test(s)&&s!=='.'&&s!=='..';
export function pathOk(s){
  return typeof s==='string'&&Buffer.byteLength(s)<=1024
    &&s.startsWith('/')&&(s==='/'||s.slice(1).split('/').every(name));
}
export function hostOk(h){
  return typeof h==='string'&&h.length<=253&&h===h.toLowerCase()
    &&h.includes('.')&&!h.endsWith('.')&&!isIP(h)
    &&!['.localhost','.local','.internal'].some(x=>h.endsWith(x))
    &&h.split('.').every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x))
    &&(()=>{try{return new URL('https://'+h).hostname===h}catch{return false}})();
}
function checkedHosts(h){
  if(!Array.isArray(h)||h.length>128||!h.every(hostOk)
      ||new Set(h).size!==h.length)fail('invalid_input');
  return [...h];
}
function url(raw,hosts){
  if(typeof raw!=='string'||raw.length>8192||/[\x00-\x20\x7f\\]/.test(raw))
    fail('invalid_input');
  let u;
  try{u=new URL(raw)}catch{fail('invalid_input')}
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash
    ||!hostOk(u.hostname)||!hosts.includes(u.hostname))fail('forbidden');
  return raw;
}
function expiry(v){
  if(v===undefined||v===null)return null;
  if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)
    ||!Number.isFinite(Date.parse(v))||Date.parse(v)<=Date.now())fail('invalid_input');
  return v;
}
function noHeaders(h){
  // OpenList documents header as a string. An empty object/array is also
  // accepted; anything nonempty is unsupported by the current Prism ABI.
  if(h===undefined||h===null||h==='')return;
  if(typeof h==='object'&&Object.keys(h).length===0)return;
  fail('needs_headers');
}
function hash(d){
  const candidates=[];
  for(let h of [d.hashinfo,d.hash_info]){
    try{if(typeof h==='string')h=JSON.parse(h)}catch{continue}
    if(!h||typeof h!=='object'||Array.isArray(h))continue;
    for(const [k,v] of Object.entries(h)){
      if(k.toLowerCase().replace(/-/g,'')==='sha256'
        &&typeof v==='string'&&/^[a-f0-9]{64}$/i.test(v))candidates.push(v.toLowerCase());
    }
  }
  if(new Set(candidates).size>1)fail('identity_mismatch');
  return candidates[0]??null;
}
function shareRecord(h,drives,hosts){
  if(!h||typeof h!=='object'||Array.isArray(h))fail('invalid_input');
  const allowed=new Set(['share_url','direct_url','filename','size','expires_at','headers']);
  if(Object.keys(h).some(k=>!allowed.has(k)))fail('invalid_input');
  const share=url(h.share_url,drives.filter(d=>d.enabled).flatMap(d=>d.share_hosts));
  const drive=drives.find(d=>d.enabled&&d.share_hosts.includes(new URL(share).hostname));
  if(!name(h.filename)||!size(h.size))fail('invalid_input');
  noHeaders(h.headers);
  // If a per-drive list is present it is an additional restriction, not
  // permission to escape the trusted host's global allowlist.
  const direct=drive.direct_hosts===undefined?hosts:
    hosts.filter(x=>drive.direct_hosts.includes(x));
  return {share_url:share,direct_url:url(h.direct_url,direct),
    filename:h.filename,size:h.size,expires_at:expiry(h.expires_at)};
}
export function prepareHandoff(input,drives,allowedHosts){
  return shareRecord(input,drives,checkedHosts(allowedHosts));
}

export function localPost(port,route,body,auth){
  if(!Number.isInteger(port)||port<1||port>65535
    ||!['/api/fs/list','/api/fs/get','/v1/plugins/register',
      '/v1/plugins/heartbeat','/v1/plugins/poll','/v1/plugins/complete'].includes(route))
    fail('invalid_input');
  const data=Buffer.from(JSON.stringify(body));
  if(data.length>64*1024||typeof auth!=='string'||!auth||auth.length>16384
    ||/[\r\n\x00]/.test(auth))fail('invalid_input');
  return new Promise((resolve,reject)=>{
    const bad=()=>reject(new CloudError('unavailable'));
    const req=http.request({
      host:'127.0.0.1',port,path:route,method:'POST',agent:false,
      headers:{Authorization:auth,'Content-Type':'application/json','Content-Length':data.length}
    },res=>{
      if(res.statusCode===204){res.resume();resolve(null);return}
      if(res.statusCode!==200){res.destroy();bad();return}
      let n=0; const chunks=[];
      res.on('data',chunk=>{
        n+=chunk.length;
        if(n>512*1024){res.destroy();bad()}else chunks.push(chunk);
      });
      res.on('error',bad);res.on('aborted',bad);
      res.on('end',()=>{try{
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      }catch{bad()}});
    });
    // Absolute deadline, including slow-drip responses.
    const timer=setTimeout(()=>{req.destroy();bad()},8000);
    req.on('error',bad);req.on('close',()=>clearTimeout(timer));
    req.end(data);
  });
}

export class CloudAdapter {
  #records=new Map();
  #handoffs=new Map();
  #token;
  #mounts;
  #hosts;
  #drives;
  #port;
  constructor({port,token,mounts,allowed_hosts,drives=[],handoffs=[]}){
    if(!Number.isInteger(port)||port<1||port>65535
      ||typeof token!=='string'||!token||token.length>16384||/[\r\n\x00]/.test(token)
      ||!Array.isArray(mounts)||mounts.length>128
      ||mounts.some(p=>!pathOk(p)||p==='/')
      ||!Array.isArray(drives)||drives.length>8
      ||!Array.isArray(handoffs)||handoffs.length>32)fail('invalid_input');
    this.#port=port;this.#token=token;this.#mounts=[...mounts];
    this.#hosts=checkedHosts(allowed_hosts);
    this.#drives=drives.map(d=>{
      if(!d||typeof d.enabled!=='boolean')fail('invalid_input');
      const share_hosts=checkedHosts(d.share_hosts);
      const direct_hosts=d.direct_hosts===undefined?undefined:checkedHosts(d.direct_hosts);
      return {enabled:d.enabled,share_hosts,direct_hosts};
    });
    const shareHosts=this.#drives.flatMap(d=>d.share_hosts);
    if(new Set(shareHosts).size!==shareHosts.length)fail('invalid_input');
    for(const input of handoffs){
      const h=shareRecord(input,this.#drives,this.#hosts);
      if(this.#handoffs.has(h.share_url))fail('invalid_input');
      this.#handoffs.set(h.share_url,h);
    }
  }
  #path(p){
    if(!pathOk(p)||!this.#mounts.some(m=>p===m||p.startsWith(m+'/')))fail('forbidden');
    return p;
  }
  async #api(kind,body){
    const r=await localPost(this.#port,`/api/fs/${kind}`,body,this.#token);
    if(r?.code!==200||!r.data||typeof r.data!=='object'||Array.isArray(r.data))fail('unavailable');
    return r.data;
  }
  async list(path){
    this.#path(path);
    const d=await this.#api('list',{path,page:1,per_page:40,refresh:false});
    const a=d.content===null&&d.total===0?[]:d.content;
    // Keep current host protocol's 40-file cap; never return a truncated
    // directory as though complete. Pagination requires a protocol change.
    if(!Array.isArray(a)||a.length>40||!Number.isSafeInteger(d.total)||d.total!==a.length)
      fail('too_many_entries');
    const seen=new Set();
    return a.map(x=>{
      if(!x||!name(x.name)||typeof x.is_dir!=='boolean'||!size(x.size)
        ||seen.has(x.name))fail('invalid_input');
      seen.add(x.name);
      const p=`${path}/${x.name}`;
      if(!pathOk(p))fail('invalid_input');
      return {path:p,filename:x.name,size:x.size,is_dir:x.is_dir};
    });
  }
  async #get(path,refresh){
    this.#path(path);
    const d=await this.#api('get',{path,refresh});
    if(d.is_dir!==false||!name(d.name)||!size(d.size)
      ||d.name!==path.split('/').at(-1))fail('invalid_input');
    noHeaders(d.header);
    // A loopback /p or /d URL is not an approved external direct URL.
    // Do not forward OpenList auth or silently follow redirects.
    return {file:{direct_url:url(d.raw_url,this.#hosts),
      filename:d.name,size:d.size,expires_at:null},sha256:hash(d)};
  }
  async run(id,op){
    if(!op||typeof op!=='object')fail('invalid_input');
    if(op.method==='list')return {kind:'listed',files:await this.list(op.path)};
    if(op.method==='resolve'){
      let u;
      try{u=new URL(op.url)}catch{fail('invalid_input')}
      if(u.protocol==='openlist:'){
        // Reject alternate encodings of traversal before URL normalizes them.
        if(typeof op.url!=='string'||!op.url.startsWith('openlist:///')||u.host
          ||u.username||u.password||u.search||u.hash)fail('invalid_input');
        let p;
        try{p=decodeURIComponent(op.url.slice('openlist://'.length))}
        catch{fail('invalid_input')}
        if(!pathOk(p)||p!==decodeURIComponent(u.pathname))fail('invalid_input');
        if(typeof id!=='string'||!id||id.length>128
          ||this.#records.has(id)||this.#records.size>=128)fail('unavailable');
        const result=await this.#get(p,false);
        this.#records.set(id,{path:p,...result});
        return {kind:'resolved',file:result.file};
      }
      const h=this.#handoffs.get(url(op.url,
        this.#drives.filter(d=>d.enabled).flatMap(d=>d.share_hosts)));
      if(!h)fail('needs_browser');
      expiry(h.expires_at);
      const {share_url,...file}=h;
      return {kind:'resolved',file:{...file}};
    }
    if(op.method==='refresh'){
      const old=this.#records.get(op.download_id);
      if(!old||!old.sha256)fail('identity_mismatch');
      const result=await this.#get(old.path,true);
      if(result.sha256!==old.sha256||result.file.size!==old.file.size
        ||result.file.filename!==old.file.filename)fail('identity_mismatch');
      if(result.file.direct_url===old.file.direct_url)fail('not_refreshed');
      this.#records.set(op.download_id,{path:old.path,...result});
      return {kind:'resolved',file:result.file};
    }
    fail('invalid_input');
  }
}
