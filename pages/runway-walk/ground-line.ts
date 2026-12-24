import {projectReference,referencePose} from './gait-reference';
import {transformPhotoPoint,type PhotoTransform} from './photo-registration';

/** Where the visible shoes and hair end, in the 512×768 tile. Joint landmarks
 * can match while thick soles, wide hems or camera height make the whole person
 * hover or sink, so these are measured from the photograph's outline instead. */
export type Outline={soles:number[][];crown:number[][];head:number[]};
export type Extent={sole:number;crown:number;headX:number};
/** Allowed change where one outfit replaces another, in tile pixels. */
export const GROUND_LIMITS={soleMean:4,soleMax:12,crownMean:4.5,crownMax:16,headXMean:4,headXMax:10} as const;

export function photoExtent(outline:Outline,transform:PhotoTransform):Extent{
 const place=([x,y]:number[])=>{const p=transformPhotoPoint([x/512,y/768],transform);return [p[0]*512,p[1]*768];};
 return {sole:Math.max(...outline.soles.map(p=>place(p)[1])),crown:Math.min(...outline.crown.map(p=>place(p)[1])),headX:place(outline.head)[0]};
}
/** Height of the lower reference foot: a front foot lands nearer the camera. */
export function referenceGround(phase:number,yaw:number){
 const joints=projectReference(referencePose(phase,yaw));
 return Math.max(...[29,30,31,32].map(j=>joints[j][1]*768));
}
/** Include the loop's last-to-first cut. Movement inside one outfit is real.
 * `exceptions` is the number of cuts recorded as jumping past a maximum in a direction
 * where the photographs cannot be brought closer within the motion limits. `averages`
 * holds the averages recorded where even those stay above the limit. */
export function summarizeGround(extents:readonly Extent[],exceptions=0,averages:Partial<Record<keyof typeof GROUND_LIMITS,number>>={},appearance=3){
 const cuts=extents.flatMap((now,i)=>{
  if(i%appearance)return [];
  const last=extents[(i+extents.length-1)%extents.length];
  return [{sole:Math.abs(now.sole-last.sole),crown:Math.abs(now.crown-last.crown),headX:Math.abs(now.headX-last.headX)}];
 });
 const mean=(key:keyof Extent)=>cuts.reduce((sum,cut)=>sum+cut[key],0)/cuts.length,max=(key:keyof Extent)=>Math.max(...cuts.map(cut=>cut[key]));
 const quality={soleMean:mean('sole'),soleMax:max('sole'),crownMean:mean('crown'),crownMax:max('crown'),headXMean:mean('headX'),headXMax:max('headX')};
 const jumps=cuts.filter(cut=>cut.sole>GROUND_LIMITS.soleMax||cut.crown>GROUND_LIMITS.crownMax||cut.headX>GROUND_LIMITS.headXMax).length;
 return {...quality,jumps,pass:jumps<=exceptions&&(['soleMean','crownMean','headXMean'] as const).every(key=>quality[key]<=(averages[key]??GROUND_LIMITS[key]))};
}
