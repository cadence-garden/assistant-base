'use strict';
const {createHash}=require('node:crypto');
const {fingerprint}=require('./project-adapter-contract.cjs');
const {bindMeetingDocument}=require('./meeting-document-adapter.cjs');
const {persistNotes}=require('./meeting-research-runner.cjs');
async function importTranscript({meeting,route,binding,sourceDriver,documentDriver,authorize,timeoutMs=30000}) {
  meeting=structuredClone(meeting);route=structuredClone(route);binding=structuredClone(binding);
  const nonempty=value=>typeof value==='string'&&value.trim().length>0;
  const blocked=reason=>({state:'blocked',verified:false,reason});
  if(!route||!['id','adapterId','location','selector'].every(key=>nonempty(route[key]))||route.format!=='verbatim-text')return blocked('unresolved-or-unsupported-route');
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>300000)return blocked('invalid-source-timeout');
  if(sourceDriver?.apiVersion!==1||sourceDriver.id!==route.adapterId||typeof sourceDriver.readTranscript!=='function')return blocked('source-driver-unavailable');
  if(typeof authorize!=='function'||await authorize({operation:'read-source',meeting:structuredClone(meeting),route:structuredClone(route)})!==true)return blocked('source-read-not-authorized');
  const controller=new AbortController();let timer;let input;
  try {
    input=structuredClone(await Promise.race([
      Promise.resolve().then(()=>sourceDriver.readTranscript({meeting:structuredClone(meeting),route:structuredClone(route),signal:controller.signal})),
      new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('timeout'));},timeoutMs);})
    ]));
  }catch{return blocked('source-read-unavailable');}finally{clearTimeout(timer);}
  if(input?.complete!==true||!input.meeting||!meeting||fingerprint(input.meeting)!==fingerprint(meeting))return blocked('incomplete-or-mismatched-source');
  if(input.state==='waiting'&&input.evidenceRef)return {state:'waiting-source',verified:false,evidenceRef:input.evidenceRef};
  if(input.state!=='ready'||input.kind!=='transcript'||typeof input.content!=='string'||!input.content.trim()
      ||!input.reference||!input.resourceIdentity||!input.revision)return blocked('invalid-or-ambiguous-transcript');
  const source={reference:input.reference,resourceIdentity:input.resourceIdentity,revision:input.revision,
    contentHash:createHash('sha256').update(input.content,'utf8').digest('hex')};
  let bound,current;
  try{
    bound=bindMeetingDocument({meeting,kind:'transcript',binding,driver:documentDriver,authorize,source});
    current=await bound.adapter.read(bound.destination,bound.identity);
  }catch{return blocked('destination-or-existing-transcript-conflict');}
  // Only first import or exact recovery: changed source/human edits are not overwritten.
  if(current&&current.content!==input.content)return blocked('existing-transcript-conflict');
  return persistNotes({...bound,draft:input.content,expectedRevision:current?.revision??null});
}
module.exports={importTranscript};
