import {expect,test} from 'vitest';
import manifest from './assets/quality/manifest.json';
import outlines from './photo-outlines.json';
import schedule from './reference-schedule.json';
import {GROUND_LIMITS,photoExtent,summarizeGround,type Outline} from './ground-line';
import type {PhotoTransform} from './photo-registration';

const photos:Record<string,Outline>=outlines.photos,directions:Record<string,(number|number[])[]>=schedule.directions;
const transforms:Record<string,PhotoTransform[]>=schedule.registration.photoTransforms,exceptions:Record<string,number>=schedule.groundReview.exceptions,averages:Record<string,Partial<Record<keyof typeof GROUND_LIMITS,number>>>=schedule.groundReview.averages;
const loop=(yaw:number)=>directions[yaw].flatMap(cut=>typeof cut==='number'?[cut,cut+1,cut+2]:cut).map((index,i)=>photoExtent(photos[index],transforms[yaw][i]));

test('every final photograph has a measured outline',()=>{
 expect(outlines.assetVersion).toBe(manifest.assetVersion);
 expect(manifest.frames.every(row=>photos[row.index]?.soles.length&&photos[row.index].crown.length)).toBe(true);
});
test.each(schedule.groundReview.yaws)('outfits share one floor and head height at %i°',yaw=>{
 const quality=summarizeGround(loop(yaw),exceptions[yaw],averages[yaw]);
 expect(quality.pass,JSON.stringify(quality)).toBe(true);
});
test('every direction is reviewed and only recorded averages exceed the limit',()=>{
 expect(schedule.groundReview.yaws).toEqual(Object.keys(directions).map(Number).sort((a,b)=>a-b));
 for(const recorded of Object.values(averages))for(const [key,value] of Object.entries(recorded))expect(value).toBeGreaterThan(GROUND_LIMITS[key as keyof typeof GROUND_LIMITS]);
});
test('a person standing higher than the others is reported',()=>{
 const level=Array.from({length:30},()=>({sole:717,crown:92,headX:256}));
 expect(summarizeGround(level).pass).toBe(true);
 const raised=level.map((e,i)=>i>=12&&i<15?{...e,sole:700}:e);
 expect(summarizeGround(raised)).toMatchObject({jumps:2,pass:false});
 expect(summarizeGround(raised,2).pass).toBe(true);
 expect(summarizeGround(raised,1).pass).toBe(false);
 const swaying=level.map((e,i)=>Math.floor(i/3)%2?{...e,sole:712}:e);
 expect(summarizeGround(swaying)).toMatchObject({jumps:0,soleMean:5,pass:false});
 expect(summarizeGround(swaying,0,{soleMean:5}).pass).toBe(true);
 expect(summarizeGround(swaying,0,{soleMean:4.9}).pass).toBe(false);
});
test('tilting a photograph finds the shoe edge that becomes lowest',()=>{
 const outline={soles:[[226,717],[286,717]],crown:[[256,92]],head:[256,120]};
 expect(photoExtent(outline,{scale:1,rotation:.05,dx:0,dy:0}).sole).toBeGreaterThan(718);
 expect(photoExtent(outline,{scale:1,rotation:0,dx:0,dy:-9})).toMatchObject({sole:708,crown:83});
});
