'use strict';
// Signed-out, expired or changed account. Never restore the previous cook’s position.
for(const id of [0,1])try{
  sessionStorage.removeItem('pe-masa.kitchen.'+id);
  sessionStorage.removeItem('pe-masa.drafts.'+id);
  sessionStorage.removeItem('pe-masa.cart.'+id);
  localStorage.removeItem('pe-masa.kitchen.'+id);
  localStorage.removeItem('pe-masa.cart.'+id);
}catch{}
const button=document.getElementById('unlock');
const hint=document.getElementById('hint');
const greeting=document.getElementById('greeting');
const code=location.pathname==='/join' ? location.hash.slice(1) : '';
if(!code&&(navigator.standalone||matchMedia('(display-mode: standalone)').matches))
  hint.textContent='Use the passkey you set up in Safari.';
if(location.pathname==='/')navigator.serviceWorker?.addEventListener('message',e=>{
  if(e.data?.open)history.replaceState(null,'','/#open='+encodeURIComponent(e.data.open));
});
if (code) history.replaceState(null,'',location.pathname);
let prepared;
async function post(route,data) {
  const request=await fetch('/auth/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),cache:'no-store'});
  if (!request.ok) throw new Error(request.status===429?'Wait':request.status===403?'Denied':'Unavailable');
  return request.status===204?null:request.json();
}
async function prepare() {
  const {options,nonce}=await post('begin',code?{code}:{});
  prepared={options,nonce,at:Date.now()};
  if (code) {
    greeting.textContent='Set up pe masă for '+options.user.name;
    hint.textContent='Only continue if this is your own profile.';
    button.textContent='Create my passkey';
  }
  button.disabled=false;
}
function rejected(registered=false) {
  greeting.textContent=registered?'A passkey may already exist':'Setup code unavailable';
  hint.textContent='If you already set up your passkey, sign in. Otherwise, use a fresh setup code.';
  button.textContent='Go to sign in';
  button.disabled=false;
  button.onclick=()=>location.replace('/'+(location.hash.startsWith('#open=')||location.hash.startsWith('#save-place')?location.hash:''));
}
// Older Safari versions support passkeys before the JSON convenience methods.
function binary(text){
  const source=text.replaceAll('-','+').replaceAll('_','/');
  return Uint8Array.from(atob(source.padEnd(Math.ceil(source.length/4)*4,'=')),ch=>ch.charCodeAt(0));
}
function text64(buffer){
  return btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll('/','_').replaceAll('+','-').replace(/=+$/,'');
}
function optionsForDevice(options){
  if(code&&PublicKeyCredential.parseCreationOptionsFromJSON)return PublicKeyCredential.parseCreationOptionsFromJSON(options);
  if(!code&&PublicKeyCredential.parseRequestOptionsFromJSON)return PublicKeyCredential.parseRequestOptionsFromJSON(options);
  const out={...options,challenge:binary(options.challenge)};
  if(code)out.user={...options.user,id:binary(options.user.id)};
  for(const name of ['allowCredentials','excludeCredentials']){
    if(options[name])out[name]=options[name].map(item=>({...item,id:binary(item.id)}));
  }
  return out;
}
function forServer(key){
  if(key.toJSON)return key.toJSON();
  const response={};
  for(const name of ['attestationObject','authenticatorData','clientDataJSON','signature','userHandle']){
    if(key.response[name])response[name]=text64(key.response[name]);
  }
  return {id:key.id,type:key.type,rawId:text64(key.rawId),response,
    clientExtensionResults:key.getClientExtensionResults()};
}
button.onclick=async()=>{
  button.disabled=true;
  try {
    if (!prepared || Date.now()-prepared.at>90000) await prepare();
    button.disabled=true;
    const {options,nonce}=prepared;
    prepared=null;
    const publicKey=optionsForDevice(options);
    const credential=await (code ? navigator.credentials.create({publicKey}) : navigator.credentials.get({publicKey}));
    const response=forServer(credential);
    await post('finish',{response,nonce});
    if(code)location.replace('/');
    else location.reload();
  } catch (error) {
    button.disabled=false;
    if (code && error.message==='Denied') return rejected();
    if(error.name==='InvalidStateError')return rejected(true);
    hint.textContent=error.message==='Wait'?'Too many attempts. Try again in two minutes.':error.name==='NotAllowedError' ? 'Cancelled. Tap again when you’re ready.'
      : 'Couldn’t sign in. Check your connection and try again.';
  }
};
if (!window.PublicKeyCredential || !navigator.credentials) {
  hint.textContent='Open this page in an up-to-date version of Safari or Chrome to use your passkey.';
} else if (location.pathname==='/join' && !code) rejected();
else if (code) {
  button.textContent='Checking setup code…';
  prepare().catch(e=>{
    if (e.message==='Denied') return rejected();
    hint.textContent='Check your connection, then try again.';
    button.textContent='Retry setup';
    button.disabled=false;
  });
} else button.disabled=false;
