import http from 'node:http';
import {isIP} from 'node:net';

export class CloudError extends Error {
  constructor(code){super(code);this.code=code}
}

const fail=code=>{throw new CloudError(code)};
const size=n=>Number.isSafeInteger(n)&&n>=0;
const name=s=>typeof s==='string'&&s.length>0&&s.length<=255
  &&!/[\\/\x00-\x1f\x7f]/.test(s)&&s!=='.'&&s!=='..';

export function pathOk(s){
  return typeof s==='string'&&s.length<=1024
    &&s.startsWith('/')
    &&(s==='/'||s.slice(1).split('/').every(name));
}

function url(raw,hosts){
  if(typeof raw!=='string'||raw.length>8192
      ||/[\x00-\x20\x7f]/.test(raw))fail('invalid_input');
  let u;
  try{u=new URL(raw)}catch{fail('invalid_input')}
  if(u.protocol!=='https:'||u.username||u.password||u.port
    ||u.hash||isIP(u.hostname)||!hosts.includes(u.hostname))
      fail('forbidden');
  return raw;
}

export function localPost(port,route,body,auth){
  if(!Number.isInteger(port)||port<1||port>65535
    ||![
      '/api/fs/list','/api/fs/get',
      '/v1/plugins/register','/v1/plugins/heartbeat',
      '/v1/plugins/poll','/v1/plugins/complete'
    ].includes(route))fail('invalid_input');

  const data=Buffer.from(JSON.stringify(body));
  if(data.length>64*1024)fail('invalid_input');

  return new Promise((resolve,reject)=>{
    const bad=()=>reject(new CloudError('unavailable'));
    const req=http.request({
      host:'127.0.0.1',port,path:route,method:'POST',
      headers:{
        Authorization:auth,
        'Content-Type':'application/json',
        'Content-Length':data.length
      }
    },res=>{
      if(res.statusCode===204){
        res.resume();resolve(null);return;
      }
      if(res.statusCode!==200){
        res.destroy();bad();return;
      }
      let n=0;
      const chunks=[];
      res.on('data',chunk=>{
        n+=chunk.length;
        if(n>512*1024){res.destroy();bad()}
        else chunks.push(chunk);
      });
      res.on('error',bad);
      res.on('aborted',bad);
      res.on('end',()=>{
        try{
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
        }catch{bad()}
      });
    });
    const timer=setTimeout(()=>req.destroy(),8000);
    req.on('error',bad);
    req.on('close',()=>clearTimeout(timer));
    req.end(data);
  });
}

function hash(d){
  let h=d.hashinfo??d.hash_info;
  try{
    if(typeof h==='string')h=JSON.parse(h)
  }catch{return null}
  const v=h&&Object.entries(h).find(
    ([k])=>k.toLowerCase().replace(/-/g,'')==='sha256'
  )?.[1];
  return typeof v==='string'&&/^[a-f0-9]{64}$/i.test(v)
    ?v.toLowerCase():null;
}

export class CloudAdapter {
  #records=new Map();
  #handoffs=new Map();
  #token;

  constructor({port,token,mounts,allowed_hosts,drives=[],handoffs=[]}){
    if(typeof token!=='string'||!token||/[\r\n]/.test(token)
      ||!Array.isArray(mounts)
      ||mounts.some(p=>!pathOk(p)||p==='/')
      ||!Array.isArray(allowed_hosts))fail('invalid_input');

    this.port=port;
    this.#token=token;
    this.mounts=[...mounts];
    this.hosts=[...allowed_hosts];
    this.drives=drives;

    for(const h of handoffs){
      if(this.#handoffs.size>=32)fail('invalid_input');
      this.#handoffs.set(url(h.share_url,
        drives.filter(d=>d.enabled).flatMap(d=>d.share_hosts)),h);
    }
  }

  #path(p){
    if(!pathOk(p)
      ||!this.mounts.some(m=>p===m||p.startsWith(m+'/')))
      fail('forbidden');
    return p;
  }

  async #api(kind,body){
    const r=await localPost(
      this.port,`/api/fs/${kind}`,body,this.#token
    );
    if(r?.code!==200||!r.data)fail('unavailable');
    return r.data;
  }

  async list(path){
    this.#path(path);
    const d=await this.#api('list',{
      path,page:1,per_page:40,refresh:false
    });
    const a=d.content??[];
    if(!Array.isArray(a)||a.length>40
      ||!Number.isSafeInteger(d.total)||d.total!==a.length)
        fail('too_many_entries');
    return a.map(x=>{
      if(!name(x.name)||typeof x.is_dir!=='boolean'||!size(x.size))
        fail('invalid_input');
      return {
        path:`${path}/${x.name}`,filename:x.name,
        size:x.size,is_dir:x.is_dir
      };
    });
  }

  async #get(path){
    this.#path(path);
    const d=await this.#api('get',{path});
    if(d.is_dir!==false||!name(d.name)||!size(d.size))
      fail('invalid_input');
    if(d.header&&Object.keys(d.header).length)
      fail('needs_headers');
    return {
      file:{
        direct_url:url(d.raw_url,this.hosts),
        filename:d.name,size:d.size,expires_at:null
      },
      sha256:hash(d)
    };
  }

  async run(id,op){
    if(op.method==='list')
      return {kind:'listed',files:await this.list(op.path)};

    if(op.method==='resolve'){
      let u;
      try{u=new URL(op.url)}catch{fail('invalid_input')}

      if(u.protocol==='openlist:'){
        if(u.host||u.search||u.hash)fail('invalid_input');
        let p;
        try{p=decodeURIComponent(u.pathname)}
        catch{fail('invalid_input')}

        const r=await this.#get(p);
        if(this.#records.size>=128)fail('unavailable');
        this.#records.set(id,{path:p,...r});
        return {kind:'resolved',file:r.file};
      }

      const h=this.#handoffs.get(url(op.url,
        this.drives.filter(d=>d.enabled).flatMap(d=>d.share_hosts)));
      if(!h)fail('needs_browser');
      if(!name(h.filename)||!size(h.size))fail('invalid_input');
      if(h.headers&&Object.keys(h.headers).length)fail('needs_headers');
      return {
        kind:'resolved',
        file:{
          direct_url:url(h.direct_url,this.hosts),
          filename:h.filename,size:h.size,expires_at:null
        }
      };
    }

    if(op.method==='refresh'){
      const old=this.#records.get(op.download_id);
      if(!old||!old.sha256)fail('identity_mismatch');
      const r=await this.#get(old.path);
      if(r.sha256!==old.sha256||r.file.size!==old.file.size)
        fail('identity_mismatch');
      if(r.file.direct_url===old.file.direct_url)
        fail('not_refreshed');
      this.#records.set(op.download_id,{path:old.path,...r});
      return {kind:'resolved',file:r.file};
    }

    fail('invalid_input');
  }
}
