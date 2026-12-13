'use strict';
const {fingerprint} = require('./project-adapter-contract.cjs');
const {createHash} = require('node:crypto');
const contentHash = content => createHash('sha256').update(content, 'utf8').digest('hex');
const text = v => typeof v === 'string' && v.trim().length > 0;
const same = (a,b) => fingerprint(a) === fingerprint(b);
const kinds = ['preparation', 'transcript', 'notes'];
function meetingDocumentIdentity({project, context, occurrence}, kind) {
  if (![project,context,occurrence].every(text) || !kinds.includes(kind)) throw new Error('Explicit meeting identity and document kind required');
  return `meeting:${fingerprint([project,context,occurrence])}:${kind}`;
}
// Returns the exact persistence interface already consumed by persistNotes.
// Drivers are trusted project code, resolved by the caller, never imported from source content.
function bindMeetingDocument({meeting, kind, binding, driver, authorize, source = null}) {
  meeting = structuredClone(meeting); binding = structuredClone(binding); source = structuredClone(source);
  const identity = meetingDocumentIdentity(meeting,kind);
  if (binding?.apiVersion !== 1 || !text(binding.destination) || !text(binding.policyRef)
      || !text(binding.adapterId) || !['backlog','documents'].includes(binding.representation))
    throw new Error('Unresolved document binding');
  if (driver?.apiVersion !== 1 || driver.id !== binding.adapterId || typeof driver.read !== 'function')
    throw new Error('Incompatible document adapter');
  if (binding.representation === 'backlog' && (!text(binding.docTypeBinding) || !Array.isArray(binding.labels)))
    throw new Error('Backlog documents require an admitted Doc type and label mapping');
  if (kind === 'transcript' && (!text(source?.reference) || !text(source?.revision) || !text(source?.resourceIdentity) || !/^[a-f0-9]{64}$/.test(source?.contentHash || '')))
    throw new Error('Transcript import requires source provenance');
  const destination = binding.destination;
  const parentIdentity = kind === 'preparation' ? null : meetingDocumentIdentity(meeting,'preparation');
  const descriptor = {identity, meeting:{...meeting}, kind, parentIdentity};
  const requireCapability = capability => {
    if (!driver.capabilities?.includes(capability)) throw new Error(`Unavailable document capability: ${capability}`);
  };
  const permit = async operation => {
    if (typeof authorize !== 'function' || await authorize({operation, destination, identity,
      parentIdentity, policyRef:binding.policyRef, source:structuredClone(source)}) !== true) throw new Error('Document operation not authorized');
  };
  const validate = (record, expected) => {
    if (record === null) return null; // Only a successful, complete driver lookup may return null.
    if (!record || !same(record.descriptor,expected) || record.destination !== destination
        || !text(record.reference) || !text(record.resourceIdentity) || !text(record.revision) || typeof record.content !== 'string')
      throw new Error('Invalid document record or relationship');
    return record;
  };
  const read = async (dest, id) => {
    if (dest !== destination || id !== identity) throw new Error('Document scope mismatch');
    requireCapability('read'); await permit('read');
    const record = validate(structuredClone(await driver.read({destination,identity})),descriptor);
    if (record && kind === 'transcript' && (record.reference === source.reference || record.resourceIdentity === source.resourceIdentity))
      throw new Error('Transcript destination aliases its source');
    if (record && kind === 'transcript' && contentHash(record.content) !== source.contentHash)
      throw new Error('Transcript content hash mismatch');
    if (record && kind === 'transcript' && !same(record.source,source))
      throw new Error('Transcript source changed; resolve a revision-preserving import before saving');
    return record ? {...record,identity} : null;
  };
  const compareAndSave = async request => {
    if (request.destination !== destination || request.identity !== identity || typeof request.content !== 'string'
        || !(request.expectedRevision === null || text(request.expectedRevision))) throw new Error('Invalid document save');
    if (kind === 'transcript' && contentHash(request.content) !== source.contentHash)
      throw new Error('Transcript content hash mismatch');
    // Preflight through the same validated lookup; CAS still handles concurrent changes.
    await read(destination, identity);
    requireCapability('compareAndSave'); requireCapability('relationships'); await permit('save');
    if (typeof driver.compareAndSave !== 'function') throw new Error('Missing compare-and-save driver');
    if (parentIdentity) {
      // Children never invent a parent when Prepare has not produced one.
      requireCapability('read'); await permit('read-parent');
      const parent = structuredClone(await driver.read({destination,identity:parentIdentity}));
      if (!validate(parent,{...descriptor,identity:parentIdentity,kind:'preparation',parentIdentity:null}))
        throw new Error('Preparation document missing');
    }
    // Driver must enforce atomic revision checks or a verified shared lock, and
    // save/read back the relationship plus configured tracker metadata as one logical result.
    return driver.compareAndSave({...request,descriptor:structuredClone(descriptor),source:structuredClone(source), binding:structuredClone(binding),
      requestId:fingerprint([destination,identity,request.expectedRevision,request.content,source])});
  };
  return {identity,destination,adapter:{read,compareAndSave}};
}
module.exports = {apiVersion:1, meetingDocumentIdentity, bindMeetingDocument};
