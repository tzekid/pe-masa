import AppKit
import AVFoundation
import Foundation

// Output only. The dedicated speaker credential cannot open the camera.
let format=AVAudioFormat(standardFormatWithSampleRate:16000,channels:1)!
func speechBuffer(_ bytes:Data) -> AVAudioPCMBuffer? {
    guard bytes.count==6400,let b=AVAudioPCMBuffer(pcmFormat:format,frameCapacity:3200),let channel=b.floatChannelData?[0] else{return nil}
    b.frameLength=3200
    bytes.withUnsafeBytes { (p:UnsafeRawBufferPointer) in
        for i in 0..<3200 {
            let raw=Int16(littleEndian:p.loadUnaligned(fromByteOffset:i*2,as:Int16.self))
            let ramp=Float(min(32,i,3199-i))/32
            channel[i]=Float(raw)/32768 * 0.63 * ramp
        }
    }
    return b
}

final class Speaker: NSObject, NSApplicationDelegate, URLSessionTaskDelegate, @unchecked Sendable {
    private let item=NSStatusBar.system.statusItem(withLength:NSStatusItem.squareLength)
    private let toggle=NSMenuItem()
    private let state=NSMenuItem(title:"Connecting",action:nil,keyEquivalent:"")
    private let defaults=UserDefaults(suiteName:"app.pemasa.speaker")!
    private let folder=FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/Household Speaker")
    private var muted=false
    private var key=""
    private var task: URLSessionDataTask?
    private var engine:AVAudioEngine?
    private var player:AVAudioPlayerNode?
    private var pollID=0,seq = -1
    private var session=""
    private var timeout:Timer?
    private var retry=1.0
    private var queued=0
    private lazy var client:URLSession={
        let c=URLSessionConfiguration.ephemeral
        c.urlCache=nil;c.httpCookieStorage=nil;c.urlCredentialStorage=nil
        c.timeoutIntervalForRequest=10;c.timeoutIntervalForResource=12
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration:c,delegate:self,delegateQueue:.main)
    }()
    func applicationDidFinishLaunching(_ note:Notification){
        key=(try? String(contentsOf:folder.appendingPathComponent("speaker"),encoding:.utf8))?.trimmingCharacters(in:.whitespacesAndNewlines) ?? ""
        guard key.count==64 else{NSApp.terminate(nil);return}
        let menu=NSMenu()
        menu.addItem(withTitle:"Household speaker",action:nil,keyEquivalent:"")
        menu.addItem(state);menu.addItem(.separator())
        toggle.target=self;toggle.action=#selector(changeMute);menu.addItem(toggle)
        menu.addItem(withTitle:"Quit Household Speaker",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"")
        item.menu=menu
        muted=defaults.bool(forKey:"mute")
        status("Connecting…");poll()
    }
    func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,completionHandler:@escaping(URLRequest?)->Void){completionHandler(nil)}
    private func status(_ text:String){
        let symbol=muted ? "speaker.slash" : player != nil ? "speaker.wave.3.fill":"speaker.wave.1"
        item.button?.image=NSImage(systemSymbolName:symbol,accessibilityDescription:"Household speaker")
        item.button?.toolTip="Household speaker · "+text
        state.title=text;toggle.title=muted ? "Unmute Camera":"Mute Camera"
    }
    @objc func changeMute(){
        muted.toggle();defaults.set(muted,forKey:"mute")
        pollID+=1;task?.cancel();stop();poll()
    }
    private func stop(){
        timeout?.invalidate();timeout=nil
        player?.stop();engine?.stop();engine=nil;player=nil;queued=0
        status(muted ? "Muted":"Ready for talk")
    }
    private func play(_ data:Data,id:String,number:Int){
        guard !muted,let buffer=speechBuffer(data) else{return}
        if id != session{stop();session=id;seq = -1}
        guard number>seq else{return}
        seq=number
        if queued>=4{stop()}
        if engine==nil {
            let a=AVAudioEngine(),p=AVAudioPlayerNode()
            a.attach(p)
            guard a.outputNode.outputFormat(forBus:0).channelCount>0 else{status("Check audio output");return}
            do {
                try a.connectNode(p,to:a.mainMixerNode,format:format)
                try a.start()
                try p.playAudio()
            } catch {a.stop();status("Check audio output");return}
            engine=a;player=p
        }
        queued+=1
        player?.scheduleBuffer(buffer,completionCallbackType:.dataPlayedBack){ [weak self,weak node=player] _ in
            DispatchQueue.main.async{if let s=self,let n=node,s.player===n{s.queued=max(0,s.queued-1)}}
        }
        status("Playing live voice")
        timeout?.invalidate()
        timeout=Timer.scheduledTimer(withTimeInterval:1.15,repeats:false){[weak self] _ in self?.stop()}
    }
    private func poll(){
        pollID+=1
        let n=pollID, sent=ProcessInfo.processInfo.systemUptime
        guard let address=try? String(contentsOf:folder.appendingPathComponent("origin"),encoding:.utf8)
                    .trimmingCharacters(in:.whitespacesAndNewlines),
              let base=URL(string:address), base.scheme=="https", base.host != nil,
              base.user==nil, base.password==nil, base.query==nil, base.fragment==nil,
              base.path=="" || base.path=="/" else { status("Check the origin file"); return }
        var req=URLRequest(url:base.appendingPathComponent("speaker"))
        req.httpMethod="POST"
        req.setValue("Bearer "+key,forHTTPHeaderField:"Authorization")
        req.setValue(muted ? "1":"0",forHTTPHeaderField:"X-Muted")
        req.httpBody=Data()
        task=client.dataTask(with:req){data,resp,error in
            DispatchQueue.main.async{
                guard n==self.pollID else{return}
                guard error==nil,let r=resp as? HTTPURLResponse,[200,204].contains(r.statusCode) else{
                    self.stop();self.status("Offline")
                    DispatchQueue.main.asyncAfter(deadline:.now()+self.retry){if self.pollID==n{self.poll()}}
                    self.retry=min(20,self.retry*2);return
                }
                self.retry=1
                if r.statusCode==200,let bytes=data,let id=r.value(forHTTPHeaderField:"X-Voice-ID"),let seq=Int(r.value(forHTTPHeaderField:"X-Sequence") ?? ""),let age=Int(r.value(forHTTPHeaderField:"X-Age") ?? ""),let wait=Int(r.value(forHTTPHeaderField:"X-Wait") ?? ""),age>=0,age<950,
                   ProcessInfo.processInfo.systemUptime-sent+Double(age-wait)/1000<1.5{
                    self.play(bytes,id:id,number:seq)
                }else if self.player==nil{self.status(self.muted ? "Muted":"Ready for talk")}
                self.poll()
            }
        }
        task?.resume()
    }
}

if CommandLine.arguments.contains("--verify"){
    var samples=[Int16](repeating:16384,count:3200)
    samples[1600] = -16384
    let bytes=samples.withUnsafeBytes{Data($0)}
    guard let b=speechBuffer(bytes),let a=b.floatChannelData?[0],a[0]==0,a[3199]==0,a[120]>0.31,a[1600]<(-0.31),speechBuffer(Data())==nil else{exit(1)}
    // Render through the real mixer and resampler without addressing any physical output.
    let engine=AVAudioEngine(), test=AVAudioPlayerNode()
    let stereo=AVAudioFormat(standardFormatWithSampleRate:48000,channels:2)!
    let result=AVAudioPCMBuffer(pcmFormat:stereo,frameCapacity:2048)!
    engine.attach(test)
    try engine.enableManualRenderingMode(.offline,format:stereo,maximumFrameCount:2048)
    try engine.connectNode(test,to:engine.mainMixerNode,format:format)
    try engine.start();try test.playAudio()
    test.scheduleBuffer(b,completionHandler:nil)
    var peak:Float=0
    for _ in 0..<4{
        if try engine.renderOffline(2048,to:result) == .success{
            for i in 0..<Int(result.frameLength){peak=max(peak,abs(result.floatChannelData![0][i]))}
        }
    }
    test.stop();engine.stop()
    guard peak>0.01 && peak<1 else{exit(1)}
    print("16 kHz PCM, ramps, length checks and 48 kHz stereo offline output verified.")
    exit(0)
}
let app=NSApplication.shared
let delegate=Speaker()
app.delegate=delegate
app.setActivationPolicy(.accessory)
app.run()
