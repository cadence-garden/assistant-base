'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const inside=(root,p)=>p===root||p.startsWith(root+path.sep);
const forbidden=new Set(['node_modules','site-packages','.venv','.pnpm','.npm','.cache','.yarn','.git','.tmp']);
const START='<!-- cadence:project-layer:start -->',END='<!-- cadence:project-layer:end -->';
function safe(root,relative){
 if(fs.lstatSync(root).isSymbolicLink()||fs.realpathSync(root)!==root)throw Error('Linked consumer root');
 if(typeof relative!=='string'||!relative||path.isAbsolute(relative)||/[:\\]/.test(relative)||relative.split('/').some(p=>!p||p==='.'||p==='..'||forbidden.has(p.toLowerCase())))throw Error('Unsafe retirement path');
 const target=path.resolve(root,relative);if(!inside(root,target))throw Error('Retirement escapes consumer');
 let current=root;for(const segment of relative.split('/')){current=path.join(current,segment);try{const s=fs.lstatSync(current);if(s.isSymbolicLink()||s.isFile()&&s.nlink!==1)throw Error('Linked retirement target');}catch(e){if(e.code!=='ENOENT')throw e;}}
 return target;
}
function stamp(file){const s=fs.lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1)throw Error('Expected single owned regular file');return {dev:s.dev,ino:s.ino,size:s.size,sha256:digest(fs.readFileSync(file))};}
function protectedPath(rel){return ['AGENTS.md','CLAUDE.md','README.md'].includes(rel)||/(?:^|\/)(?:settings(?:\.[^/]*)?|shared-conduct\.md|project-knowledge|knowledge|records|runs|journals|bindings)(?:\/|$)/i.test(rel)||rel.startsWith('.cadence/')&&rel!=='.cadence/project-resolution.md'&&!rel.endsWith('/README.md');}
function alwaysProtected(rel){return ['AGENTS.md','CLAUDE.md','README.md'].includes(rel)||/(?:^|\/)(?:project-knowledge|knowledge|bindings|records|history|runs|credentials|secrets)(?:\.[^/]*)?(?:\/|$)/i.test(rel)||/(?:^|\/)(?:\.npmrc|\.env(?:\.[^/]*)?|auth\.json|id_rsa|id_ed25519)(?:\/|$)/i.test(rel);}
function providerRoot(root,owner){
 if(fs.lstatSync(root).isSymbolicLink()||fs.realpathSync(root)!==root)throw Error('Linked consumer root');
 let current=root;for(const part of ['node_modules',...owner.split('/')]){current=path.join(current,part);const stat=fs.lstatSync(current);if(stat.isSymbolicLink()||!stat.isDirectory())throw Error('Linked legacy generator package');}
 return current;
}
function providers(root, descriptors){
 if(!Array.isArray(descriptors))throw Error('Explicit legacy generator descriptors required');
 const outputs=new Map(),preimages=[],normalized=[];
 for(const descriptor of descriptors){
  if(!descriptor||Object.keys(descriptor).some(k=>!['owner','version','module','exportName'].includes(k))||!/^@[a-z0-9-]+\/[a-z0-9-]+$/.test(descriptor.owner)||!/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/.test(descriptor.version)||typeof descriptor.module!=='string'||!descriptor.module.endsWith('.cjs')||!/^[a-zA-Z_$][\w$]*$/.test(descriptor.exportName)||['constructor','__proto__','prototype'].includes(descriptor.exportName))throw Error('Invalid legacy generator descriptor');
  const item={owner:descriptor.owner,version:descriptor.version,module:descriptor.module,exportName:descriptor.exportName};
  if(normalized.some(p=>p.owner===item.owner&&p.module===item.module&&p.exportName===item.exportName))throw Error('Duplicate legacy generator identity');
  const packageRoot=providerRoot(root,item.owner);
  // The explicit provider authority is installed at this consumer, never resolved
  // from a parent workspace or a caller-supplied callback.
  const packageFile=safe(packageRoot,'package.json'),moduleFile=safe(packageRoot,item.module),metadata=JSON.parse(fs.readFileSync(packageFile,'utf8'));
  if(metadata.name!==item.owner||metadata.version!==item.version)throw Error('Legacy generator package identity mismatch');
  const registration=metadata.cadence?.retirementProvider;
  if(registration&&(registration.module!==item.module||registration.exportName!==item.exportName))throw Error('Legacy generator registration mismatch');
  const evidence={owner:item.owner,packageFile,moduleFile,package:stamp(packageFile),module:stamp(moduleFile)};
  // Re-evaluate selected producer code rather than reuse stale require output.
  for(const key of Object.keys(require.cache))if(inside(packageRoot,key))delete require.cache[key];
  const loaded=require(moduleFile);
  if(!Object.hasOwn(loaded,item.exportName)||typeof loaded[item.exportName]!=='function')throw Error('Unknown legacy generator export');
  const generated=loaded[item.exportName]({consumer:root});
  if(!generated||typeof generated.then==='function'||!Array.isArray(generated.outputs))throw Error('Legacy generator must synchronously reconstruct outputs');
  for(const output of generated.outputs){
   if(!output||Object.keys(output).some(k=>!['path','bytes','kind'].includes(k))||typeof output.path!=='string'||!(typeof output.bytes==='string'||Buffer.isBuffer(output.bytes)))throw Error('Invalid legacy generator output');
   const kind=output.kind??'skill-entry';
   if(!['skill-entry','configuration-scaffold','resolution-route','conduct-route','plan-template','journal-template','bookkeeping'].includes(kind))throw Error('Unknown legacy generator output kind');
   // Unsafe outputs are still represented in the plan and block all apply.
   const bytes=Buffer.from(output.bytes),previous=outputs.get(output.path);
   if(previous)previous.conflict=true;
   else outputs.set(output.path,{bytes,owner:item.owner,kind});
  }
  if(JSON.stringify(stamp(packageFile))!==JSON.stringify(evidence.package)||JSON.stringify(stamp(moduleFile))!==JSON.stringify(evidence.module))throw Error('Legacy generator changed during reconstruction');
  normalized.push(item);preimages.push(evidence);
 }
 return {outputs,preimages,normalized};
}
function providerPath(rel,kind){
 if(kind==='skill-entry')return /^skills\/[a-z0-9]+(?:-[a-z0-9]+)*\/SKILL\.md$/.test(rel)||/^\.(?:agents|claude)\/skills\/[a-z0-9]+(?:-[a-z0-9]+)*\/SKILL\.md$/.test(rel);
 if(kind==='bookkeeping')return ['.cadence/project-layer.json','.cadence/bootstrap.json'].includes(rel);
 if(['.cadence/project-layer.json','.cadence/bootstrap.json'].includes(rel))return false;
 if(kind==='configuration-scaffold')return /^\.cadence\/.+\.(?:json|ya?ml|toml)$/.test(rel)||/^\.(?:claude|codex)\/(?:settings(?:\.local)?\.json|config\.toml)$/.test(rel);
 if(['resolution-route','conduct-route'].includes(kind))return /^\.cadence\/.+\.md$/.test(rel);
 if(['plan-template','journal-template'].includes(kind))return /^(?:\.cadence\/|docs\/|(?:WORKPLAN|WORK-PLAN|AGENTIC-RETRO)\.md$)/i.test(rel)&&/\.(?:md|json|ya?ml)$/.test(rel);
 return false;
}
function historicalPath(root,absolute,directory=false){
 if(typeof absolute!=='string'||!path.isAbsolute(absolute)||!inside(root,path.resolve(absolute))||path.resolve(absolute)===root)throw Error('Historical source must be an absolute path inside consumer');
 const target=path.resolve(absolute),ancestors=[];let current=root;
 if(fs.lstatSync(root).isSymbolicLink()||fs.realpathSync(root)!==root)throw Error('Linked historical consumer');
 const parts=path.relative(root,target).split(path.sep);
 for(const [index,part] of parts.entries()){
  current=path.join(current,part);const s=fs.lstatSync(current);
  if(s.isSymbolicLink()||index<parts.length-1&&!s.isDirectory()||index===parts.length-1&&directory&&!s.isDirectory())throw Error('Linked or invalid historical source ancestor');
  if(s.isDirectory())ancestors.push({path:current,dev:s.dev,ino:s.ino});
 }
 return {target,ancestors};
}
function historicalSources(root,descriptors){
 if(!Array.isArray(descriptors))throw Error('Explicit historical package descriptors required');
 const normalized=[],preimages=[],sources=[];
 for(const descriptor of descriptors){
  if(!descriptor||Object.keys(descriptor).some(k=>!['owner','version','directory','archive','integrity'].includes(k))||!/^@[a-z0-9-]+\/[a-z0-9-]+$/.test(descriptor.owner)||!/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/.test(descriptor.version)||!/^sha512-[A-Za-z0-9+/]{86}==$/.test(descriptor.integrity))throw Error('Invalid historical package descriptor');
  const directory=historicalPath(root,descriptor.directory,true),archive=historicalPath(root,descriptor.archive);
  const item={owner:descriptor.owner,version:descriptor.version,directory:directory.target,archive:archive.target,integrity:descriptor.integrity};
  if(normalized.some(p=>p.owner===item.owner&&p.version===item.version))throw Error('Ambiguous historical package identity');
  const archiveStamp=stamp(item.archive),archiveBytes=fs.readFileSync(item.archive);
  if('sha512-'+crypto.createHash('sha512').update(archiveBytes).digest('base64')!==item.integrity)throw Error('Historical archive integrity mismatch');
  // Pass the archive as ./name from its own folder: GNU tar reads a drive-letter path (C:/...) as host:file.
  const tarArchive=(mode,...members)=>execFileSync('tar',[mode,'./'+path.basename(item.archive),...members],{cwd:path.dirname(item.archive),maxBuffer:32*1024*1024});
  const fromArchive=relative=>tarArchive('-xOf','package/'+relative);
  const packageFile=safe(item.directory,'package.json'),manifestFile=safe(item.directory,'package-manifest.json');
  const packageBytes=fs.readFileSync(packageFile),manifestBytes=fs.readFileSync(manifestFile);
  if(!packageBytes.equals(fromArchive('package.json'))||!manifestBytes.equals(fromArchive('package-manifest.json')))throw Error('Historical metadata differs from archive');
  const metadata=JSON.parse(packageBytes),manifest=JSON.parse(manifestBytes);
  if(metadata.name!==item.owner||metadata.version!==item.version)throw Error('Historical owner or version mismatch');
  // Use the current passive data loader, never the historical package index.
  const api=require('./resources.cjs').createPackage({directory:item.directory});
  const payload=[];
  for(const file of manifest.files){
   const absolute=api.resource(file.path,item.owner),evidence=stamp(absolute),bytes=fs.readFileSync(absolute);
   if(evidence.sha256!==file.sha256||!bytes.equals(fromArchive('payload/'+file.path)))throw Error('Historical payload differs from archive');
   payload.push({path:file.path,preimage:evidence});
  }
  if(!api.verify().valid)throw Error('Historical payload integrity mismatch');
  const listing=tarArchive('-tf').toString('utf8').split(/\r?\n/).filter(p=>p.startsWith('package/payload/')&&!p.endsWith('/')).map(p=>p.slice('package/payload/'.length)).sort();
  if(JSON.stringify(listing)!==JSON.stringify(manifest.files.map(f=>f.path).sort()))throw Error('Historical archive payload inventory mismatch');
  const evidence={owner:item.owner,version:item.version,archive:archiveStamp,package:stamp(packageFile),manifest:stamp(manifestFile),ancestors:[...directory.ancestors,...archive.ancestors],payload};
  if(JSON.stringify(stamp(item.archive))!==JSON.stringify(archiveStamp))throw Error('Historical archive drift');
  normalized.push(item);preimages.push(evidence);sources.push({descriptor:item,api,manifest});
 }
 return {normalized,preimages,sources};
}
function currentData(root,declared){
 if(!declared||!['@cadence-garden/assistant-base','@cadence-garden/agentic-scrum'].includes(declared.name)||!/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/.test(declared.version))throw Error('Unknown legacy source identity');
 const directory=providerRoot(root,declared.name),packageFile=safe(directory,'package.json'),manifestFile=safe(directory,'package-manifest.json'),metadata=JSON.parse(fs.readFileSync(packageFile,'utf8')),manifest=JSON.parse(fs.readFileSync(manifestFile,'utf8'));
 if(metadata.name!==declared.name||metadata.version!==declared.version)throw Error('Legacy source version mismatch');
 const api=require('./resources.cjs').createPackage({directory});if(!api.verify().valid)throw Error('Legacy source payload mismatch');
 return {api,manifest,metadata,directory,packageFile,manifestFile};
}
function reconstruction(root,rel,meta,inventory,historical=[]){
 const packageName=meta.owner||inventory.packages?.[0]?.name;
 if(!['@cadence-garden/assistant-base','@cadence-garden/agentic-scrum'].includes(packageName))return null;
 const declared=inventory.packages?.find(p=>p.name===packageName);
 if(!declared)return null;
 if(meta.ownership==='project'||typeof meta.sourceHash!=='string'||!/^[a-f0-9]{64}$/.test(meta.sourceHash)||typeof meta.generatedHash!=='string')return null;
 let api,source,sourcePath,old,sourceManifest;
 try{
  if(historical.some(h=>inventory.packages.some(p=>p.name===h.descriptor.owner&&p.version===h.descriptor.version)&&(!meta.owner||h.descriptor.owner===meta.owner)&&h.manifest.files.some(f=>f.path===meta.base&&f.sha256===meta.sourceHash)))throw Error('Prefer admitted original artifact');
  const matches=[];
  for(const pkg of inventory.packages){if(meta.owner&&pkg.name!==meta.owner)continue;try{const data=currentData(root,pkg);if(data.manifest.files.some(f=>f.path===meta.base&&f.sha256===meta.sourceHash))matches.push(data);}catch{}}
  if(matches.length!==1)throw Error('Stale installed source');
  const data=matches[0];api=data.api;sourceManifest=data.manifest;sourcePath=api.resource(meta.base,data.metadata.name);source=fs.readFileSync(sourcePath);if(digest(source)!==meta.sourceHash)throw Error('Stale installed source');
 }catch{
  const matches=historical.filter(h=>inventory.packages.some(p=>p.name===h.descriptor.owner&&p.version===h.descriptor.version)&&(!meta.owner||h.descriptor.owner===meta.owner)&&h.manifest.files.some(f=>f.path===meta.base&&f.sha256===meta.sourceHash));
  if(matches.length!==1)return null;
  old=matches[0];api=old.api;sourceManifest=old.manifest;source=fs.readFileSync(api.resource(meta.base,old.descriptor.owner));
  sourcePath=path.join(root,'node_modules',...old.descriptor.owner.split('/'),'payload',...meta.base.split('/'));
 }
 const text=source.toString('utf8');
 const link=(from,to)=>path.relative(path.dirname(path.join(root,from)),to).split(path.sep).join('/');
 const front=text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)?.[0];
 let body,header='';
 const native=rel.match(/^(\.agents|\.claude)\/skills\/([a-z0-9-]+)\/SKILL\.md$/);
 if(native){
  const name=native[2],capabilities=sourceManifest.capabilities||[];
  const legacyPublic=(/^skills\/flows\/[^/]+\/SKILL\.md$/.test(meta.base)||/\|\s*`?level`?\s*\|\s*L2\s*\|/.test(text))&&/\|\s*`?status`?\s*\|\s*active\s*\|/i.test(text)&&text.match(/^name:\s*([^\s]+)\s*$/m)?.[1]===name;
  if(!capabilities.some(c=>c.id===name&&c.entry===meta.base&&c.public!==false&&c.status==='active')&&!legacyPublic&&!(name==='plant-debug'&&meta.base==='skills/bootstrap/plant-debug/SKILL.md'))return null;
  if(meta.kind!==(native[1]==='.agents'?'public-skill':'runtime-skill'))return null;
  header=(front||`---\nname: ${name}\ndescription: Run ${name} with the current project context.\n---\n`)+'\n';
  body=native[1]==='.agents'?`# Project skill: ${name}\n\nRead [project entry](${link(rel,path.join(root,'AGENTS.md'))}), then the [project skill](${link(rel,path.join(root,meta.base))}). Resolve its acting role and nested calls through the project's inventory. Check current requirements before dependent actions; file presence does not enable a role.`:`# Project skill: ${name}\n\nUse the [project skill entry](${link(rel,path.join(root,'.agents/skills/'+name+'/SKILL.md'))}); retain its project additions and Project-first resolution.`;
  if(name==='plant-debug'&&native[1]==='.agents')body=`# Project bootstrap with diagnostics\n\nRead [project resolution](${link(rel,path.join(root,'.cadence/project-resolution.md'))}), then run the consumer's [plant](../plant/SKILL.md). Load the [project debug wrapper](${link(rel,path.join(root,meta.base))}) for its friction protocol only. Do not dispatch to the installed legacy bootstrap.`;
 }else if(rel==='.cadence/project-resolution.md'&&meta.kind==='resolution'&&meta.base==='terraforming/project-layer.md'){
  const baseLink='[resolution contract]('+link(rel,sourcePath)+')';if(meta.baseLink!==baseLink)return null;
  body='# Project resolution\n\nThis consumer workspace owns the project layer. Load the installed '+baseLink+' before using behavioral entries. Resolve their payload-relative identities through [the local inventory](project-layer.json), then load Plant base and project additions in that order. Internal calls and delegated roles use project entries too. Native profiles and effective compute require separate configuration and verification.\n';
 }else{
  if(rel!==meta.base||!(['AGENTS.md','CLAUDE.md','README.md'].includes(rel)||['agents-library/','skills/','instructions/','docs/process/'].some(p=>rel.startsWith(p))||rel.startsWith('.cadence/')&&rel.endsWith('/README.md'))||!rel.endsWith('.md')||rel.includes('/templates/')||/(?:\.template|\.example)\.md$/.test(rel))return null;
  const kind=rel.startsWith('instructions/')?'rule':rel.endsWith('/SKILL.md')?'skill':rel.startsWith('agents-library/')?'agent-or-role-reference':'reference';
  if(meta.kind!==kind||meta.baseLink!=='[Plant implementation]('+link(rel,sourcePath)+')')return null;
  header=front?front+'\n':'';
  body=`# Project layer: ${rel}\n\nThis file is the current consumer workspace's project layer for this ${kind}; its base is not a second agent or a separate project.\n\n- Identity: \`${rel}\`\n- Base: [Plant implementation](${link(rel,sourcePath)})\n- Resolution: [Project-first contract](${link(rel,path.join(root,'.cadence/project-resolution.md'))})\n- Base revision: \`${meta.sourceHash}\`\n\nLoad the base once, then apply this file's project additions. Resolve nested behavioral references through the local inventory, including role dispatch. Preserve existing authored content; runtime readiness is verified separately.`;
 }
 const block=START+'\n'+body.trim()+'\n'+END;
 if(digest(block)!==meta.generatedHash)return null;
 return Buffer.from(header+block+'\n\n## Project additions\n\n');
}
function normalizationEvidence(bytes,expected,preimage){
 const startToken=Buffer.from(START),endToken=Buffer.from(END),start=bytes.indexOf(startToken),last=bytes.indexOf(endToken);
 if(start<0||last<=start||bytes.indexOf(startToken,start+startToken.length)!==-1||bytes.indexOf(endToken,last+endToken.length)!==-1)return null;
 const end=last+endToken.length,block=bytes.subarray(start,end),expectedStart=expected.indexOf(startToken),expectedEnd=expected.indexOf(endToken)+endToken.length;
 if(!block.equals(expected.subarray(expectedStart,expectedEnd)))return null;
 const normalized=Buffer.concat([bytes.subarray(0,start),bytes.subarray(end)]);
 return {preimage,start,end,blockSha256:digest(block),newSha256:digest(normalized)};
}
function withoutSpans(bytes,spans){let cursor=0;const parts=[];for(const span of spans){if(span.start<cursor||span.end<span.start||span.end>bytes.length)throw Error('Invalid normalization spans');parts.push(bytes.subarray(cursor,span.start));cursor=span.end;}parts.push(bytes.subarray(cursor));return Buffer.concat(parts);}
function conductSections(actual,source,preimage){
 const text=source.toString('utf8'),headers=[...text.matchAll(/^## Project additions\r?\n(?:\r?\n)?/gm)];
 if(headers.length!==1)return {gaps:[{reason:'ambiguous-source-additions-header'}]};
 const header=headers[0],headerEnd=Buffer.byteLength(text.slice(0,header.index+header[0].length));
 if(!actual.subarray(0,headerEnd).equals(source.subarray(0,headerEnd)))return {gaps:[{reason:'edited-leading-generation-or-header'}]};
 const headings=[...text.matchAll(/^## [^\r\n]+\r?\n/gm)].filter(h=>h.index>=header.index+header[0].length);
 if(!headings.length||! /^(?:\r?\n)*$/.test(text.slice(header.index+header[0].length,headings[0].index)))return {gaps:[{reason:'unsupported-source-additions-slot'}]};
 const spans=headerEnd?[{start:0,end:headerEnd,sourceStart:0,sourceEnd:headerEnd,sha256:digest(source.subarray(0,headerEnd))}]:[],gaps=[];let previous=headerEnd;
 for(let index=0;index<headings.length;index++){
  const first=Buffer.byteLength(text.slice(0,headings[index].index)),last=index+1<headings.length?Buffer.byteLength(text.slice(0,headings[index+1].index)):source.length,section=source.subarray(first,last),position=actual.indexOf(section,headerEnd);
  if(position<0){gaps.push({reason:'edited-or-missing-section',sourceStart:first,sourceEnd:last});continue;}
  if(actual.indexOf(section,position+1)!==-1){gaps.push({reason:'duplicate-section',sourceStart:first,sourceEnd:last});continue;}
  if(position<previous){gaps.push({reason:'out-of-order-section',sourceStart:first,sourceEnd:last});continue;}
  spans.push({start:position,end:position+section.length,sourceStart:first,sourceEnd:last,sha256:digest(section)});previous=position+section.length;
 }
 return {gaps,evidence:spans.length?{preimage,spans,newSha256:digest(withoutSpans(actual,spans)),proof:'selected-installed-conduct-sections'}:null};
}
function routingReferences(root,rel,bytes){
 const routes=new Set();const text=bytes.toString('utf8');
 for(const match of text.matchAll(/\]\(([^)\r\n]+)\)/g)){
  const target=match[1].split('#')[0];if(!target||/^[a-z]+:|^\//i.test(target))continue;
  const resolved=path.posix.normalize(path.posix.join(path.posix.dirname(rel),target));
  if(['.cadence/project-resolution.md','.cadence/project-layer.json','.cadence/work-plan.md'].includes(resolved))routes.add(resolved);
 }
 // Edited legacy blocks can still require the inventory through their prose.
 if(text.includes(START)&&/local inventory|project's inventory|Project-first/.test(text))routes.add('.cadence/project-layer.json');
 return [...routes];
}
function canonicalInventory(root,inventory,bytes,historical){
 try{
  if(Object.keys(inventory).join(',')!=='schemaVersion,plantVersion,packages,runtimes,outputs'||inventory.schemaVersion!==1||!Array.isArray(inventory.packages)||!inventory.packages.length||inventory.plantVersion!==inventory.packages[0].version||!Array.isArray(inventory.runtimes)||!inventory.runtimes.length||inventory.runtimes.some(r=>!['codex','claude'].includes(r))||JSON.stringify(inventory.runtimes)!==JSON.stringify([...new Set(inventory.runtimes)].sort()))return null;
  const sources=[],packageProof=[];
  for(const declared of inventory.packages){
   if(!declared||Object.keys(declared).join(',')!=='name,version'||!['@cadence-garden/assistant-base','@cadence-garden/agentic-scrum'].includes(declared.name)||!/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/.test(declared.version)||sources.some(s=>s.name===declared.name))return null;
   const old=historical.find(h=>h.descriptor.owner===declared.name&&h.descriptor.version===declared.version);
   if(old){sources.push({name:declared.name,version:declared.version,manifest:old.manifest,metadata:JSON.parse(fs.readFileSync(path.join(old.descriptor.directory,'package.json'),'utf8')),api:old.api});continue;}
   const {packageFile,manifestFile,metadata,manifest,api}=currentData(root,declared);
   packageProof.push({name:declared.name,version:declared.version,package:stamp(packageFile),manifest:stamp(manifestFile)});
   sources.push({name:declared.name,version:declared.version,manifest,metadata,api});
  }
  const declaredDependencies=sources[0].manifest.dependencies||Object.entries(sources[0].metadata.dependencies||{}).map(([name,version])=>({name,version}));
  if(JSON.stringify(inventory.packages)!==JSON.stringify([{name:sources[0].name,version:sources[0].version},...declaredDependencies]))return null;
  const files=new Map(),caps=new Map();
  for(const source of sources){for(const file of source.manifest.files){if(files.has(file.path))return null;files.set(file.path,{...file,owner:source.name,source});}for(const c of source.manifest.capabilities||[]){if(caps.has(c.id))return null;caps.set(c.id,{...c,owner:source.name});}}
  const candidates=[...files.values()].filter(f=>f.path.endsWith('.md')&&(['AGENTS.md','CLAUDE.md','README.md'].includes(f.path)||['agents-library/','skills/','instructions/','docs/process/'].some(p=>f.path.startsWith(p))||f.path.startsWith('.cadence/')&&f.path.endsWith('/README.md'))&&!f.path.includes('/templates/')&&!/(?:\.template|\.example)\.md$/.test(f.path));
  const publicEntries=new Map();
  for(const c of caps.values())if(c.public!==false&&c.status==='active'&&!['plant','plant-debug'].includes(c.id))publicEntries.set(c.id,c.entry);
  for(const f of candidates){if(!f.path.startsWith('skills/')||!f.path.endsWith('/SKILL.md'))continue;const text=fs.readFileSync(f.source.api.resource(f.path,f.owner),'utf8'),name=text.match(/^name:\s*([^\s]+)\s*$/m)?.[1];if(name&&(/^skills\/flows\/[^/]+\/SKILL\.md$/.test(f.path)||/\|\s*`?level`?\s*\|\s*L2\s*\|/.test(text))&&!['plant','plant-debug','operations-flow-refine','operations-flow-implement'].includes(name)&&/\|\s*`?status`?\s*\|\s*active\s*\|/i.test(text))publicEntries.set(name,f.path);}
  if(files.has('skills/bootstrap/plant-debug/SKILL.md'))publicEntries.set('plant-debug','skills/bootstrap/plant-debug/SKILL.md');
  const expectedPaths=new Set([...candidates.map(f=>f.path),'.cadence/project-resolution.md']);
  for(const [name] of publicEntries){if(!/^[a-z0-9-]+$/.test(name))return null;expectedPaths.add('.agents/skills/'+name+'/SKILL.md');if(inventory.runtimes.includes('claude'))expectedPaths.add('.claude/skills/'+name+'/SKILL.md');}
  if(JSON.stringify([...expectedPaths].sort())!==JSON.stringify(Object.keys(inventory.outputs).sort()))return null;
  const orderedPaths=['.cadence/project-resolution.md',...candidates.map(f=>f.path),...[...publicEntries].sort().flatMap(([name])=>['.agents/skills/'+name+'/SKILL.md',...(inventory.runtimes.includes('claude')?['.claude/skills/'+name+'/SKILL.md']:[])])];
  const expectedOutputs={};
  for(const rel of orderedPaths){
   const meta=inventory.outputs[rel];
   if(!meta||typeof meta!=='object'||Array.isArray(meta))return null;
   if(['AGENTS.md','CLAUDE.md','README.md'].includes(rel)&&meta.ownership==='project'){
    const source=files.get(rel);if(!source||meta.kind!=='reference'||meta.base!==rel||meta.observedSourceHash!==source.sha256)return null;
    expectedOutputs[rel]={kind:'reference',base:rel,ownership:'project',observedSourceHash:source.sha256};continue;
   }
   const full=reconstruction(root,rel,meta,inventory,historical);if(!full||meta.observedSourceHash!==meta.sourceHash)return null;
   if(rel==='.cadence/project-resolution.md')expectedOutputs[rel]={kind:'resolution',base:meta.base,sourceHash:meta.sourceHash,baseLink:meta.baseLink,observedSourceHash:meta.sourceHash,generatedHash:meta.generatedHash};
   else if(/^\.(?:agents|claude)\/skills\//.test(rel))expectedOutputs[rel]={kind:meta.kind,base:meta.base,sourceHash:meta.sourceHash,observedSourceHash:meta.sourceHash,generatedHash:meta.generatedHash};
   else{const source=files.get(rel);if(!source||meta.owner!==source.owner||meta.sourceHash!==source.sha256)return null;expectedOutputs[rel]={kind:meta.kind,owner:source.owner,base:rel,sourceHash:source.sha256,baseLink:meta.baseLink,observedSourceHash:source.sha256,generatedHash:meta.generatedHash};}
  }
  const expected={schemaVersion:1,plantVersion:sources[0].version,packages:sources.map(s=>({name:s.name,version:s.version})),runtimes:inventory.runtimes,outputs:expectedOutputs};
  if(!Buffer.from(JSON.stringify(expected,null,2)+'\n').equals(bytes))return null;
  return {proof:'canonical-original-renderer-inventory',sha256:digest(bytes),packages:packageProof,records:Object.keys(expectedOutputs).length};
 }catch{return null;}
}
function directoryEvidence(root,relative){
 const absolute=safe(root,relative),stat=fs.lstatSync(absolute);
 if(!stat.isDirectory()||stat.isSymbolicLink()||fs.realpathSync(absolute)!==absolute)throw Error('Directory is not exclusively inside consumer');
 const members=fs.readdirSync(absolute).sort().map(name=>{const entry=fs.lstatSync(path.join(absolute,name));return {name,type:entry.isSymbolicLink()?'link':entry.isDirectory()?'directory':entry.isFile()?'file':'other',dev:entry.dev,ino:entry.ino,mode:entry.mode,mtimeMs:entry.mtimeMs,ctimeMs:entry.ctimeMs};});
 return {path:relative,dev:stat.dev,ino:stat.ino,mode:stat.mode,mtimeMs:stat.mtimeMs,ctimeMs:stat.ctimeMs,members};
}
function planRetirement({consumer,candidates,legacyGenerators=[],historicalPackages=[],normalizeGeneratedBlocks=false,cleanupEmptyDirectories=false}={}){
 if(typeof normalizeGeneratedBlocks!=='boolean')throw Error('Explicit boolean normalization flag required');
 if(typeof cleanupEmptyDirectories!=='boolean')throw Error('Explicit boolean directory cleanup flag required');
 if(typeof consumer!=='string')throw Error('Explicit consumer is required');
 const root=path.resolve(consumer);if(fs.realpathSync(root)!==root||root.split(path.sep).some(p=>forbidden.has(p.toLowerCase())))throw Error('Consumer cannot be a linked dependency or cache');
 const inventoryFile=safe(root,'.cadence/project-layer.json');
 const generated=providers(root,legacyGenerators);
 const history=historicalSources(root,historicalPackages);
 const result={schemaVersion:1,consumer:root,inventory:null,inventoryProof:null,legacyGenerators:generated.normalized,providerPreimages:generated.preimages,historicalPackages:history.normalized,historicalPreimages:history.preimages,normalizeGeneratedBlocks,cleanupEmptyDirectories,directories:[],directoryPreservations:[],normalizations:[],normalizationGaps:[],accountedAuthority:[],unresolvedProjectRouting:[],unresolvedRetirementReferences:[],recordingHistory:[],candidates:[],eligible:[],preserved:[],blocked:[],missing:[]};
 let inventory={schemaVersion:1,outputs:{}};
 if(fs.existsSync(inventoryFile)){result.inventory=stamp(inventoryFile);inventory=JSON.parse(fs.readFileSync(inventoryFile,'utf8'));}
 if(inventory.schemaVersion!==1||!inventory.outputs||typeof inventory.outputs!=='object'||Array.isArray(inventory.outputs))throw Error('Invalid ownership inventory');
 if(result.inventory)result.inventoryProof=canonicalInventory(root,inventory,fs.readFileSync(inventoryFile),history.sources);
 const selected=candidates??[...new Set([...Object.keys(inventory.outputs),...generated.outputs.keys(),...(result.inventory?['.cadence/project-layer.json']:[])])];if(!Array.isArray(selected)||selected.some(p=>typeof p!=='string')||new Set(selected).size!==selected.length)throw Error('Candidates must be unique recorded or generated paths');
 result.candidates=[...selected].sort();
 for(const rel of result.candidates){
  const producer=generated.outputs.get(rel),recorded=Object.hasOwn(inventory.outputs,rel);
  if(!recorded&&!producer&&!(rel==='.cadence/project-layer.json'&&result.inventory))throw Error('Candidate lacks recorded provenance');
  let target;try{target=safe(root,rel);}catch{result.blocked.push({path:rel,reason:'unsafe-or-linked'});continue;}
  if(!fs.existsSync(target)){result.missing.push({path:rel});continue;}
  let preimage;try{preimage=stamp(target);}catch{result.blocked.push({path:rel,reason:'not-single-regular-file'});continue;}
  if(producer?.conflict){result.blocked.push({path:rel,reason:'conflicting-provenance',preimage});continue;}
  if(rel==='.cadence/project-layer.json'&&!producer){
   if(result.inventoryProof)result.eligible.push({path:rel,preimage,proof:'canonical-original-renderer-inventory',kind:'bookkeeping'});
   else result.preserved.push({path:rel,reason:'unproven-original-renderer-inventory',preimage});
   continue;
  }
  if(rel==='.cadence/project-layer.json'&&producer){
   if(result.inventoryProof&&producer.kind==='bookkeeping'&&producer.bytes.equals(fs.readFileSync(target)))result.eligible.push({path:rel,preimage,proof:'canonical-original-renderer-inventory',kind:'bookkeeping'});
   else result.preserved.push({path:rel,reason:'unproven-original-renderer-inventory',preimage});
   continue;
  }
  // Catalogue contract wrappers are not consumer record/history data. The
  // exception requires the entire canonical recorded wrapper, never its name.
  let exactRecordedContract=false;
  const contractRecordPath=/^skills\/.+\/(?:references\/records\.md|history\/SKILL\.md)$/.test(rel)&&!/(?:^|\/)(?:knowledge|project-knowledge|bindings|runs|credentials|secrets|\.npmrc|\.env(?:\.[^/]*)?|auth\.json|id_rsa|id_ed25519)(?:\.[^/]*)?(?:\/|$)/i.test(rel);
  if(!producer&&recorded&&contractRecordPath&&inventory.outputs[rel]?.base===rel){
   try{const expected=reconstruction(root,rel,inventory.outputs[rel],inventory,history.sources);exactRecordedContract=!!expected&&expected.equals(fs.readFileSync(target))&&(inventory.outputs[rel].fullFileSha256===undefined||inventory.outputs[rel].fullFileSha256===preimage.sha256);}catch{}
  }
  if((alwaysProtected(rel)||!producer&&protectedPath(rel))&&!exactRecordedContract){result.preserved.push({path:rel,reason:'protected-project-context',preimage});continue;}
  if(producer&&recorded){
   let known;try{known=reconstruction(root,rel,inventory.outputs[rel],inventory,history.sources);}catch{known=null;}
   if(!known||!known.equals(producer.bytes)){result.blocked.push({path:rel,reason:'conflicting-provenance',preimage});continue;}
  }
  if(producer){
   const actualBytes=fs.readFileSync(target);
   if(!providerPath(rel,producer.kind)||!producer.bytes.equals(actualBytes)){
    if(normalizeGeneratedBlocks&&rel==='.cadence/shared-conduct.md'&&producer.kind==='conduct-route'&&producer.bytes.length>0){
     if(actualBytes.length>producer.bytes.length&&actualBytes.subarray(0,producer.bytes.length).equals(producer.bytes))result.normalizations.push({path:rel,preimage,start:0,end:producer.bytes.length,blockSha256:digest(producer.bytes),newSha256:digest(actualBytes.subarray(producer.bytes.length)),proof:'selected-installed-conduct-prefix'});
     else{const derived=conductSections(actualBytes,producer.bytes,preimage);if(derived.evidence)result.normalizations.push({path:rel,...derived.evidence});for(const gap of derived.gaps)result.normalizationGaps.push({path:rel,...gap});}
    }
    result.preserved.push({path:rel,reason:'authored-or-unsupported-provider-output',preimage});continue;
   }
   if(rel==='.cadence/run-history.json'){
    let evidence;
    try{
     const config=JSON.parse(producer.bytes.toString('utf8'));
     if(!config||Object.keys(config).sort().join(',')!=='enabled,path,schema_version'||config.schema_version!==1||typeof config.enabled!=='boolean'||typeof config.path!=='string')throw Error('Invalid recording configuration');
     // A recording binding is not authority to inspect secrets or project facts.
     if(!/^(?:\.cadence\/|docs\/run-history\/).+\.(?:jsonl|ndjson|log)$/.test(config.path)||/(?:^|\/)(?:\.npmrc|\.env(?:\.[^/]*)?|auth(?:\.[^/]*)?|credentials(?:\.[^/]*)?|secrets(?:\.[^/]*)?|id_rsa|id_ed25519)(?:\/|$)/i.test(config.path)||/(?:^|\/)(?:knowledge|project-knowledge|bindings)(?:\/|$)/i.test(config.path))throw Error('Recording history must be an owned nonsecret history file');
     const history=safe(root,config.path);
     evidence={configuration:rel,path:config.path,present:fs.existsSync(history),preimage:fs.existsSync(history)?stamp(history):null};
     result.recordingHistory.push(evidence);
     if(evidence.preimage&&evidence.preimage.size!==0)throw Error('Recording history has real content');
    }catch{result.preserved.push({path:rel,reason:'recording-history-nonempty-unsafe-or-unproven',preimage});continue;}
   }
   result.eligible.push({path:rel,preimage,proof:'selected-installed-generator-full-file',owner:producer.owner,kind:producer.kind});continue;
  }
  let expected;try{expected=reconstruction(root,rel,inventory.outputs[rel],inventory,history.sources);}catch{expected=null;}
  const recordedHash=inventory.outputs[rel].fullFileSha256;
  if(!expected||recordedHash!==undefined&&recordedHash!==preimage.sha256||!expected.equals(fs.readFileSync(target))){result.preserved.push({path:rel,reason:'authored-stale-or-unproven',preimage});continue;}
  result.eligible.push({path:rel,preimage,proof:'exact-known-generator-full-file'});
 }
 for(const item of result.preserved){
  const bytes=fs.readFileSync(safe(root,item.path));
  const providerNormalization=result.normalizations.find(candidate=>candidate.path===item.path);
  let routingBytes=providerNormalization?withoutSpans(bytes,providerNormalization.spans||[{start:providerNormalization.start,end:providerNormalization.end}]):bytes;
  if(!providerNormalization&&normalizeGeneratedBlocks&&Object.hasOwn(inventory.outputs,item.path)&&(!alwaysProtected(item.path)||['AGENTS.md','CLAUDE.md','README.md'].includes(item.path))){
   let expected;try{expected=reconstruction(root,item.path,inventory.outputs[item.path],inventory,history.sources);}catch{expected=null;}
   const evidence=expected&&normalizationEvidence(bytes,expected,item.preimage);
   if(evidence){result.normalizations.push({path:item.path,...evidence});routingBytes=Buffer.concat([bytes.subarray(0,evidence.start),bytes.subarray(evidence.end)]);}
  }
  const references=routingReferences(root,item.path,routingBytes),plans=references.filter(ref=>ref==='.cadence/work-plan.md'),project=references.filter(ref=>ref!=='.cadence/work-plan.md');
  if(project.length)result.unresolvedProjectRouting.push({path:item.path,references:project});
  if(plans.length)result.unresolvedRetirementReferences.push({path:item.path,references:plans});
 }
 // A subset preview has no authority to assume retained recorded callers are
 // independent of the old routes. Preserve those routes without reading them.
 for(const rel of Object.keys(inventory.outputs))if(!result.candidates.includes(rel))result.unresolvedProjectRouting.push({path:rel,references:['.cadence/project-resolution.md','.cadence/project-layer.json'],reason:'unreviewed-recorded-output'});
 const retainedRoutes=new Set([...result.unresolvedProjectRouting,...result.unresolvedRetirementReferences].flatMap(item=>item.references));
 if(retainedRoutes.has('.cadence/project-resolution.md'))retainedRoutes.add('.cadence/project-layer.json');
 for(const item of [...result.eligible])if(retainedRoutes.has(item.path)){
  result.eligible=result.eligible.filter(candidate=>candidate!==item);
  result.preserved.push({path:item.path,reason:'needed-by-unresolved-project-routing',preimage:item.preimage});
 }
 const inventoryOutput=result.eligible.find(item=>item.path==='.cadence/project-layer.json');
 if(inventoryOutput){
  if(inventoryOutput.kind==='bookkeeping'&&['selected-installed-generator-full-file','canonical-original-renderer-inventory'].includes(inventoryOutput.proof))for(const rel of ['AGENTS.md','CLAUDE.md','README.md']){
   const meta=inventory.outputs[rel],retained=result.preserved.find(item=>item.path===rel);
   if(!retained||!meta||Object.keys(meta).sort().join(',')!=='base,kind,observedSourceHash,ownership'||meta.kind!=='reference'||meta.base!==rel||meta.ownership!=='project'||typeof meta.observedSourceHash!=='string'||!/^[a-f0-9]{64}$/.test(meta.observedSourceHash))continue;
   const originals=history.sources.filter(source=>(inventory.packages||[]).some(p=>p.name===source.descriptor.owner&&p.version===source.descriptor.version)&&source.manifest.files.some(file=>file.path===rel&&file.sha256===meta.observedSourceHash));
   if(originals.length!==1)continue;
   const bytes=fs.readFileSync(safe(root,rel)),text=bytes.toString('utf8');
   if(bytes.includes(Buffer.from(START))||bytes.includes(Buffer.from(END))||routingReferences(root,rel,bytes).some(ref=>ref!=='.cadence/work-plan.md')||/project-resolution\.md|project-layer\.json/.test(text))continue;
   result.accountedAuthority.push({path:rel,preimage:retained.preimage,sourceOwner:originals[0].descriptor.owner,sourceVersion:originals[0].descriptor.version,observedSourceHash:meta.observedSourceHash,proof:'historical-project-owned-root-observation'});
  }
  const normalizedPaths=new Set(result.normalizations.map(item=>item.path));
  const accountedPaths=new Set(result.accountedAuthority.map(item=>item.path));
  const safeRecorded=new Set([...result.eligible,...result.missing,...result.normalizations,...result.accountedAuthority].map(item=>item.path));
  const inventoryKeys=new Set(['schemaVersion','plantVersion','packages','runtimes','outputs']);
  const recordKeys=new Set(['kind','owner','base','sourceHash','observedSourceHash','generatedHash','baseLink','ownership','fullFileSha256']);
  const customMetadata=Object.keys(inventory).some(key=>!inventoryKeys.has(key))||Object.values(inventory.outputs).some(record=>!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).some(key=>!recordKeys.has(key)));
  if(customMetadata||Object.keys(inventory.outputs).some(rel=>!safeRecorded.has(rel))||result.preserved.some(item=>Object.hasOwn(inventory.outputs,item.path)&&!normalizedPaths.has(item.path)&&!accountedPaths.has(item.path))||result.blocked.length||result.unresolvedProjectRouting.length){
   result.eligible=result.eligible.filter(item=>item!==inventoryOutput);
   result.preserved.push({path:inventoryOutput.path,reason:'inventory-needed-for-preserved-or-unreviewed-output',preimage:inventoryOutput.preimage});
  }
 }
 result.eligible.sort((a,b)=>(a.kind==='bookkeeping'?1:0)-(b.kind==='bookkeeping'?1:0)||a.path.localeCompare(b.path));
 if(cleanupEmptyDirectories){
  const folders=new Set();
  for(const item of result.eligible){let folder=path.posix.dirname(item.path);while(folder!=='.'){folders.add(folder);folder=path.posix.dirname(folder);}}
  const removable=new Set(),retiredPaths=new Set(result.eligible.map(item=>item.path));
  for(const folder of [...folders].sort((a,b)=>b.split('/').length-a.split('/').length||a.localeCompare(b))){
   const evidence=directoryEvidence(root,folder);
   if(evidence.members.every(entry=>entry.type==='file'&&retiredPaths.has(folder+'/'+entry.name)||entry.type==='directory'&&removable.has(folder+'/'+entry.name))){result.directories.push(evidence);removable.add(folder);}
   else result.directoryPreservations.push({...evidence,reason:'retained-content-or-unproven-child'});
  }
 }
 return result;
}
function applyRetirement({consumer,plan}={}){
 if(!plan||plan.schemaVersion!==1||path.resolve(consumer)!==plan.consumer)throw Error('Retirement plan consumer mismatch');
 if(fs.lstatSync(plan.consumer).isSymbolicLink()||fs.realpathSync(plan.consumer)!==plan.consumer)throw Error('Linked consumer root');
 // Recompute the complete selection, inventory and every preimage before any unlink.
 // Check the recorded producer identities before evaluating any provider again.
 if(!Array.isArray(plan.legacyGenerators)||!Array.isArray(plan.providerPreimages)||plan.legacyGenerators.length!==plan.providerPreimages.length)throw Error('Altered legacy generator evidence');
 for(const [index,evidence] of plan.providerPreimages.entries()){
  const descriptor=plan.legacyGenerators[index];
  if(!descriptor||typeof descriptor.owner!=='string'||!/^@[a-z0-9-]+\/[a-z0-9-]+$/.test(descriptor.owner)||evidence.owner!==descriptor.owner)throw Error('Altered legacy generator evidence');
  const expectedRoot=providerRoot(plan.consumer,descriptor.owner);
  const expectedModule=safe(expectedRoot,descriptor.module);
  if(evidence.packageFile!==path.join(expectedRoot,'package.json')||evidence.moduleFile!==expectedModule)throw Error('Altered legacy generator evidence');
  if(JSON.stringify(stamp(evidence.packageFile))!==JSON.stringify(evidence.package)||JSON.stringify(stamp(evidence.moduleFile))!==JSON.stringify(evidence.module))throw Error('Legacy generator preimage drift');
 }
 const fresh=planRetirement({consumer,candidates:plan.candidates,legacyGenerators:plan.legacyGenerators,historicalPackages:plan.historicalPackages,normalizeGeneratedBlocks:plan.normalizeGeneratedBlocks,cleanupEmptyDirectories:plan.cleanupEmptyDirectories});
 const strictEvidence=value=>({...value,directories:[],directoryPreservations:[]});
 if(JSON.stringify(strictEvidence(fresh))!==JSON.stringify(strictEvidence(plan)))throw Error('Retirement evidence drift or altered plan');
 if(!Array.isArray(plan.directories)||!Array.isArray(plan.directoryPreservations))throw Error('Altered directory cleanup selection');
 const directoryCandidates=value=>[...value.directories,...value.directoryPreservations];
 const directoryPaths=value=>directoryCandidates(value).map(item=>item.path).sort();
 if(JSON.stringify(directoryPaths(plan))!==JSON.stringify(directoryPaths(fresh))||new Set(directoryPaths(plan)).size!==directoryPaths(plan).length)throw Error('Altered directory cleanup selection');
 const directoryDrift=new Set();
 // Directory drift is never deletion authority and need not cancel otherwise
 // valid file actions. Admit identities/membership before any file mutation.
 for(const item of directoryCandidates(plan)){
  const {reason,...expected}=item;
  try{if(JSON.stringify(directoryEvidence(fresh.consumer,item.path))!==JSON.stringify(expected))directoryDrift.add(item.path);}catch{directoryDrift.add(item.path);}
 }
 for(const item of directoryCandidates(plan))if([...directoryDrift].some(changed=>changed.startsWith(item.path+'/')))directoryDrift.add(item.path);
 if(fresh.blocked.length)throw Error('Unsafe retirement candidates block apply');
 for(const item of fresh.normalizations){
  const file=safe(fresh.consumer,item.path);
  if(JSON.stringify(stamp(file))!==JSON.stringify(item.preimage))throw Error('Normalization target changed after preflight');
  const bytes=fs.readFileSync(file),next=withoutSpans(bytes,item.spans||[{start:item.start,end:item.end}]);
  if(digest(next)!==item.newSha256)throw Error('Normalization content drift');
  // Open only the admitted existing regular file; never create or follow a link.
  const descriptor=fs.openSync(file,fs.constants.O_RDWR|(fs.constants.O_NOFOLLOW||0));
  try{safe(fresh.consumer,item.path);const stat=fs.fstatSync(descriptor);if(!stat.isFile()||stat.nlink!==1||stat.dev!==item.preimage.dev||stat.ino!==item.preimage.ino)throw Error('Normalization ownership drift');fs.writeFileSync(descriptor,next);fs.ftruncateSync(descriptor,next.length);}finally{fs.closeSync(descriptor);}
 }
 for(const item of fresh.eligible)fs.unlinkSync(safe(fresh.consumer,item.path));
 const removedDirectories=[],preservedDirectories=plan.directoryPreservations.map(item=>({path:item.path,reason:directoryDrift.has(item.path)?'directory-evidence-drift':item.reason}));
 for(const item of plan.directories){
  if(directoryDrift.has(item.path)){preservedDirectories.push({path:item.path,reason:'directory-evidence-drift'});continue;}
  try{
   const evidence=directoryEvidence(fresh.consumer,item.path);
   if(evidence.dev!==item.dev||evidence.ino!==item.ino||evidence.mode!==item.mode||evidence.members.length){preservedDirectories.push({path:item.path,reason:'changed-or-nonempty'});continue;}
   fs.rmdirSync(safe(fresh.consumer,item.path));removedDirectories.push(item.path);
  }catch(error){if(!['ENOENT','ENOTEMPTY','EEXIST','EPERM','EACCES'].includes(error.code)&&!/Directory|Linked|Unsafe|Retirement/.test(error.message))throw error;preservedDirectories.push({path:item.path,reason:'changed-or-unavailable'});}
 }
 return {retired:fresh.eligible.map(item=>item.path),normalized:fresh.normalizations.map(item=>item.path),accountedAuthority:fresh.accountedAuthority.map(item=>item.path),preserved:fresh.preserved.map(item=>item.path),removedDirectories,preservedDirectories,inventoryUnchanged:!fresh.eligible.some(item=>item.path==='.cadence/project-layer.json')};
}
module.exports={planRetirement,applyRetirement};
