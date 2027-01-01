export const PROCESS_STEPS = [
  { id: 'skeleton', label: 'Joints' },
  { id: 'silhouette', label: 'Silhouette' },
  { id: 'soles', label: 'Feet' },
  { id: 'glass', label: 'Glass' },
  { id: 'interact', label: 'Final' },
] as const;
export type ProcessStage = typeof PROCESS_STEPS[number]['id'];
export function stageLayers(stage: ProcessStage) {
  return {
    joints: stage === 'skeleton',
    soles: stage === 'skeleton',
    far: stage === 'glass' || stage === 'interact',
    legs: stage !== 'skeleton',
    feet: stage === 'soles' || stage === 'glass' || stage === 'interact',
    glass: stage === 'glass' || stage === 'interact',
  };
}
