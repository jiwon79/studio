import {CYCLE_FRAMES,clockPhase} from './reference-clock';

/** Does the walk keep stepping forwards when one outfit replaces another?
 * Uses the stride moment measured from the walkers themselves, because joints
 * can look close to the mannequin while the same foot is put down twice.
 * Units are display ticks (1/25 s); a steady walk advances one tick per tick. */
export const RHYTHM_LIMITS={lagMean:1,lagMax:3.5,jumpMean:1.5,jumpMax:4.5,rewinds:8,unevenCuts:0} as const;
/** A cut that steps back by more than one tick visibly repeats part of a step. */
export const REWIND_TICKS=1;
const signed=(phase:number)=>((phase+.5)%1+1)%1-.5;

/** How far a photograph is ahead of (+) or behind (−) the clock, in ticks. */
export const strideLag=(stride:number,phase:number)=>signed(stride-phase)*CYCLE_FRAMES;
/** Extra (+) or missing (−) movement between two consecutive photographs. */
export const strideJump=(previousLag:number,lag:number)=>signed((lag-previousLag)/CYCLE_FRAMES)*CYCLE_FRAMES;

/** `exceptions` is the number of cuts recorded as unavoidable for a direction whose
 * photographs leave a moment of the stride almost empty. Every average still applies. */
export function summarizeRhythm(strides:readonly number[],sourceFrames:readonly number[],exceptions=0,appearance=3){
 const lags=strides.map((stride,tick)=>strideLag(stride,clockPhase(tick))),cuts=lags.length/appearance;
 const lag:number[]=[],jump:number[]=[];let unevenCuts=0,offBeat=0;
 for(let cut=0;cut<cuts;cut++){
  const start=cut*appearance;
  lag.push(Math.abs(lags[start+(appearance>>1)]));
  jump.push(strideJump(lags[(start+lags.length-1)%lags.length],lags[start]));
  let uneven=false;for(let i=1;i<appearance;i++)uneven||=sourceFrames[start+i]-sourceFrames[start+i-1]!==1;
  unevenCuts+=+uneven;offBeat+=+(uneven||lag[cut]>RHYTHM_LIMITS.lagMax||Math.abs(jump[cut])>RHYTHM_LIMITS.jumpMax);
 }
 const mean=(values:number[])=>values.reduce((a,b)=>a+Math.abs(b),0)/values.length;
 const quality={lagMean:mean(lag),lagMax:Math.max(...lag),jumpMean:mean(jump),jumpMax:Math.max(...jump.map(Math.abs)),rewinds:jump.filter(v=>v+1<-REWIND_TICKS).length,unevenCuts,offBeat};
 return {...quality,pass:offBeat<=exceptions&&(['lagMean','jumpMean','rewinds'] as const).every(key=>quality[key]<=RHYTHM_LIMITS[key])};
}
