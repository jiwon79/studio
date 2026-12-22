import {expect,test} from 'vitest';
import data from './angles.json';
import schedule from './reference-schedule.json';
import strides from './photo-strides.json';
import {clockPhase} from './reference-clock';
import {summarizeRhythm} from './stride-rhythm';

const phases:Record<string,number>=strides.photos,directions:Record<string,(number|number[])[]>=schedule.directions;
const loop=(yaw:number)=>directions[yaw].flatMap(cut=>typeof cut==='number'?[cut,cut+1,cut+2]:cut);
const steady=Array.from({length:300},(_,tick)=>clockPhase(tick)),source=steady.map((_,tick)=>tick);

test.each([-5,0,5])('the walk keeps stepping forwards at %i°',yaw=>{
 expect(strides.assetVersion).toBe(data.assetVersion);
 const photos=loop(yaw);
 expect(photos.filter(index=>phases[index]===undefined)).toEqual([]);
 const quality=summarizeRhythm(photos.map(index=>phases[index]),photos.map(index=>data.frames[index].sourceFrame));
 expect(quality.pass,JSON.stringify(quality)).toBe(true);
});
test('a foot put down twice and a skipped source photograph are reported',()=>{
 expect(summarizeRhythm(steady,source)).toMatchObject({rewinds:0,unevenCuts:0,pass:true});
 const late=steady.map((phase,tick)=>tick>=150&&tick<153?phase-.2:phase);
 expect(summarizeRhythm(late,source)).toMatchObject({rewinds:1,pass:false});
 expect(summarizeRhythm(steady,source.map(tick=>tick>149?tick+1:tick))).toMatchObject({rewinds:0,unevenCuts:0});
 expect(summarizeRhythm(steady,source.map(tick=>tick>150?tick+1:tick))).toMatchObject({unevenCuts:1,pass:false});
});
