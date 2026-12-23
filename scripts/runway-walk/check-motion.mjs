/** Fixed visual regression gate. The optional report path is local QA output. */
import fs from 'node:fs';import {createServer} from 'vite';
const server=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true}});
try{
 const {ReferenceSequencer}=await server.ssrLoadModule('/pages/runway-walk/reference-sequencer.ts');
 const {auditSequence}=await server.ssrLoadModule('/pages/runway-walk/sequence-audit.ts');
 const {photoExtent,summarizeGround}=await server.ssrLoadModule('/pages/runway-walk/ground-line.ts');
 const {summarizeRhythm}=await server.ssrLoadModule('/pages/runway-walk/stride-rhythm.ts');
 const {MOTION_LIMITS}=await server.ssrLoadModule('/pages/runway-walk/motion-quality.ts');
 const schedule=JSON.parse(fs.readFileSync('pages/runway-walk/reference-schedule.json'));
 const data=JSON.parse(fs.readFileSync('pages/runway-walk/angles.json')),poses=JSON.parse(fs.readFileSync('pages/runway-walk/debug-poses.json')),outlines=JSON.parse(fs.readFileSync('pages/runway-walk/photo-outlines.json')),strides=JSON.parse(fs.readFileSync('pages/runway-walk/photo-strides.json')),planner=new ReferenceSequencer(data.frames),reports=[];
 for(let yaw=-90;yaw<=90;yaw+=5){
  try{const r=auditSequence(planner,data.frames,yaw,1200,poses.frames),displayed=r.indices.map(i=>data.frames[i]);reports.push({yaw,...r.quality,displayedPhotos:new Set(displayed.map(f=>`${f.source}:${f.sourceFrame}`)).size,displayedOutfits:new Set(displayed.map(f=>f.look??f.clip)).size,upperBody:r.upperBody,progress:r.progress,boundaryProgress:r.boundaryProgress,boundaryWarnings:r.boundaries.filter(a=>['reverse','stall','unmeasurable'].includes(a.status)),progressWarnings:r.appearances.filter(a=>['reverse','stall','unmeasurable'].includes(a.status)),worst:r.transitions.sort((a,b)=>b.footResidual-a.footResidual).slice(0,10)});}
  catch(error){reports.push({yaw,pass:false,error:String(error)});}
 }
 console.table(reports.map(({worst,upperBody,progressWarnings,progress,boundaryProgress,boundaryWarnings,...row})=>({...row,upperBodyPass:upperBody?.pass,reverse:progress?.reverse,stall:progress?.stall,uncertainFeet:progress?.unmeasurable,boundaryReverse:boundaryProgress?.reverse})));
 if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify({assetVersion:data.assetVersion,limits:MOTION_LIMITS,reports},null,2)+'\n');
 const failed=reports.filter(r=>!r.pass);console.log(`${37-failed.length}/37 angles meet the fixed motion gates`);if(failed.length)process.exitCode=1;
 const fullyQualified=reports.filter(r=>r.pass&&r.upperBody?.pass);console.log(`${fullyQualified.length}/37 angles also meet the accepted profile's face stability gates`);if(fullyQualified.length<37)process.exitCode=1;
 const progressFailed=reports.filter(r=>schedule.progressReview?.yaws.includes(r.yaw)&&(!r.progress||r.progress.reverse||r.progress.stall||r.progress.unmeasurable));
 console.log(`Appearance progress review: ${schedule.progressReview?.yaws.length??0} qualified views, ${progressFailed.length} regressions; other views retain diagnostic warnings.`);if(progressFailed.length)process.exitCode=1;
 const boundaryFailed=reports.filter(r=>schedule.boundaryReview?.yaws.includes(r.yaw)&&(!r.boundaryProgress||r.boundaryProgress.reverse||r.boundaryProgress.stall||r.boundaryProgress.unmeasurable||r.boundaryProgress.hipMax>schedule.boundaryReview.limits.hipMax||r.boundaryProgress.footMax>schedule.boundaryReview.limits.footMax));
 console.log(`Identity boundary review: ${schedule.boundaryReview?.yaws.length??0} qualified views, ${boundaryFailed.length} regressions`);if(boundaryFailed.length)process.exitCode=1;
 const grounds=Object.entries(schedule.directions).map(([yaw,cuts])=>({yaw:+yaw,...summarizeGround(cuts.flatMap(cut=>typeof cut==='number'?[cut,cut+1,cut+2]:cut).map((index,i)=>photoExtent(outlines.photos[index],schedule.registration.photoTransforms[yaw][i])),schedule.groundReview.exceptions[yaw],schedule.groundReview.averages[yaw])}));
 const groundFailed=grounds.filter(r=>!schedule.groundReview.yaws.includes(r.yaw)||!r.pass);
 console.log(`Shared floor review: ${grounds.length} views, ${groundFailed.length} regressions${groundFailed.length?` (${groundFailed.map(r=>r.yaw).join(', ')})`:''}; soles change by ${Math.max(...grounds.map(r=>r.soleMean)).toFixed(1)}px on average at worst; recorded exceptions ${JSON.stringify(schedule.groundReview.exceptions)}, averages ${JSON.stringify(schedule.groundReview.averages)}.`);if(groundFailed.length)process.exitCode=1;
 // Joints can sit close to the mannequin while the same foot is put down twice.
 const rhythms=Object.entries(schedule.directions).map(([yaw,cuts])=>{const photos=cuts.flatMap(cut=>typeof cut==='number'?[cut,cut+1,cut+2]:cut);return {yaw:+yaw,unmeasured:photos.filter(index=>strides.photos[index]===undefined).length,...summarizeRhythm(photos.map(index=>strides.photos[index]),photos.map(index=>data.frames[index].sourceFrame),schedule.rhythmReview.exceptions[yaw])};});
 const beat=rhythms.filter(r=>schedule.rhythmReview.yaws.includes(r.yaw)),others=rhythms.filter(r=>!beat.includes(r)),rhythmFailed=beat.filter(r=>r.unmeasured||!r.pass);
 console.log(`Stride rhythm review: ${beat.length} qualified views, ${rhythmFailed.length} regressions${rhythmFailed.length?` (${rhythmFailed.map(r=>r.yaw).join(', ')})`:''}; steps back at most ${Math.max(...beat.map(r=>r.rewinds))} of 100 outfit changes; recorded exceptions ${JSON.stringify(schedule.rhythmReview.exceptions)}. Not reviewed: ${others.map(r=>`${r.yaw}° steps back ${r.rewinds}`).join(', ')||'none'}.`);if(rhythmFailed.length)process.exitCode=1;
}finally{await server.close();}
