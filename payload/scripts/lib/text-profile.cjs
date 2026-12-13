'use strict';
const text=v=>typeof v==='string'&&v.length>0;
function safeReference(reference){
 try{const u=new URL(reference),sensitive=k=>/token|secret|signature|password|api.?key|authorization|^(?:code|jwt|session)$/i.test(k);return u.protocol==='https:'&&!u.username&&!u.password&&![...u.searchParams.keys(),...new URLSearchParams(u.hash.slice(1)).keys()].some(sensitive);}catch{return false;}
}
// Produces non-destructive annotations over original runs. Rendering belongs to
// the selected capable provider; existing links, chips and headings remain intact.
function planTextAnnotations({runs,lexicon=[],references=[],profile}){
 if(profile?.confirmed!==true)return {state:'not-selected',runs:structuredClone(runs),annotations:[],gaps:[]};
 if(!Array.isArray(runs)||!runs.every(r=>text(r.id)&&typeof r.text==='string'))throw Error('Stable original text runs required');
 const annotations=[],gaps=[];
 for(const run of runs){
  if(run.link||run.chip||run.kind==='heading')continue;
  const candidates=[];
  for(const term of lexicon){
   if(!text(term.phrase)||!text(term.label)||term.confirmed!==true||term.accessibilityVerified!==true||!text(term.evidenceRef)){gaps.push({kind:'unverified-lexicon-entry'});continue;}
   candidates.push({phrase:term.phrase,kind:'style',value:structuredClone(term.style||{}),label:term.label});
  }
  for(const ref of references){
   if(!text(ref.phrase)||ref.verified!==true||ref.shareableAtDestination!==true||ref.private===true||!safeReference(ref.url)){gaps.push({kind:'unverified-or-private-reference'});continue;}
   candidates.push({phrase:ref.phrase,kind:'link',value:ref.url});
  }
  const occurrences=[];
  for(const c of candidates){let start=0;while((start=run.text.indexOf(c.phrase,start))!==-1){const end=start+c.phrase.length;const left=run.text[start-1],right=run.text[end];const word=x=>x&&/[\p{L}\p{N}_]/u.test(x);if(!(word(c.phrase[0])&&word(left))&&!(word(c.phrase.at(-1))&&word(right)))occurrences.push({...c,start,end,runId:run.id});start=end;}}
  for(const c of occurrences){
   if(occurrences.some(o=>o!==c&&o.kind===c.kind&&o.start<c.end&&c.start<o.end)){gaps.push({kind:'ambiguous-match',runId:run.id,start:c.start,end:c.end});continue;}
   annotations.push(c);
  }
 }
 return {state:'planned',runs:structuredClone(runs),annotations,gaps};
}
function formatSummary(sentences,profile){
 if(!Array.isArray(sentences)||!sentences.every(s=>typeof s==='string'))throw Error('Explicit summary sentences required');
 const selected=profile?.confirmed===true;
 const result=sentences.map(s=>selected&&profile.capitalizeAfterLabel===true?s.replace(/^([^:\n]+:\s+)(\p{L})/u,(_,prefix,letter)=>prefix+letter.toLocaleUpperCase(profile.locale)):s);
 return result.join(selected&&profile.oneSentencePerLine===true?'\n':' ');
}
module.exports={safeReference,planTextAnnotations,formatSummary};
