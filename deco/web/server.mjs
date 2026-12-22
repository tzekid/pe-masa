import http from 'node:http';
import fs from 'node:fs';
import {randomBytes,timingSafeEqual,createHash} from 'node:crypto';
import {generateAuthenticationOptions, generateRegistrationOptions, verifyRegistrationResponse, verifyAuthenticationResponse} from '@simplewebauthn/server';
import {voiceRelay} from './voice.mjs';
const home=process.env.HOME_ORIGIN;
const origin=process.env.ORIGIN;
for(const value of [home,origin]){
  if(!value?.startsWith('https://')||new URL(value).origin!==value)throw Error('Set HOME_ORIGIN and ORIGIN to HTTPS origins without a trailing slash.');
}
if(home===origin)throw Error('Use a separate origin for the camera.');
const rpID=new URL(origin).hostname;
const priv=process.env.STATE_DIR || '../private';
const path=name=>priv+'/'+name;
const read=name=>fs.readFileSync(path(name),'utf8').trim();
const sourceSecret=read('source');
const audioSecret=read('speaker');
if(!/^[a-f0-9]{64}$/.test(audioSecret))throw Error('Missing speaker key');
if(!/^[a-f0-9]{64}$/.test(sourceSecret))throw Error('Missing source key');
const token=()=>randomBytes(32).toString('base64url');
const hash=t=>createHash('sha256').update(t).digest('hex');
const matches=(a,b)=>typeof a==='string' && typeof b==='string' && a.length>0 && Buffer.byteLength(a)===Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
let owner=fs.existsSync(path('owner'))?JSON.parse(read('owner')):null;
function save(name,data){
  fs.writeFileSync(path(name+'.tmp'),JSON.stringify(data),{mode:0o600});
  fs.renameSync(path(name+'.tmp'),path(name));
}
// Each invitation is either unclaimed (digest) or spent (a public key), never both.
function guestAccess(){
  if(!fs.existsSync(path('guest')))return null;
  const guest=JSON.parse(read('guest'));
  if(guest.permanent===true && guest.credential)return guest;
  return Number.isSafeInteger(guest.expires) && guest.expires>Date.now() ? guest : null;
}
function identity(code){
  if(typeof code!=='string' || !code.length || code.length>128)return null;
  if(!owner && fs.existsSync(path('pair'))){
    const [expires,digest]=read('pair').split(' ');
    if(Date.now()<Number(expires) && matches(hash(code),digest))return 'owner';
  }
  const guest=guestAccess();
  if(owner && guest && !guest.credential && matches(hash(code),guest.digest))return 'guest';
  return null;
}
const staticFiles=new Map([
  ['/',['text/html; charset=utf-8','index.html']],
  ['/embed',['text/html; charset=utf-8','index.html']],
  ['/voice.js',['text/javascript; charset=utf-8','voice.js']],
  ['/samples.js',['text/javascript; charset=utf-8','samples.js']],
  ['/park.webp',['image/webp','park.webp']],
  ['/headline-ro.woff2',['font/woff2','headline-ro.woff2']],
  ['/figtree-OFL.txt',['text/plain; charset=utf-8','figtree-OFL.txt']],
  ['/shrikhand-OFL.txt',['text/plain; charset=utf-8','shrikhand-OFL.txt']],
  ['/font.woff2',['font/woff2','font.woff2']],
  ['/headline.woff2',['font/woff2','headline.woff2']],
  ['/camera.js',['text/javascript; charset=utf-8','camera.js']],
  ['/camera.css',['text/css; charset=utf-8','camera.css']],
  ['/passkey.js',['text/javascript; charset=utf-8','node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js']]
]);
for (const [,file] of staticFiles) file[1]=fs.readFileSync(file[1]);
const script=staticFiles.get('/camera.js');
script[1]=Buffer.from("'use strict';\nconst householdOrigin="+JSON.stringify(home)+";\n"+script[1]);
const challenges=new Map();
const sessions=new Map();
const permittedStates=new Set(['idle','starting','live']);
let image=null, lastSeen=0, state='offline', failCount=0;
const voice=voiceRelay(s=>sessions.get(s.role)===s&&s.until>Date.now()&&s.demand>Date.now()&&state==='live'&&image&&Date.now()-image.time<2500,token);
function active(){
  const now=Date.now();
  return [...sessions.values()].some(s=>s.until>now && s.demand>now);
}
function finishPhoto(session,status,data){
  const photo=session?.photo;
  if(!photo)return;
  delete session.photo;
  photo.reply(status,data);
}
function prune(){
  const now=Date.now();
  for(const [id,item] of challenges) if(now>=item.exp)challenges.delete(id);
  for(const [role,s] of sessions){
    if(now>=s.until || (role==='guest' && guestAccess()?.credential?.id!==s.key)){
      sessions.delete(role);finishPhoto(s,401);
    }else if(s.photo && now>=s.photo.deadline)finishPhoto(s,504,{status:'timeout'});
  }
  if(image && (!active() || now-image.time>2700))image=null;
  voice.expire();
}
setInterval(prune,500).unref();
setInterval(()=>{failCount=0},60000).unref();
const sessionCookie='__Host-deco';
function viewer(req){
  const cookie=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(sessionCookie+'='));
  if(!cookie)return null;
  const id=cookie.slice(sessionCookie.length+1);
  prune();
  return [...sessions.values()].find(s=>matches(id,s.id));
}
async function body(req,limit){
  if(req.headers['content-length'] && !(Number(req.headers['content-length'])<=limit))throw Error();
  const chunks=[];let total=0;
  for await (const chunk of req){total+=chunk.length;if(total>limit)throw Error();chunks.push(chunk);}
  return Buffer.concat(chunks);
}
const server=http.createServer({maxHeaderSize:8192,requestTimeout:12000,headersTimeout:8000},async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options','nosniff');
  const embedded=req.url==='/embed';
  if(!embedded)res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy',embedded?'same-site':'same-origin');
  res.setHeader('Permissions-Policy','camera=(), microphone=(self), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; worker-src 'self'; connect-src 'self'; img-src 'self' blob:; frame-ancestors "+(embedded?home:"'none'")+"; base-uri 'none'; form-action 'none'");
  const send=(status,value={},type='application/json')=>{
    res.writeHead(status,{'Content-Type':type});
    res.end(Buffer.isBuffer(value)?value:JSON.stringify(value));
  };
  const cookie=(id,sec)=>res.setHeader('Set-Cookie',sessionCookie+'='+id+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+sec);
  const route=req.url;
  try {
    prune();
    if(req.headers.host!==new URL(origin).host)return send(404);
    if(req.method==='GET' && staticFiles.has(route)){
      const [type,data]=staticFiles.get(route);return send(200,data,type);
    }
    if(req.method!=='POST')return send(404);
    if(route==='/speaker'){
      if(!matches(req.headers.authorization,'Bearer '+audioSecret))return send(401);
      await body(req,0);
      if(voice.status()==='offline')console.log('Speaker helper connected.');
      voice.poll(res,req.headers['x-muted']==='1');return;
    }
    if(route==='/source'){
      if(!matches(req.headers.authorization,'Bearer '+sourceSecret))return send(401);
      const status=req.headers['x-source-state'];
      if(!['idle','permission','awaiting','denied','starting','live','busy','failed','no-camera'].includes(status))return send(400);
      const bytes=await body(req,450000);
      if(bytes.length && (bytes[0]!==255 || bytes[1]!==216 || bytes.at(-2)!==255 || bytes.at(-1)!==217))return send(400);
      if(state!==status || Date.now()-lastSeen>12000)console.log('Camera connection:',status);
      lastSeen=Date.now();state=status;
      prune();
      // Wait until the helper has received a demand response after the tap.
      // A frame already in flight, or one cached for a live viewer, is not a new photo.
      for(const s of sessions.values()){
        if(!s.photo)continue;
        if(!permittedStates.has(state))finishPhoto(s,409,{status:state});
        else if(s.photo.armed && state==='live' && bytes.length)finishPhoto(s,200,bytes);
        else s.photo.armed=true;
      }
      const wanted=active();
      if(wanted && bytes.length && state==='live') image={bytes,time:lastSeen};
      if(!wanted || state!=='live')image=null;
      return send(200,{active:wanted || [...sessions.values()].some(s=>s.photo)});
    }
    if(req.headers.origin!==origin)return send(403);
    if(route==='/talk/pcm'){
      if(req.headers['content-type']!=='application/octet-stream')return send(415);
      const session=viewer(req);if(!session)return send(401);
      const bytes=await body(req,6400);
      if(viewer(req)!==session)return send(401);
      return send(voice.accept(session,req.headers['x-voice-id'],Number(req.headers['x-sequence']),bytes));
    }
    if(req.headers['content-type']!=='application/json')return send(403);
    const input=JSON.parse(await body(req,32768));
    if(route==='/options'){
      if(challenges.size>=128 || failCount>50)return send(429);
      const enroll=input.enroll===true;
      const role=enroll?identity(input.code):null;
      if(enroll ? !role : !owner){failCount++;return send(403);}
      const name=role==='guest'?'Camera · Guest':'Camera';
      const registered=[owner,guestAccess()?.credential].filter(Boolean).map(c=>({id:c.id}));
      const options=enroll?await generateRegistrationOptions({
        rpName:'Household camera',rpID,userName:name,userDisplayName:name,excludeCredentials:registered,
        supportedAlgorithmIDs:[-7,-257],attestationType:'none',
        authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'required',userVerification:'required'}
      }):await generateAuthenticationOptions({rpID,userVerification:'required',allowCredentials:registered});
      const nonce=token();
      challenges.set(nonce,{role,challenge:options.challenge,exp:Date.now()+100000});
      return send(200,{options,nonce,...(role==='guest'?{guestUntil:guestAccess()?.expires}:{})});
    }
    if(route==='/verify'){
      const item=challenges.get(input.nonce);
      challenges.delete(input.nonce);
      if(!item || item.exp<Date.now())return send(403);
      const expected={response:input.response,expectedChallenge:item.challenge,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true};
      if(item.role){
        if(identity(input.code)!==item.role)return send(403);
        const result=await verifyRegistrationResponse({...expected,supportedAlgorithmIDs:[-7,-257]});
        if(!result.verified || !result.registrationInfo || identity(input.code)!==item.role)return send(403);
        const c=result.registrationInfo.credential;
        const key={id:c.id,publicKey:Buffer.from(c.publicKey).toString('base64url'),counter:c.counter};
        if(item.role==='guest'){
          const guest=guestAccess();
          if(!guest || guest.credential || matches(owner.id,key.id))return send(403);
          save('guest',{expires:guest.expires,credential:key});
        }else{
          save('owner',key);owner=key;fs.unlinkSync(path('pair'));
        }
        // Verify a fresh signature before granting access to the stream.
        return send(200,{registered:true});
      }
      const role=matches(input.response?.id,owner?.id)?'owner':'guest';
      const key=role==='owner'?owner:guestAccess()?.credential;
      if(!key || !matches(input.response?.id,key.id))return send(403);
      const result=await verifyAuthenticationResponse({...expected,expectedTopOrigin:home,credential:{...key,publicKey:Buffer.from(key.publicKey,'base64url')}});
      const guest=role==='guest'?guestAccess():null;
      if(!result.verified || (role==='guest' && guest?.credential?.id!==key.id))return send(403);
      const updated={...key,counter:result.authenticationInfo.newCounter};
      if(guest)save('guest',{...guest,credential:updated});
      else {save('owner',updated);owner=updated;}
      const now=Date.now();
      const until=Math.min(guest?.expires??Infinity,now+1800000);
      if(now>=until)return send(403);
      const session={id:token(),key:key.id,role,until,demand:0};
      finishPhoto(sessions.get(role),401);
      sessions.set(role,session);prune();
      cookie(session.id,Math.ceil((session.until-now)/1000));
      return send(200,{unlocked:true});
    }
    const session=viewer(req);
    if(!session)return send(401);
    if(route==='/talk/start'){
      const grant=voice.begin(session);
      return grant?send(200,grant):send(409,{speaker:voice.status()});
    }
    if(route==='/talk/stop'){
      if(typeof input.id==='string'&&input.id)voice.stop(session,input.id);
      return send(204);
    }
    if(route==='/lock'){sessions.delete(session.role);finishPhoto(session,401);prune();cookie('',0);return send(200);}
    if(route==='/pause'){session.demand=0;finishPhoto(session,409,{status:'idle'});prune();return send(200);}
    const status=Date.now()-lastSeen<8000?state:'offline';
    const guest=session.role==='guest';
    if(route==='/status')return send(200,{status,sessionUntil:session.until,guest,speaker:voice.status()});
    if(route==='/photo'){
      if(session.photo)return send(409,{status:'pending'});
      session.demand=0;
      if(!permittedStates.has(status))return send(409,{status});
      const pending={
        deadline:Date.now()+9500,armed:false,
        reply(code,data){
          if(res.destroyed || res.writableEnded)return;
          if(code!==200)return send(code,data);
          res.setHeader('X-Frame-Time',String(lastSeen));
          res.setHeader('X-Photo-Lifetime',String(Math.min(300000,session.until-lastSeen)));
          send(200,data,'image/jpeg');
        }
      };
      session.photo=pending;
      res.once('close',()=>{if(session.photo===pending)delete session.photo;});
      return;
    }
    if(route==='/view'){
      res.setHeader('X-Speaker',voice.status());
      if(session.photo)return send(409,{status:'pending'});
      // Only the owner can initiate a Mac permission request.
      if(guest && !permittedStates.has(status)){
        session.demand=0;prune();return send(200,{status});
      }
      session.demand=Math.min(session.until,Date.now()+5500);
      if(!image || status!=='live')return send(200,{status});
      res.setHeader('X-Frame-Time',String(image.time));
      return send(200,image.bytes,'image/jpeg');
    }
    return send(404);
  }catch{if(!res.headersSent)send(400);else res.end();}
});
server.keepAliveTimeout=12000;
server.listen(Number(process.env.PORT||18941),'127.0.0.1');
