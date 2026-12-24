/** Re-edit installed directions for outfit variety without new photographs.
 *
 * node scripts/runway-walk/rebalance-direction.mjs <output.json> <yaw> [<yaw>...] [--repair | --refine | --align]
 *
 * Every candidate must pass the same per-transition limits that check-motion
 * enforces on the installed edit; variety only ranks paths that already pass.
 * The feet must also keep the beat of the stride measured in photo-strides.json:
 * no skipped source photograph and little hurry or hesitation where outfits
 * change. Directions edited this way are listed in rhythmReview. Where too few
 * walkers were photographed at some moment, the edit with the fewest exceptions is
 * kept and their number recorded in rhythmReview.
 * --repair keeps the installed edit and replaces the cuts containing photographs
 * held in frame-audit.json, touching the two cuts on either side only when a join needs it.
 * --refine starts from the installed edit instead of from nothing, for a direction
 * where a full search keeps the beat but leaves a few people jumping sideways.
 * Every edit is then levelled: one size, tilt and offset per outfit put the
 * visible soles on one floor and the hair at one height, within the same limits.
 * Where moving outfits one at a time is not enough, short runs of them move together.
 * --align only does that, keeping the installed photographs and their order, and
 * spends longer on it.
 * The result goes to a separate file: review it with check-motion and real
 * playback before install. Run measure-outlines.py and measure-strides.py
 * first if photographs changed.
 */
import fs from 'node:fs';
import path from 'node:path';
import {createServer} from 'vite';

const root='pages/runway-walk',installed=path.join(root,'reference-schedule.json');
const args=process.argv.slice(2),repair=args.includes('--repair'),alignOnly=args.includes('--align'),refine=args.includes('--refine'),[output,...rest]=args.filter(a=>!a.startsWith('--'));
const yaws=rest.map(Number);
if(!output||!yaws.length||yaws.some(y=>!Number.isInteger(y)||Math.abs(y)>90||y%5))throw Error('Usage: rebalance-direction.mjs <output.json> <yaw> [<yaw>...] [--repair | --refine | --align]');
if(path.resolve(output)===path.resolve(installed))throw Error('Write candidates to a separate file and review them before replacing the installed edit');

const MAX_PHASE_ERROR=.22,MIN_FOOT_GAP=8,FRONT=5,RHYTHM=.8,HEIGHT=.1,LAG=.3,BEAM=240,PER_SEED=40,PER_TAIL=2,PER_LOOK=60,PLACED=[[0,1],[2,1],[6,1],[2,3],[0,.4]],KEEP=20,BACKWARD=8,PAIR=3,PHOTO=.6,MIN_LOOK_GAP=3,RECENT=10,REPEATS=.2,SHARE=.15,OVER=40,DULL=8,BROKEN=250,FAR=20,SPARE=1.6,TRIES=900000,PAIRED=.4,ROUNDS=8,STARTS=8,ENOUGH=2,GATE=.5,LEVEL=4,KICKS=200000,HOT=20,COLD=.02,PRICE=3,FEET=3,SETTLES=3,SAFE=.999;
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
 const library=new Map(read('assets/quality/manifest.json').frames.map(row=>[row.index,row.provider==='sharpened']));
 const planner=new ReferenceSequencer(frames),B=schedule.boundaryReview.limits;
 const period=schedule.periodFrames,steps=period/3,lookback=Math.ceil((MIN_REUSE_FRAMES+2)/3);
 const look=i=>frames[i].look??frames[i].clip;
 const expand=entry=>typeof entry==='number'?[entry,entry+1,entry+2]:entry;
 const warning=status=>['reverse','stall','unmeasurable'].includes(status);
 /** Every candidate for this direction has a measured stride. */
 const timed=yaw=>Math.abs(yaw)+5<=strides.maxYaw;
 const footGap=i=>(poses[i].points[27][0]-poses[i].points[28][0])*512;
 /** Repeatable random numbers, so the same command writes the same edit. */
 const dice=seed=>()=>{seed=seed+0x6d2b79f5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};
 const clamp=(v,limit)=>Math.max(-limit,Math.min(limit,v));

 /** One scale and rotation for the appearance, one translation per photograph. */
 function fit(indices,tick,yaw,faceWeight,torsoWeight=1){
  const rows=indices.map((index,j)=>{
   const p=frames[index].posture,q=projectReference(referencePose(clockPhase(tick+j),yaw)),mid=(a,b)=>[(q[a][0]+q[b][0])/2,(q[a][1]+q[b][1])/2];
   const from=[p.center.slice(0,2),p.center.slice(2,4),...[0,1,2,3].map(k=>p.soles.slice(k*2,k*2+2)),faceCenter(poses[index].points)];
   const to=[mid(11,12),mid(23,24),q[29],q[31],q[30],q[32],faceCenter(q)];
   const weight=[2*torsoWeight,4*torsoWeight,...p.visibility.map(v=>v>=.6?v:0),faceWeight],sum=weight.reduce((a,b)=>a+b);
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
 /** Does the whole person jump up, down or sideways more than one outfit change may? */
 const shifts=(p,q)=>[Math.abs(q.sole-p.sole)/G.soleMax,Math.abs(q.crown-p.crown)/G.crownMax,Math.abs(q.headX-p.headX)/G.headXMax];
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
 // Count a little early: a value resting on the limit can round past it in the check.
 const over=m=>[+(m.footResidual>M.footP95*SAFE),+(m.leanResidual>M.leanP95*SAFE),+(m.torsoResidual>M.torsoP95*SAFE)];
 const cost=m=>(m.footResidual/M.footP95)**2+(m.leanResidual/M.leanP95)**2+(m.torsoResidual/M.torsoP95)**2;

 /** Directions where some moment of the stride was photographed too rarely to stay
  * on the beat: a few cuts may then break the rhythm, as few as the search can find. */
 let sparse=false;
 function node(indices,transforms,step,yaw,fresh,strict=fresh){
  const tick=step*3,rows=indices.map(i=>frames[i]);
  // Generated and sharpened photographs differ in face and outline, so one outfit never mixes them.
  if(new Set(indices.map(i=>library.get(i))).size>1)return;
  if(indices.some(i=>!library.has(i)||fits[i].uncertain||fits[i].error>.4||Math.abs(frames[i].yaw-yaw)>5||!frames[i].posture))return;
  if(!validSourceRun(rows,schedule.maxSourceStep,true)||blockHeld(rows[0].clip,rows[0].sourceFrame,rows[2].sourceFrame,yaw))return;
  const phases=[0,1,2].map(j=>clockPhase(tick+j));
  const lag=timed(yaw)&&indices.every(i=>strides.photos[i]!==undefined)?indices.map((i,j)=>strideLag(strides.photos[i],phases[j])):undefined;
  const offBeat=timed(yaw)&&(!lag||Math.abs(lag[1])>R.lagMax||rows.some((f,j)=>j&&f.sourceFrame-rows[j-1].sourceFrame!==1));
  if(strict&&timed(yaw)){
   if(offBeat&&(!sparse||!lag||Math.abs(lag[1])>R.lagMax*SPARE||rows[2].sourceFrame<rows[0].sourceFrame))return;
   // Seen from the front, a step landing across the midline reads as the other foot.
   if(Math.abs(yaw)<=FRONT&&indices.reduce((sum,i)=>sum+footGap(i),0)/3<MIN_FOOT_GAP)return;
  }
  const checks=indices.map((i,j)=>planner.inspect(i,tick+j,yaw));
  if(checks.some(c=>c.oppositeFits)||checks.reduce((s,c)=>s+c.direct,0)/3>.4)return;
  const direct=checks.reduce((s,c)=>s+c.direct,0)/3;
  const phaseError=Math.max(...indices.map((i,j)=>Math.abs(((fits[i].phase-phases[j]+.5)%1+1)%1-.5)));
  // A foreshortened front view can fit an unrelated moment of the stride.
  if(strict&&!timed(yaw)&&phaseError>MAX_PHASE_ERROR)return;
  return place({indices,step,look:look(indices[0]),backward:rows[2].sourceFrame<rows[0].sourceFrame,direct,phaseError,lag,phases,fresh,odd:+offBeat},transforms,yaw);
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
   score+=cost(m)+(f.residual/U.withinP95)**2;bad=bad.map((n,a)=>n+over(m)[a]);slowFace+=+(f.residual>U.withinP95*SAFE);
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
  const leap=+(strict&&Math.abs(jump)>R.jumpMax);if(leap&&!sparse)return;
  return {score:cost(m)+(f.residual/U.cutP95)**2+jump*jump*RHYTHM,jump:Math.abs(jump),leap,rewind:+(jump+1<-REWIND_TICKS),bad:over(m),slowFace:+(f.residual>U.cutP95*SAFE)};
 }
 const reused=(a,b,apart)=>a.indices.some((x,i)=>b.indices.some((y,j)=>x===y&&apart+j-i<MIN_REUSE_FRAMES));

 function installedEdit(yaw){
  const baked=schedule.registration.photoTransforms[yaw];
  const ordered=schedule.directions[yaw].map((entry,step)=>node(expand(entry),baked.slice(step*3,step*3+3),step,yaw,false));
  return ordered.every(Boolean)?{ordered}:undefined;
 }
 /** Yields finished edits one after another, each from another starting point. */
 function* search(yaw){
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
   // The same photographs join some neighbours by the feet and others by the torso.
   const options=runs.flatMap(run=>(repair?PLACED.slice(0,3):PLACED).flatMap(w=>[0,.5,1].map(part=>settle(node(run,level(run,fit(run,step*3,yaw,...w),step,yaw,target,part),step,yaw,true))).filter(Boolean).sort((a,b)=>a.score+a.rise-b.score-b.rise).slice(0,1)).sort((a,b)=>a.score+a.rise-b.score-b.rise).slice(0,repair?1:PLACED.length));
   // Many near-identical runs of one walker only multiply the search.
   const perLook=new Map(),best=options.sort((a,b)=>a.score+a.rise-b.score-b.rise).filter(n=>{const c=perLook.get(n.look)??0;perLook.set(n.look,c+1);return c<PER_LOOK;});
   return kept?[kept,...best]:best;
  });
  if(process.env.DEBUG)console.log(yaw,'looks per step',pools.map(p=>new Set(p.map(n=>n.look)).size).join(' '));
  const empty=pools.flatMap((p,i)=>p.length?[]:[i]);if(empty.length){console.log(yaw,'no candidates at steps',empty);return;}
  const edges=new Map(),edge=(a,b)=>{let row=edges.get(a);if(!row)edges.set(a,row=new Map());if(!row.has(b)){const e=join(a,b,yaw,!repair),p=a.extents[2],q=b.extents[0];row.set(b,e&&{...e,far:+(Math.max(...shifts(p,q))>.95),score:e.score+((q.sole-p.sole)**2+(q.crown-p.crown)**2*.6)/LEVEL**2*HEIGHT});}return row.get(b);};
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
    if(!next.length){
     if(repair){console.log(yaw,'stopped at step',s);return;}
     // Every way on is closed: hand over what fits so far and let polish mend the rest.
     return loopFrom([...beam[0].path,...Array.from({length:steps-s},(_,k)=>pool(s+k)[0])],rotation,s);
    }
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
   return loopFrom(beam[0].path,rotation,steps);
  }
  function loopFrom(path,rotation,reached){const ordered=Array(steps);path.forEach((n,i)=>{ordered[(i+rotation)%steps]=n;});return {ordered,reached};}
  /** The search above fills the loop from one end, so its last strides are left with
   * whatever still fits, or with joins that do not fit at all. Swap one or two cuts at
   * a time over the closed loop instead, accepting a worse edit less and less often,
   * until every join fits and steps back and repeated orders are rare. */
  function polish(ordered,tries,hot,seed){
   const ids=new Map(),id=n=>{if(!ids.has(n.look))ids.set(n.look,ids.size);return ids.get(n.look);};
   for(const pool of pools)for(const n of pool)n.id=id(n);
   const at=i=>(i+steps)%steps,size=ids.size;
   /** Rules this cut breaks with its neighbours; a finished edit breaks none. */
   const clashes=(loop,i)=>{
    const n=loop[i];let count=+!edge(loop[at(i-1)],n)+ +!edge(n,loop[at(i+1)]);
    for(let d=1;d<MIN_LOOK_GAP;d++)count+=+(loop[at(i+d)].id===n.id)+ +(loop[at(i-d)].id===n.id);
    for(let d=1;d<=lookback;d++){const a=loop[at(i-d)],b=loop[at(i+d)];count+=+(a.id===n.id&&reused(a,n,d*3))+ +(b.id===n.id&&reused(n,b,d*3));}
    return count;
   };
   const total=loop=>{
    const looks=new Uint8Array(size),orders=new Uint8Array(size*size),photos=new Map(),bad=[0,0,0];let sum=0,cut=0,slow=0,rewinds=0,repeats=0,late=0,uneven=0,odd=0,far=0;
    loop.forEach((n,i)=>{
     const next=loop[at(i+1)],e=edge(n,next),order=n.id*size+next.id;
     sum+=n.score+n.rise+looks[n.id]++*.35+orders[order]*PAIR;repeats+=+(orders[order]++>0);late+=Math.abs(n.lag?.[1]??0);slow+=n.slowFace;
     if(!repair)odd+=n.odd;
     if(e){sum+=e.score;odd+=e.leap;far+=e.far;rewinds+=e.rewind;uneven+=e.jump;cut+=e.slowFace;}
     for(let a=0;a<3;a++)bad[a]+=n.bad[a]+(e?.bad[a]??0);
     for(let d=MIN_LOOK_GAP;d<=RECENT;d++)if(loop[at(i-d)].id===n.id)sum+=(RECENT+1-d)/RECENT*4;
     for(const index of n.indices){const c=photos.get(index)??0;sum+=c*PHOTO;photos.set(index,c+1);}
    });
    const past=limits=>limits.reduce((a,v)=>a+Math.max(0,v),0);
    // Where few outfits were photographed, repeating an order beats a broken step.
    const excess=past([...bad.map((v,a)=>v-budget[a]),cut-cutBudget,slow-stepBudget,...(timed(yaw)?[rewinds-R.rewinds,late-steps*R.lagMean*.97,uneven-steps*R.jumpMean*.97]:[])]),dull=past([repeats-Math.floor(steps*REPEATS),Math.max(...looks)-Math.floor(steps*SHARE)]);
    return {score:sum+(excess+odd)*OVER+far*FAR+dull*DULL,excess,far,used:{odd,far,bad,cut,slow,rewinds,late:late/steps,uneven:uneven/steps,repeats,most:Math.max(...looks),sum}};
   };
   const random=dice(seed);
   // Halved because both cuts of a pair report the same clash.
   let loop=[...ordered],broken=loop.reduce((sum,_,i)=>sum+clashes(loop,i),0)/2,now=total(loop).score+broken*BROKEN,best={loop,score:now,broken};
   for(let k=0;k<tries;k++){
    const heat=hot*(.05/hot)**(k/tries),first=Math.floor(random()*steps),trial=[...loop];let left=broken;
    for(const i of random()<PAIRED?[first,at(first+1)]:[first]){left-=clashes(trial,i);trial[i]=pools[i][Math.floor(random()*pools[i].length)];left+=clashes(trial,i);}
    if(left>broken+1)continue;
    const then=total(trial).score+left*BROKEN;
    if(then<now||random()<Math.exp((now-then)/heat)){loop=trial;now=then;broken=left;if(now<best.score)best={loop,score:now,broken};}
   }
   const end=total(best.loop);
   if(process.env.DEBUG)console.log(yaw,'polished',JSON.stringify({broken:best.broken,...end.used}),'at',best.loop.flatMap((n,i)=>clashes(best.loop,i)?[`${i}:${n.look}${edge(n,best.loop[at(i+1)])?'':' x'}`]:[]).join(' '));
   return {ordered:best.loop,broken:best.broken+end.excess,far:end.far,score:best.score};
  }
  /** Move, resize and tilt each cut a little towards its neighbours. The moved cuts
   * become new candidates: photographs that nearly joined may now join. */
  function mend(ordered){
   const loop=[...ordered],over=(v,limit)=>Math.max(0,v/limit-1);
   const strain=(a,b)=>{
    const m=measureMotion(a.postures[2],b.postures[0],a.phases[2],b.phases[0],yaw),f=measureFace(a.faces[2],b.faces[0],a.phases[2],b.phases[0],yaw),hip=Math.abs(b.postures[0].center[2]-a.postures[2].center[2])*512;
    return cost(m)+(f.residual/U.cutP95)**2+over(m.footResidual,B.footMax*.98)*150+over(hip,B.hipMax*.98)*60+(over(m.footResidual,M.footP95*.98)+over(m.leanResidual,M.leanP95*.98)+over(m.torsoResidual,M.torsoP95*.98))*20+over(f.residual,U.cutMax*.98)*100+shifts(a.extents[2],b.extents[0]).reduce((sum,v)=>sum+over(v,.93),0)*60+((b.extents[0].sole-a.extents[2].sole)**2+(b.extents[0].crown-a.extents[2].crown)**2*.6)/LEVEL**2*HEIGHT;
   };
   for(let pass=0,moved=true;moved&&pass<25;pass++){
    moved=false;
    for(let i=0;i<steps;i++){
     const a=loop[(i+steps-1)%steps],b=loop[(i+1)%steps],worth=n=>n.score+n.rise+n.bad.reduce((x,v)=>x+v,0)*20+strain(a,n)+strain(n,b);
     let best=loop[i],least=worth(best)-.01;
     for(const d of [1,4])for(const [k,r,x,y] of [[0,0,1,0],[0,0,-1,0],[0,0,0,1],[0,0,0,-1],[.003,0,0,0],[-.003,0,0,0],[0,.003,0,0],[0,-.003,0,0]]){
      const transforms=loop[i].transforms.map(t=>({scale:t.scale*(1+k*d),rotation:t.rotation+r*d,dx:t.dx+x*d,dy:t.dy+y*d}));
      if(transforms.some(t=>t.scale<.9||t.scale>1.08||Math.abs(t.rotation)>Math.PI/45||Math.abs(t.dx)>30||Math.abs(t.dy)>30))continue;
      const next=settle(place(loop[i],transforms,yaw));if(!next)continue;
      const w=worth(next);if(w<least){least=w;best=next;}
     }
     if(best!==loop[i]){loop[i]=best;moved=true;}
    }
   }
   loop.forEach((n,i)=>{if(!pools[i].includes(n))pools[i].push(n);});
   return loop;
  }
  const results=[];
  if(refine){if(installedCuts.some(n=>!n)){console.log(yaw,'the installed edit does not keep every rule yet: search without --refine first');return;}results.push({ordered:installedCuts,reached:steps});}
  else for(const rotation of repair?[0]:[0,33,66]){const r=from(rotation);if(r)results.push(r);}
  results.sort((a,b)=>b.reached-a.reached);
  if(repair){if(results.length)yield results[0];return;}
  for(let start=0;start<STARTS;start++){
   let found=polish(results[start%results.length].ordered,TRIES,refine?1.5:6,start*100+1);
   for(let round=0;round<ROUNDS*(sparse?2:1)&&(sparse||found.broken||found.far);round++){const next=polish(mend(found.ordered),TRIES/3,3,start*100+round+2);if(next.score<found.score)found=next;}
   if(!found.broken)yield found;
  }
 }
 /** The best of the first edits that also share one floor; otherwise the best edit. */
 function choose(yaw){
  const edits=[];
  for(const {ordered,score=0} of alignOnly?[installedEdit(yaw)].filter(Boolean):search(yaw)){
   const cuts=align(ordered,yaw);if(!cuts)continue;
   edits.push({ordered:cuts,score,level:summarizeGround(cuts.flatMap(cut=>cut.extents)).pass,miss:Math.max(...cuts.flatMap((cut,i)=>shifts(cut.extents[2],cuts[(i+1)%steps].extents[0])))});
   if(edits.filter(e=>e.level).length===ENOUGH)break;
  }
  return edits.sort((a,b)=>b.level-a.level||(a.level?a.score-b.score:a.miss-b.miss))[0];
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
  const own=(cut,i)=>{const m=miss(cut,i);return cut.score*GATE+(m.sole**2*feet+m.crown**2*.6+m.headX**2*.4+m.feetX**2*.3)/LEVEL**2;};
  let press=3,feet=1;const past=(v,limit)=>Math.max(0,Math.abs(v)-limit*.9)**2*press;
  const jump=(a,b)=>{const p=a.extents[2],q=b.extents[0],sole=q.sole-p.sole,crown=q.crown-p.crown,head=q.headX-p.headX;return ((sole**2+past(sole,G.soleMax))*feet+crown**2*.6+head**2*.6+past(crown,G.crownMax)+past(head,G.headXMax))/LEVEL**2;};
  const tally=(...parts)=>{const t=[0,0,0,0,0];for(const p of parts){p.bad.forEach((v,a)=>t[a]+=v);t[p.cut===undefined?4:3]+=p.slowFace;}return t;};
  const link=(a,b)=>{const e=join(a,b,yaw);return e&&{...e,cut:true,total:e.score*GATE+jump(a,b)};};
  /** The same photographs resized, tilted and moved together, if every rule still holds.
   * Older edits hold a few outfits outside the range below: moving one brings it back in. */
  const shift=(cut,{k,r,x,y})=>{
   const transforms=cut.transforms.map(v=>({scale:Math.max(.9,Math.min(1.08,v.scale))*k,rotation:clamp(v.rotation,Math.PI/45)+r,dx:clamp(v.dx,30)+x,dy:clamp(v.dy,30)+y}));
   if(transforms.some(v=>v.scale<.9||v.scale>1.08||Math.abs(v.rotation)>Math.PI/45||Math.abs(v.dx)>30||Math.abs(v.dy)>30))return;
   const next=place(cut,transforms,yaw);
   return next&&{...next,extents:cut.indices.map((index,j)=>photoExtent(outlines.photos[index],transforms[j]))};
  };
  let links=cuts.map((cut,i)=>link(cut,cuts[(i+1)%cuts.length]));
  if(links.some(e=>!e))return;
  const limit=[...Array(3).fill(Math.floor(period*.05)),Math.floor(steps*.05),Math.floor(steps*2*.05)],used=tally(...cuts.map(({bad,slowFace})=>({bad,slowFace})),...links);
  const before=summarizeGround(cuts.flatMap(cut=>cut.extents));
  // Press harder while any single cut still jumps past a limit.
  for(press of [3,30,300]){
  if(press>3&&summarizeGround(cuts.flatMap(cut=>cut.extents)).pass)break;
  links=cuts.map((cut,i)=>link(cut,cuts[(i+1)%cuts.length]));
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
     const next=shift(cut,s);if(!next)continue;
     const a=link(cuts[h],next),b=link(next,cuts[k]);if(!a||!b)continue;
     const removed=tally({bad:cut.bad,slowFace:cut.slowFace},links[h],links[i]),added=tally({bad:next.bad,slowFace:next.slowFace},a,b);
     const total=used.map((v,x)=>v-removed[x]+added[x]);if(total.some((v,x)=>v>limit[x]&&v>used[x]))continue;
     const gain=own(cut,i)+links[h].total+links[i].total-own(next,i)-a.total-b.total;
     if(gain>best.gain)best={gain,next,a,b,total};
    }
    if(best.next){cuts[i]=best.next;links[h]=best.a;links[i]=best.b;best.total.forEach((v,x)=>used[x]=v);moved=true;}
   });
  }}
  // Feet matter most here: a shoe that hovers shows more than hair at another height.
  const level=()=>summarizeGround(cuts.flatMap(cut=>cut.extents)).pass;
  if(alignOnly||!level()){feet=FEET;for(let seed=1;seed<=SETTLES;seed++){settle(seed);if(level())break;}}
  /** An outfit cannot move far while its neighbours stay put. Move short runs together
   * and sometimes accept a step back, but never leave the limits; keep the best loop. */
  function settle(seed){
   const random=dice(seed),pull=size=>(random()+random()-1)*size,excess=counts=>counts.reduce((x,v,i)=>x+Math.max(0,v-limit[i]),0)*OVER,sum=()=>cuts.reduce((x,cut,i)=>x+own(cut,i)+links[i].total,0)+excess(used);
   press=30;links=cuts.map((cut,i)=>link(cut,cuts[(i+1)%steps]));
   let cost=sum(),best={cost,cuts:[...cuts],used:[...used]};
   for(let n=0;n<KICKS;n++){
    const heat=HOT*(COLD/HOT)**(n/KICKS),size=random()<.6?1:1+Math.floor(random()*6),reach=random()<.5?1:.25,kind=random(),first=Math.floor(random()*steps);
    const s={k:1,r:0,x:0,y:0};
    if(kind<.35)s.y=pull(14*reach);else if(kind<.6)s.x=pull(14*reach);else if(kind<.75)s.k+=pull(.03*reach);else if(kind<.85)s.r=pull(.03*reach);
    else Object.assign(s,{k:1+pull(.02*reach),r:pull(.015*reach),x:pull(8*reach),y:pull(8*reach)});
    const ids=Array.from({length:size},(_,j)=>(first+j)%steps),before=(first+steps-1)%steps,made=[],fresh=[];
    for(const id of ids){const next=shift(cuts[id],s);if(!next)break;made.push(next);}
    if(made.length<size)continue;
    const chain=[cuts[before],...made,cuts[(first+size)%steps]],seams=[before,...ids];
    for(let j=0;j<=size;j++){const e=link(chain[j],chain[j+1]);if(!e)break;fresh.push(e);}
    if(fresh.length<=size)continue;
    const plain=list=>list.map(({bad,slowFace})=>({bad,slowFace})),removed=tally(...plain(ids.map(id=>cuts[id])),...seams.map(id=>links[id])),added=tally(...plain(made),...fresh);
    const total=used.map((v,x)=>v-removed[x]+added[x]);if(total.some((v,x)=>v>limit[x]&&v>used[x]))continue;
    const change=made.reduce((x,m,j)=>x+own(m,ids[j])-own(cuts[ids[j]],ids[j]),0)+fresh.reduce((x,e,j)=>x+e.total-links[seams[j]].total,0)+excess(total)-excess(used),spent=total.reduce((x,v,j)=>x+v-used[j],0);
    const worse=change+PRICE*spent;if(worse>0&&random()>=Math.exp(-worse/heat))continue;
    made.forEach((m,j)=>cuts[ids[j]]=m);fresh.forEach((e,j)=>links[seams[j]]=e);total.forEach((v,x)=>used[x]=v);cost+=change;
    if(cost<best.cost-1e-6)best={cost,cuts:[...cuts],used:[...used]};
   }
   best.cuts.forEach((cut,i)=>cuts[i]=cut);best.used.forEach((v,x)=>used[x]=v);
  }
  const after=summarizeGround(cuts.flatMap(cut=>cut.extents));
  const round=q=>Object.fromEntries(Object.entries(q).map(([key,v])=>[key,typeof v==='number'?+v.toFixed(1):v]));
  console.log(yaw,'ground before',JSON.stringify(round(before)));console.log(yaw,'ground after ',JSON.stringify(round(after)),'over P95',used.join(),'of',limit.join());
  return cuts;
 }
 const result=structuredClone(schedule);result.reviewPolicy=audits;let failed=false;
 result.groundReview={version:'photo-outline-ground-v1',yaws:[...new Set([...(schedule.groundReview?.yaws??[]),...yaws])].sort((a,b)=>a-b),exceptions:{...schedule.groundReview?.exceptions},averages:{...schedule.groundReview?.averages}};
 result.rhythmReview={version:'measured-stride-v2',yaws:[...new Set([...(schedule.rhythmReview?.yaws??[]),...(alignOnly||repair?[]:yaws.filter(timed))])].sort((a,b)=>a-b),exceptions:{...schedule.rhythmReview?.exceptions}};
 for(const yaw of yaws){
  sparse=false;let found=choose(yaw);
  if(!found&&!repair&&!alignOnly&&timed(yaw)){console.log(yaw,'too few photographs to keep every cut on the beat; looking for the fewest exceptions');sparse=true;found=choose(yaw);}
  if(!found){failed=true;console.error(yaw,'no edit passes every gate');continue;}
  const ground=summarizeGround(found.ordered.flatMap(cut=>cut.extents),Infinity);
  if(ground.jumps)result.groundReview.exceptions[yaw]=ground.jumps;else delete result.groundReview.exceptions[yaw];
  const above=['soleMean','crownMean','headXMean'].filter(key=>ground[key]>G[key]).map(key=>[key,Math.ceil(ground[key]*10)/10]);
  if(above.length)result.groundReview.averages[yaw]=Object.fromEntries(above);else delete result.groundReview.averages[yaw];
  if(ground.jumps||above.length)console.error(yaw,`${ground.jumps} outfit changes jump past GROUND_LIMITS${above.length?` and ${above.map(([key,v])=>`${key} is ${v}`).join(', ')}`:''}; recorded in groundReview, review them before install`);
  const mean=key=>+(found.ordered.reduce((s,n)=>s+n[key],0)/steps).toFixed(3);
  const counts={};for(const n of found.ordered)counts[n.look]=(counts[n.look]??0)+1;
  if(result.rhythmReview.yaws.includes(yaw)){const shown=found.ordered.flatMap(n=>n.indices),rhythm=summarizeRhythm(shown.map(i=>strides.photos[i]),shown.map(i=>frames[i].sourceFrame),sparse?Infinity:alignOnly||repair?schedule.rhythmReview?.exceptions[yaw]:0);console.log(yaw,'rhythm',JSON.stringify(rhythm));if(sparse)result.rhythmReview.exceptions[yaw]=rhythm.offBeat;else if(!alignOnly&&!repair)delete result.rhythmReview.exceptions[yaw];if(!rhythm.pass)console.error(yaw,'the walk still loses the beat: check-motion will reject this edit');}
  console.log(yaw,JSON.stringify({direct:mean('direct'),phaseError:mean('phaseError'),backward:found.ordered.filter(n=>n.backward).length,replaced:found.ordered.filter(n=>n.fresh).length,looks:Object.keys(counts).length,photos:new Set(found.ordered.flatMap(n=>n.indices)).size,orders:new Set(found.ordered.map((n,i)=>`${n.look}>${found.ordered[(i+1)%steps].look}`)).size}),Object.entries(counts).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${k}:${v}`).join(' '));
  result.directions[yaw]=found.ordered.map(({indices:[a,b,c]})=>b===a+1&&c===b+1?a:[a,b,c]);
  result.registration.photoTransforms[yaw]=found.ordered.flatMap(n=>n.transforms);
 }
 if(failed)process.exitCode=1;else fs.writeFileSync(output,JSON.stringify(result)+'\n');
}finally{await server.close();}
