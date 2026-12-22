// In-memory, single-speaker relay. Audio expires instead of playing late.
// One short 16 kHz Int16 mono packet is 3,200 samples (200 ms).
export function voiceRelay(valid, token) {
 let speaker=null, lastPoll=0, muted=false, talk=null;
 let queue=[];
 const current=()=>!muted&&Date.now()-lastPoll<11000;
 function end() {talk=null;queue=[];}
 function expire(){
   const now=Date.now();
   if(talk&&(!current()||!valid(talk.session)||now>=talk.until||now-talk.last>(talk.seq<0?3200:1800)))end();
   queue=queue.filter(q=>now-q.at<850);
 }
 function flush(){
   expire();
   if(!speaker||!queue.length||!talk)return;
   const packet=queue.shift(),reply=speaker;
   speaker=null;
   reply(200,packet,talk.id);
 }
 function poll(res,off){
   if(speaker)speaker(204);
   const requested=Date.now();
   lastPoll=requested;muted=off;
   if(off)end();
   const finish=(code,packet,id)=>{
     clearTimeout(limit);
     if(speaker===finish)speaker=null;
     if(res.destroyed||res.writableEnded)return;
     if(packet){
       res.setHeader('X-Voice-ID',id);
       res.setHeader('X-Sequence',String(packet.seq));
       res.setHeader('X-Age',String(Date.now()-packet.at));
       res.setHeader('X-Wait',String(Date.now()-requested));
     }
     res.writeHead(code,{'Content-Type':'application/octet-stream'});res.end(packet?.bytes);
   };
   const limit=setTimeout(()=>finish(204),5400);
   speaker=finish;
   res.once('close',()=>{clearTimeout(limit);if(speaker===finish){speaker=null;lastPoll=0;end()}});
   flush();
 }
 function status(){
   expire();
   return Date.now()-lastPoll>=11000?'offline':muted?'muted':talk?'busy':'ready';
 }
 function begin(session){
   if(!valid(session)||status()!=='ready')return null;
   const now=Date.now();
   talk={session,id:token(),last:now,start:now,until:now+20000,seq:-1};
   return {id:talk.id,limit:20};
 }
 function accept(session,id,seq,bytes){
   expire();
   if(!talk||talk.session!==session||talk.id!==id)return 409;
   const now=Date.now();
   if(!Number.isSafeInteger(seq)||seq<0||seq>=100||bytes.length!==6400)return 400;
   if(seq<=talk.seq)return 204; // late packets never play and never end newer speech
   if(talk.seq<0)talk.start=now-200*seq;
   const lag=now-talk.start-200*seq;
   if(lag< -300||lag>1500){end();return 409}
   talk.seq=seq;talk.last=now;
   queue.push({seq,at:now,bytes});
   if(queue.length>4)queue.shift();
   flush();return 204;
 }
 function stop(session,id){
   if(talk?.session===session&&(!id||id===talk.id))end();
 }
 return {poll,status,begin,accept,stop,expire};
}
