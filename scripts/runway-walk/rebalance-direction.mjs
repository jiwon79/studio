/** Re-edit installed directions for outfit variety without new photographs.
 *
 * node scripts/runway-walk/rebalance-direction.mjs <output.json> <yaw> [<yaw>...] [--repair | --align]
 *
 * Every candidate must pass the same per-transition limits that check-motion
 * enforces on the installed edit; variety only ranks paths that already pass.
 * Near the front, where photo-strides.json holds the measured stride of each
 * photograph, the feet must also keep the beat: no skipped source photograph,
 * no crossed step, and little hurry or hesitation where outfits change.
 * --repair keeps the installed edit and replaces the cuts containing photographs
 * held in frame-audit.json, touching the two cuts on either side only when a join needs it.
 * Every edit is then levelled: one size, tilt and offset per outfit put the
 * visible soles on one floor and the hair at one height, within the same limits.
 * --align only does that, keeping the installed photographs and their order.
 * The result goes to a separate file: review it with check-motion and real
 * playback before install. Run measure-outlines.py and measure-strides.py
 * first if photographs changed.
 */
import fs from 'node:fs';
import path from 'node:path';
import {createServer} from 'vite';

const root='pages/runway-walk',installed=path.join(root,'reference-schedule.json');
const args=process.argv.slice(2),repair=args.includes('--repair'),alignOnly=args.includes('--align'),[output,...rest]=args.filter(a=>!a.startsWith('--'));
const yaws=rest.map(Number);
if(!output||!yaws.length||yaws.some(y=>!Number.isInteger(y)||Math.abs(y)>90||y%5))throw Error('Usage: rebalance-direction.mjs <output.json> <yaw> [<yaw>...] [--repair | --align]');
if(path.resolve(output)===path.resolve(installed))throw Error('Write candidates to a separate file and review them before replacing the installed edit');

const MAX_PHASE_ERROR=.22,MIN_FOOT_GAP=8,RHYTHM=.8,HEIGHT=.1,LAG=.3,BEAM=240,PER_SEED=40,PER_TAIL=2,PER_LOOK=12,KEEP=20,BACKWARD=8,PAIR=3,PHOTO=.6,MIN_LOOK_GAP=3,RECENT=10,REPEATS=.2,SHARE=.15,OVER=25,TRIES=240000,GATE=.5,LEVEL=4;
const read=file=>JSON.parse(fs.readFileSync(path.join(root,file)));
const server=await createServer({configFile:false,logLevel:'error',optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false,ws:false}});
try{
 const load=name=>server.ssrLoadModule(`/${root}/${name}.ts`);
 const {ReferenceSequencer}=await load('reference-sequencer');
 const {validSourceRun}=await load('angle-match');
 const {blockHeld,audits}=await load('review-policy');
 const {clockPhase,MIN_REUSE_FRAMES}=await load('reference-clock');
 const {projectReference,referencePose}=await load('gait-reference');
 const {measureMotion,MOTION_LIMITS:M}=await load('motion-quality');
 const {measureAppearanceProgress,measureGaitProgress}=await load('gait-progress');
 const {alignedFace,faceCenter,measureFace,UPPER_BODY_LIMITS:U}=await load('upper-body-quality');
 const {transformPosture}=await load('photo-registration');
 const {photoExtent,referenceGround,summarizeGround,GROUND_LIMITS:G}=await load('ground-line');
 const {strideLag,strideJump,summarizeRhythm,REWIND_TICKS,RHYTHM_LIMITS:R}=await load('stride-rhythm');
 const schedule=read('reference-schedule.json'),frames=read('angles.json').frames,poses=read('debug-poses.json').frames,fits=read('reference-matches.json').frames,outlines=read('photo-outlines.json'),strides=read('photo-strides.json');
 if([outlines,strides].some(m=>m.assetVersion!==schedule.assetVersion))throw Error('Run measure-outlines.py and measure-strides.py: the photographs changed');
 const library=new Set(read('assets/quality/manifest.json').frames.map(row=>row.index));
 const planner=new ReferenceSequencer(frames),B=schedule.boundaryReview.limits;
 const period=schedule.periodFrames,steps=period/3,lookback=Math.ceil((MIN_REUSE_FRAMES+2)/3);
 const look=i=>frames[i].look??frames[i].clip;
 const expand=entry=>typeof entry==='number'?[entry,entry+1,entry+2]:entry;
 const warning=status=>['reverse','stall','unmeasurable'].includes(status);
 /** Every candidate for this direction has a measured stride. */
 const timed=yaw=>Math.abs(yaw)+5<=strides.maxYaw;
 const footGap=i=>(poses[i].points[27][0]-poses[i].points[28][0])*512;
 const clamp=(v,limit)=>Math.max(-limit,Math.min(limit,v));

 /** One scale and rotation for the appearance, one translation per photograph. */
 function fit(indices,tick,yaw,faceWeight){
  const rows=indices.map((index,j)=>{
   const p=frames[index].posture,q=projectReference(referencePose(clockPhase(tick+j),yaw)),mid=(a,b)=>[(q[a][0]+q[b][0])/2,(q[a][1]+q[b][1])/2];
   const from=[p.center.slice(0,2),p.center.slice(2,4),...[0,1,2,3].map(k=>p.soles.slice(k*2,k*2+2)),faceCenter(poses[index].points)];
   const to=[mid(11,12),mid(23,24),q[29],q[31],q[30],q[32],faceCenter(q)];
   const weight=[2,4,...p.visibility.map(v=>v>=.6?v:0),faceWeight],sum=weight.reduce((a,b)=>a+b);
   const px=points=>points.map(([x,y])=>[x*512-256,y*768-420]),a=px(from),b=px(to);
   const mean=points=>[0,1].map(k=>points.reduce((s,v,i)=>s+v[k]*weight[i],0)/sum);
   return {a,b,weight,ma:mean(a),mb:mean(b)};
  });
  let dot=0,cross=0,norm=0;
  for(const {a,b,weight,ma,mb} of rows)a.forEach((v,i)=>{const x=v[0]-ma[0],y=v[1]-ma[1],u=b[i][0]-mb[0],w=b[i][1]-mb[1];dot+=(x*u+y*w)*weight[i];cross+=(x*w-y*u)*weight[i];norm+=(x*x+y*y)*weight[i];});
  const rotation=clamp(Math.atan2(cross,dot),Math.PI/45),c=Math.cos(rotation),s=Math.sin(rotation),scale=Math.max(.9,Math.min(1.06,(dot*c+cross*s)/norm));
  return rows.map(({ma,mb})=>({scale,rotation,dx:clamp(mb[0]-scale*(ma[0]*c-ma[1]*s),30),dy:clamp(mb[1]-scale*(ma[0]*s+ma[1]*c),30)}));
 }
 const average=values=>values.reduce((a,b)=>a+b,0)/values.length;
 const extentsOf=(indices,transforms)=>indices.map((i,j)=>photoExtent(outlines.photos[i],transforms[j]));
 /** Resize and move one appearance towards the shared floor and hair height. */
 function level(indices,transforms,step,yaw,target,part){
  if(!part)return transforms;
  const shown=extentsOf(indices,transforms),sole=average(shown.map(e=>e.sole)),crown=average(shown.map(e=>e.crown));
  const floor=average(indices.map((_,j)=>referenceGround(clockPhase(step*3+j),yaw)))+target.floor;
  const size=1+((floor-target.crown)/(sole-crown)-1)*part,goal=sole+(floor-sole)*part;
  return transforms.map(t=>({...t,scale:Math.max(.9,Math.min(1.08,t.scale*size)),dy:clamp(goal-420-size*(sole-420-t.dy),30)+(t.dy-transforms[0].dy)*(size-1)}));
 }
 const within=m=>m.footResidual<=M.footMax&&m.leanReliable&&m.leanResidual<=M.leanMax&&m.torsoResidual<=M.torsoMax;
 const over=m=>[+(m.footResidual>M.footP95),+(m.leanResidual>M.leanP95),+(m.torsoResidual>M.torsoP95)];
 const cost=m=>(m.footResidual/M.footP95)**2+(m.leanResidual/M.leanP95)**2+(m.torsoResidual/M.torsoP95)**2;

 function node(indices,transforms,step,yaw,fresh,strict=fresh){
  const tick=step*3,rows=indices.map(i=>frames[i]);
  if(indices.some(i=>!library.has(i)||fits[i].uncertain||fits[i].error>.4||Math.abs(frames[i].yaw-yaw)>5||!frames[i].posture))return;
  if(!validSourceRun(rows,schedule.maxSourceStep,true)||blockHeld(rows[0].clip,rows[0].sourceFrame,rows[2].sourceFrame,yaw))return;
  const phases=[0,1,2].map(j=>clockPhase(tick+j));
  const lag=timed(yaw)&&indices.every(i=>strides.photos[i]!==undefined)?indices.map((i,j)=>strideLag(strides.photos[i],phases[j])):undefined;
  if(strict&&timed(yaw)){
   if(!lag||Math.abs(lag[1])>R.lagMax||rows.some((f,j)=>j&&f.sourceFrame-rows[j-1].sourceFrame!==1))return;
   // Seen from the front, a step landing across the midline reads as the other foot.
   if(indices.reduce((sum,i)=>sum+footGap(i),0)/3<MIN_FOOT_GAP)return;
  }
  const checks=indices.map((i,j)=>planner.inspect(i,tick+j,yaw));
  if(checks.some(c=>c.oppositeFits)||checks.reduce((s,c)=>s+c.direct,0)/3>.4)return;
  const direct=checks.reduce((s,c)=>s+c.direct,0)/3;
  const phaseError=Math.max(...indices.map((i,j)=>Math.abs(((fits[i].phase-phases[j]+.5)%1+1)%1-.5)));
  // A foreshortened front view can fit an unrelated moment of the stride.
  if(strict&&!timed(yaw)&&phaseError>MAX_PHASE_ERROR)return;
  return place({indices,step,look:look(indices[0]),backward:rows[2].sourceFrame<rows[0].sourceFrame,direct,phaseError,lag,phases,fresh},transforms,yaw);
 }
 /** Measure one appearance as displayed; undefined when it breaks a hard limit. */
 function place(cut,transforms,yaw){
  const {indices,phases,direct,phaseError,lag,fresh,backward}=cut;
  const postures=indices.map((i,j)=>transformPosture(frames[i].posture,transforms[j]));
  const faces=indices.map((i,j)=>alignedFace(poses[i].points,transforms[j]));
  if(warning(measureAppearanceProgress(postures,phases,yaw).status))return;
  let score=direct*8+(lag?lag[1]**2*LAG:phaseError*6)+(fresh&&backward?BACKWARD:0),bad=[0,0,0],slowFace=0;
  for(const j of [1,2]){
   const m=measureMotion(postures[j-1],postures[j],phases[j-1],phases[j],yaw),f=measureFace(faces[j-1],faces[j],phases[j-1],phases[j],yaw);
   if(!within(m)||!f.reliable||f.residual>U.withinMax)return;
   score+=cost(m)+(f.residual/U.withinP95)**2;bad=bad.map((n,a)=>n+over(m)[a]);slowFace+=+(f.residual>U.withinP95);
  }
  return {...cut,transforms,postures,faces,score,bad,slowFace};
 }
 function join(a,b,yaw,strict=false){
  if(a.look===b.look)return;
  const pa=a.phases[2],pb=b.phases[0],m=measureMotion(a.postures[2],b.postures[0],pa,pb,yaw);
  if(!within(m)||m.footResidual>B.footMax||Math.abs(b.postures[0].center[2]-a.postures[2].center[2])*512>B.hipMax)return;
  if(warning(measureGaitProgress(a.postures[2],b.postures[0],pa,pb,yaw).status))return;
  const f=measureFace(a.faces[2],b.faces[0],pa,pb,yaw);
  if(!f.reliable||f.residual>U.cutMax)return;
  const jump=a.lag&&b.lag?strideJump(a.lag[2],b.lag[0]):0;
  if(strict&&Math.abs(jump)>R.jumpMax)return;
  return {score:cost(m)+(f.residual/U.cutP95)**2+jump*jump*RHYTHM,jump:Math.abs(jump),rewind:+(jump+1<-REWIND_TICKS),bad:over(m),slowFace:+(f.residual>U.cutP95)};
 }
 const reused=(a,b,apart)=>a.indices.some((x,i)=>b.indices.some((y,j)=>x===y&&apart+j-i<MIN_REUSE_FRAMES));

 function installedEdit(yaw){
  const baked=schedule.registration.photoTransforms[yaw];
  const ordered=schedule.directions[yaw].map((entry,step)=>node(expand(entry),baked.slice(step*3,step*3+3),step,yaw,false));
  return ordered.every(Boolean)?{ordered}:undefined;
 }
 function search(yaw){
  const current=schedule.directions[yaw].map(expand),baked=schedule.registration.photoTransforms[yaw];
  const runs=[],byClip=new Map();
  frames.forEach((f,i)=>{if(library.has(i)&&Math.abs(f.yaw-yaw)<=5)byClip.set(f.clip,[...(byClip.get(f.clip)??[]),i]);});
  for(const rows of byClip.values()){
   const at=new Map(rows.map(i=>[frames[i].sourceFrame,i]));
   for(const i of rows)for(const sign of [1,-1])for(const p of [1,2])for(const q of [1,2]){
    const j=at.get(frames[i].sourceFrame+sign*p),k=at.get(frames[i].sourceFrame+sign*(p+q));
    if(j!==undefined&&k!==undefined)runs.push([i,j,k]);
   }
  }
  const shown=extentsOf(current.flat(),baked),target={floor:average(shown.map((e,tick)=>e.sole-referenceGround(clockPhase(tick),yaw))),crown:average(shown.map(e=>e.crown))};
  // Height differences left after levelling cost as much as an uneven step.
  const settle=n=>{if(!n)return n;const extents=extentsOf(n.indices,n.transforms),miss=average(extents.map((e,j)=>e.sole-referenceGround(n.phases[j],yaw)))-target.floor;return {...n,extents,rise:(miss**2+(average(extents.map(e=>e.crown))-target.crown)**2*.6)/LEVEL**2*HEIGHT};};
  const installedCuts=current.map((indices,step)=>node(indices,baked.slice(step*3,step*3+3),step,yaw,false,!repair)).map(settle);
  // A repair may also touch the cuts beside a held photograph so both joins fit.
  const nearHeld=step=>[-2,-1,0,1,2].some(d=>!installedCuts[(step+d+steps)%steps]);
  const pools=installedCuts.map((kept,step)=>{
   if(repair&&kept&&!nearHeld(step))return [kept];
   const options=runs.flatMap(run=>[0,2,6].flatMap(w=>[0,.5,1].map(part=>settle(node(run,level(run,fit(run,step*3,yaw,w),step,yaw,target,part),step,yaw,true)))).filter(Boolean).sort((a,b)=>a.score+a.rise-b.score-b.rise).slice(0,1));
   // Many near-identical runs of one walker only multiply the search.
   const perLook=new Map(),best=options.sort((a,b)=>a.score+a.rise-b.score-b.rise).filter(n=>{const c=perLook.get(n.look)??0;perLook.set(n.look,c+1);return c<PER_LOOK;});
   return kept?[kept,...best]:best;
  });
  if(process.env.DEBUG)console.log(yaw,'looks per step',pools.map(p=>new Set(p.map(n=>n.look)).size).join(' '));
  const empty=pools.flatMap((p,i)=>p.length?[]:[i]);if(empty.length){console.log(yaw,'no candidates at steps',empty);return;}
  const edges=new Map(),edge=(a,b)=>{let row=edges.get(a);if(!row)edges.set(a,row=new Map());if(!row.has(b)){const e=join(a,b,yaw,!repair),p=a.extents[2],q=b.extents[0];row.set(b,e&&{...e,score:e.score+((q.sole-p.sole)**2+(q.crown-p.crown)**2*.6)/LEVEL**2*HEIGHT});}return row.get(b);};
  // Budgets mirror the installed P95 gates over one closed loop.
  const budget=[Math.floor(period*.05),Math.floor(period*.05),Math.floor(period*.05)],cutBudget=Math.floor(steps*.05),stepBudget=Math.floor(steps*2*.05);
  const varietyCosts=path=>{
   const costs=new Map();
   path.forEach((n,i)=>{const gap=path.length-i;costs.set(n.look,(costs.get(n.look)??0)+.35+(gap<=RECENT?(RECENT+1-gap)/RECENT*4:0));});
   // Repeating the same order or photographs every stride reads as a short loop.
   const last=path.at(-1).look,shown=new Map();
   path.forEach((n,i)=>{
    if(i&&path[i-1].look===last)costs.set(n.look,(costs.get(n.look)??0)+PAIR);
    for(const index of n.indices)shown.set(index,(shown.get(index)??0)+PHOTO);
   });
   return {costs,shown};
  };
  function from(rotation){
   const pool=s=>pools[(s+rotation)%steps];
   let beam=pool(0).map(n=>({path:[n],score:n.score+n.rise,bad:n.bad,cut:0,slow:n.slowFace}));
   for(let s=1;s<steps;s++){
    const next=[];
    for(const state of beam){
    const previous=state.path[s-1],first=Math.max(0,s-lookback),recent=state.path.slice(first),variety=varietyCosts(state.path);
    const near=new Set(repair?[]:state.path.slice(-(MIN_LOOK_GAP-1)).map(p=>p.look));
    for(const n of pool(s)){
     if(near.has(n.look))continue;
     // Keep the same gap across the loop's last-to-first cut.
     if(!repair&&state.path.slice(0,Math.max(0,MIN_LOOK_GAP-steps+s)).some(p=>p.look===n.look))continue;
     const e=edge(previous,n);if(!e)continue;
     if(recent.some((p,i)=>p.look===n.look&&reused(p,n,(s-first-i)*3)))continue;
     if(s>=steps-lookback&&state.path.slice(0,lookback).some((p,i)=>reused(n,p,(steps-s+i)*3)))continue;
     const bad=state.bad.map((v,a)=>v+n.bad[a]+e.bad[a]);let cut=state.cut+e.slowFace,slow=state.slow+n.slowFace,score=state.score+n.score+n.rise+(repair&&n.fresh?KEEP:0)+e.score+(variety.costs.get(n.look)??0)+n.indices.reduce((sum,i)=>sum+(variety.shown.get(i)??0),0);
     if(s===steps-1){
      const close=edge(n,state.path[0]);if(!close)continue;
      close.bad.forEach((v,a)=>bad[a]+=v);cut+=close.slowFace;score+=close.score;
     }
     if(bad.some((v,a)=>v>budget[a])||cut>cutBudget||slow>stepBudget)continue;
     next.push({state,n,score,bad,cut,slow});
    }}
    if(!next.length){console.log(yaw,'start',rotation,'stopped at step',s);return;}
    next.sort((a,b)=>a.score-b.score);
    const seeds=new Map(),tails=new Map();beam=[];
    for(const row of next){
     const seed=row.state.path[0].indices[0],tail=[seed,...row.state.path.slice(-2).map(p=>p.look),row.n.indices[0]].join();
     if((seeds.get(seed)??0)>=PER_SEED||(tails.get(tail)??0)>=PER_TAIL)continue;
     seeds.set(seed,(seeds.get(seed)??0)+1);tails.set(tail,(tails.get(tail)??0)+1);
     beam.push({path:[...row.state.path,row.n],score:row.score,bad:row.bad,cut:row.cut,slow:row.slow});
     if(beam.length===BEAM)break;
    }
   }
   const best=beam[0],ordered=Array(steps);best.path.forEach((n,i)=>{ordered[(i+rotation)%steps]=n;});
   return {ordered,score:best.score,bad:best.bad,cut:best.cut,slow:best.slow};
  }
  /** The search above fills the loop from one end, so its last strides are left with
   * whatever still fits. Swap single cuts over the closed loop instead, accepting a
   * worse edit less and less often, until steps back and repeated orders are rare. */
  function polish(ordered){
   const ids=new Map(),id=n=>{if(!ids.has(n.look))ids.set(n.look,ids.size);return ids.get(n.look);};
   for(const pool of pools)for(const n of pool)n.id=id(n);
   const at=i=>(i+steps)%steps,size=ids.size;
   const fits=(loop,i,n)=>{
    for(let d=1;d<MIN_LOOK_GAP;d++)if(loop[at(i+d)].id===n.id||loop[at(i-d)].id===n.id)return false;
    for(let d=1;d<=lookback;d++){const a=loop[at(i-d)],b=loop[at(i+d)];if((a.id===n.id&&reused(a,n,d*3))||(b.id===n.id&&reused(n,b,d*3)))return false;}
    return edge(loop[at(i-1)],n)&&edge(n,loop[at(i+1)]);
   };
   const total=loop=>{
    const looks=new Uint8Array(size),orders=new Uint8Array(size*size),photos=new Map(),bad=[0,0,0];let sum=0,cut=0,slow=0,rewinds=0,repeats=0,late=0,uneven=0;
    loop.forEach((n,i)=>{
     const next=loop[at(i+1)],e=edge(n,next),order=n.id*size+next.id;
     sum+=n.score+n.rise+e.score+looks[n.id]++*.35+orders[order]*PAIR;repeats+=+(orders[order]++>0);rewinds+=e.rewind;late+=Math.abs(n.lag?.[1]??0);uneven+=e.jump;cut+=e.slowFace;slow+=n.slowFace;
     for(let a=0;a<3;a++)bad[a]+=n.bad[a]+e.bad[a];
     for(let d=MIN_LOOK_GAP;d<=RECENT;d++)if(loop[at(i-d)].id===n.id)sum+=(RECENT+1-d)/RECENT*4;
     for(const index of n.indices){const c=photos.get(index)??0;sum+=c*PHOTO;photos.set(index,c+1);}
    });
    const excess=[...bad.map((v,a)=>v-budget[a]),cut-cutBudget,slow-stepBudget,repeats-Math.floor(steps*REPEATS),Math.max(...looks)-Math.floor(steps*SHARE),...(timed(yaw)?[rewinds-R.rewinds,late-steps*R.lagMean*.97,uneven-steps*R.jumpMean*.97]:[])].reduce((a,v)=>a+Math.max(0,v),0);
    return {score:sum+excess*OVER,excess};
   };
   let seed=1;const random=()=>{seed=seed+0x6d2b79f5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};
   let loop=[...ordered],now=total(loop),best={loop,...now};
   for(let k=0;k<TRIES;k++){
    const heat=6*(.05/6)**(k/TRIES),i=Math.floor(random()*steps),n=pools[i][Math.floor(random()*pools[i].length)];
    if(n===loop[i]||!fits(loop,i,n))continue;
    const trial=[...loop];trial[i]=n;const then=total(trial);
    if(then.score<now.score||random()<Math.exp((now.score-then.score)/heat)){loop=trial;now=then;if(now.score<best.score)best={loop,...now};}
   }
   return {ordered:best.loop,score:best.score,excess:best.excess};
  }
  const results=[];
  for(const rotation of repair?[0]:[0,33,66]){const r=from(rotation);if(r)results.push(r);}
  results.sort((a,b)=>a.score-b.score);
  return repair||!results.length?results[0]:polish(results[0].ordered);
 }
 /** Descend from an edit that passes every gate, one appearance at a time, and
  * never accept a step that breaks a hard limit or a P95 budget. */
 function align(ordered,yaw){
  const cuts=ordered.map(cut=>({...cut,extents:cut.indices.map((i,j)=>photoExtent(outlines.photos[i],cut.transforms[j]))}));
  const feetX=cut=>average(cut.postures.flatMap(p=>[0,2,4,6].map(k=>p.soles[k]*512)));
  const lower=cuts.map(cut=>cut.phases.map(p=>referenceGround(p,yaw)));
  const all=key=>cuts.flatMap(cut=>cut.extents.map(e=>e[key]));
  const floor=average(cuts.flatMap((cut,i)=>cut.extents.map((e,j)=>e.sole-lower[i][j]))),crown=average(all('crown')),headX=average(all('headX')),middle=average(cuts.map(feetX));
  const miss=(cut,i)=>({sole:average(cut.extents.map((e,j)=>e.sole-lower[i][j]))-floor,crown:average(cut.extents.map(e=>e.crown))-crown,headX:average(cut.extents.map(e=>e.headX))-headX,feetX:feetX(cut)-middle});
  const own=(cut,i)=>{const m=miss(cut,i);return cut.score*GATE+(m.sole**2+m.crown**2*.6+m.headX**2*.4+m.feetX**2*.3)/LEVEL**2;};
  const past=(v,limit)=>Math.max(0,Math.abs(v)-limit*.9)**2*3;
  const jump=(a,b)=>{const p=a.extents[2],q=b.extents[0],sole=q.sole-p.sole,crown=q.crown-p.crown,head=q.headX-p.headX;return (sole**2+crown**2*.6+head**2*.6+past(sole,G.soleMax)+past(crown,G.crownMax)+past(head,G.headXMax))/LEVEL**2;};
  const tally=(...parts)=>{const t=[0,0,0,0,0];for(const p of parts){p.bad.forEach((v,a)=>t[a]+=v);t[p.cut===undefined?4:3]+=p.slowFace;}return t;};
  const link=(a,b)=>{const e=join(a,b,yaw);return e&&{...e,cut:true,total:e.score*GATE+jump(a,b)};};
  const links=cuts.map((cut,i)=>link(cut,cuts[(i+1)%cuts.length]));
  if(links.some(e=>!e))return;
  const limit=[...Array(3).fill(Math.floor(period*.05)),Math.floor(steps*.05),Math.floor(steps*2*.05)],used=tally(...cuts.map(({bad,slowFace})=>({bad,slowFace})),...links);
  const before=summarizeGround(cuts.flatMap(cut=>cut.extents));
  for(let pass=0,moved=true;moved&&pass<60;pass++){
   moved=false;
   cuts.forEach((_,i)=>{
    const h=(i+cuts.length-1)%cuts.length,k=(i+1)%cuts.length,cut=cuts[i],m=miss(cut,i),t=cut.transforms[0];
    const sole=average(cut.extents.map(e=>e.sole)),top=average(cut.extents.map(e=>e.crown)),stretch=(sole-m.sole-top+m.crown)/(sole-top);
    const moves=[.5,2,6].flatMap(d=>[[d,0],[-d,0],[0,d],[0,-d]].map(([x,y])=>({k:1,r:0,x,y})));
    for(const d of [.002,.008])moves.push({k:1+d,r:0,x:0,y:0},{k:1-d,r:0,x:0,y:0},{k:1,r:d,x:0,y:0},{k:1,r:-d,x:0,y:0});
    // Jump straight towards the shared floor and height, then refine.
    for(const part of [1,.6,.3]){const z=1+(stretch-1)*part;moves.push({k:z,r:0,x:-m.feetX*part,y:sole-m.sole*part-420-z*(sole-420-t.dy)-t.dy});}
    let best={gain:1e-6};
    for(const s of moves){
     const transforms=cut.transforms.map(v=>({scale:v.scale*s.k,rotation:v.rotation+s.r,dx:v.dx+s.x,dy:v.dy+s.y}));
     if(transforms.some(v=>v.scale<.9||v.scale>1.08||Math.abs(v.rotation)>Math.PI/45||Math.abs(v.dx)>30||Math.abs(v.dy)>30))continue;
     const next=place(cut,transforms,yaw);if(!next)continue;
     next.extents=cut.indices.map((index,j)=>photoExtent(outlines.photos[index],transforms[j]));
     const a=link(cuts[h],next),b=link(next,cuts[k]);if(!a||!b)continue;
     const removed=tally({bad:cut.bad,slowFace:cut.slowFace},links[h],links[i]),added=tally({bad:next.bad,slowFace:next.slowFace},a,b);
     const total=used.map((v,x)=>v-removed[x]+added[x]);if(total.some((v,x)=>v>limit[x]&&v>used[x]))continue;
     const gain=own(cut,i)+links[h].total+links[i].total-own(next,i)-a.total-b.total;
     if(gain>best.gain)best={gain,next,a,b,total};
    }
    if(best.next){cuts[i]=best.next;links[h]=best.a;links[i]=best.b;best.total.forEach((v,x)=>used[x]=v);moved=true;}
   });
  }
  const after=summarizeGround(cuts.flatMap(cut=>cut.extents));
  if(!after.pass)console.error(yaw,'soles or heads still jump more than GROUND_LIMITS: check-motion will reject this edit');
  const round=q=>Object.fromEntries(Object.entries(q).map(([key,v])=>[key,typeof v==='number'?+v.toFixed(1):v]));
  console.log(yaw,'ground before',JSON.stringify(round(before)));console.log(yaw,'ground after ',JSON.stringify(round(after)),'over P95',used.join(),'of',limit.join());
  return cuts;
 }
 const result=structuredClone(schedule);result.reviewPolicy=audits;let failed=false;
 result.groundReview={version:'photo-outline-ground-v1',yaws:[...new Set([...(schedule.groundReview?.yaws??[]),...yaws])].sort((a,b)=>a-b)};
 for(const yaw of yaws){
  const found=alignOnly?installedEdit(yaw):search(yaw);if(!found){failed=true;console.error(yaw,'no edit passes every gate');continue;}
  const level=align(found.ordered,yaw);if(!level){failed=true;console.error(yaw,'the edit does not pass every gate before levelling');continue;}
  found.ordered=level;
  const mean=key=>+(found.ordered.reduce((s,n)=>s+n[key],0)/steps).toFixed(3);
  const counts={};for(const n of found.ordered)counts[n.look]=(counts[n.look]??0)+1;
  if(timed(yaw)){const shown=found.ordered.flatMap(n=>n.indices),rhythm=summarizeRhythm(shown.map(i=>strides.photos[i]),shown.map(i=>frames[i].sourceFrame));console.log(yaw,'rhythm',JSON.stringify(rhythm));if(!rhythm.pass)console.error(yaw,'the walk still loses the beat: check-motion will reject this edit');}
  console.log(yaw,JSON.stringify({direct:mean('direct'),phaseError:mean('phaseError'),backward:found.ordered.filter(n=>n.backward).length,replaced:found.ordered.filter(n=>n.fresh).length,looks:Object.keys(counts).length,photos:new Set(found.ordered.flatMap(n=>n.indices)).size,orders:new Set(found.ordered.map((n,i)=>`${n.look}>${found.ordered[(i+1)%steps].look}`)).size}),Object.entries(counts).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${k}:${v}`).join(' '));
  result.directions[yaw]=found.ordered.map(({indices:[a,b,c]})=>b===a+1&&c===b+1?a:[a,b,c]);
  result.registration.photoTransforms[yaw]=found.ordered.flatMap(n=>n.transforms);
 }
 if(failed)process.exitCode=1;else fs.writeFileSync(output,JSON.stringify(result)+'\n');
}finally{await server.close();}
