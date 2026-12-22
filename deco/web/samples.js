// Accumulate the input at its native rate, average down to 16 kHz, and
// transfer a small fixed-size mono packet. No local microphone monitoring.
class Speech extends AudioWorkletProcessor {
  constructor(){
    super();this.live=false;
    this.port.onmessage=e=>{this.live=e.data===true;this.reset()};
    this.reset();
  }
  reset(){
    this.samples=new Int16Array(3200);this.i=this.phase=this.sum=this.n=this.peak=0;
  }
  process(inputs){
    const channel=inputs[0]?.[0];
    if(!this.live||!channel)return true;
    for(const input of channel){
      this.sum+=input;this.n++;this.phase+=16000;
      if(this.phase<sampleRate)continue;
      this.phase-=sampleRate;
      const s=Math.max(-1,Math.min(1,this.sum/this.n));
      this.n=this.sum=0;this.peak=Math.max(this.peak,Math.abs(s));
      this.samples[this.i++]=Math.round(32767*s);
      if(this.i===this.samples.length){
        const buffer=this.samples.buffer;
        this.port.postMessage({buffer,level:this.peak},[buffer]);
        this.samples=new Int16Array(3200);this.i=this.peak=0;
      }
    }
    return true;
  }
}
registerProcessor('deco-speech',Speech);
