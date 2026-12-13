"use strict";
// A caller-supplied ceiling is admission metadata, never action authorization.
const {fingerprint}=require('./project-adapter-contract.cjs');
const text=value=>typeof value==='string'&&value.trim().length>0;
function validateDispatchPolicy(policy,assignment){
 let snapshot;try{snapshot=structuredClone(policy);}catch{return null;}
 if(!snapshot||snapshot.apiVersion!==1||Object.keys(snapshot).some(k=>!['apiVersion','allowedCallers','allowedSites'].includes(k)))return null;
 for(const key of ['allowedCallers','allowedSites']){
  if(!Array.isArray(snapshot[key])||!snapshot[key].every(text)||new Set(snapshot[key]).size!==snapshot[key].length)return null;
 }
 if(!snapshot.allowedCallers.includes(assignment?.caller?.role)||!snapshot.allowedSites.includes(assignment?.site))return null;
 return {digest:fingerprint(snapshot)};
}
module.exports={validateDispatchPolicy};
