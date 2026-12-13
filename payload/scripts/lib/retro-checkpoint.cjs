'use strict';
// Decision record only. Journal persistence keeps its existing single-writer,
// privacy and exact append/readback contract; no path or empty journal is created.
function retroCheckpoint({changed,kind,transferable,mechanism,accepted,duplicateId,entryId,recordingAvailable}){
 const applicable=['flow','role','rule','output','setup'].includes(kind);
 if(!changed||!applicable)return {state:'no-entry',reason:'no-material-requested-behavior-change'};
 if(!transferable)return {state:'no-entry',reason:'project-only-setting-retained-in-scoped-configuration'};
 if(typeof mechanism!=='string'||!mechanism.trim())return {state:'no-entry',reason:'no-concrete-transferable-mechanism'};
 if(!accepted)return {state:'no-entry',reason:'unaccepted-suggestion'};
 if(typeof duplicateId==='string'&&duplicateId.trim())return {state:'no-entry',reason:'already-recorded',relatedEntryId:duplicateId};
 if(typeof entryId==='string'&&entryId.trim())return {state:'recorded',entryId};
 return {state:'recording-pending',reason:recordingAvailable?'append-and-readback-required':'confirmed-journal-binding-or-writer-unavailable'};
}
module.exports={retroCheckpoint};
