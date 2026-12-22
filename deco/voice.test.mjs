import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {voiceRelay} from './web/voice.mjs';

test('speaker consent, competing viewers, order, stale packets and a bounded lease',t=>{
  let now=500000, key=0,live=true;
  t.mock.method(Date,'now',()=>now);
  const a={},b={},relay=voiceRelay(()=>live,()=>String(++key));
  const packet=Buffer.alloc(6400,1);
  function listen(muted=false){
    const res=new EventEmitter();
    res.setHeader=(k,v)=>res[k]=v;
    res.writeHead=code=>res.status=code;
    res.end=body=>res.body=body;
    relay.poll(res,muted);
    return res;
  }
  assert.equal(relay.begin(a),null);
  listen(true);
  assert.equal(relay.status(),'muted');
  assert.equal(relay.begin(b),null);
  const first=listen(),lease=relay.begin(a);
  assert.ok(lease);assert.equal(relay.begin(b),null);
  assert.equal(relay.accept(b,lease.id,0,packet),409);
  assert.equal(relay.accept(a,lease.id,0,packet.subarray(0,3200)),400);
  assert.equal(relay.accept(a,lease.id,0,packet),204);
  assert.equal(first.status,200);assert.equal(first.body,packet);
  now+=400;
  const second=listen();
  relay.accept(a,lease.id,2,packet);
  assert.equal(second['X-Sequence'],'2');
  const pending=listen();
  relay.accept(a,lease.id,1,packet);
  assert.equal(pending.body,undefined);
  relay.stop(b,lease.id);
  assert.equal(relay.status(),'busy');
  live=false;
  assert.equal(relay.accept(a,lease.id,3,packet),409);
  live=true;
  const next=relay.begin(b);
  assert.notEqual(next.id,lease.id);
  now+=5000;
  assert.equal(relay.accept(b,next.id,0,packet),409);
  const bounded=relay.begin(a);
  for(let i=0;i<100;i++){
    listen();assert.equal(relay.accept(a,bounded.id,i,packet),204);now+=200;
  }
  assert.equal(relay.accept(a,bounded.id,100,packet),409);
  const last=listen();
  const finalLease=relay.begin(a);
  last.emit('close');
  assert.equal(relay.accept(a,finalLease.id,0,packet),409);
  assert.equal(relay.status(),'offline');
});
