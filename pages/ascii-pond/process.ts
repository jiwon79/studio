export const PROCESS_STEPS = [
  { id: 'motion', label: '01 Path' },
  { id: 'spine', label: '02 Spine' },
  { id: 'body', label: '03 Body' },
  { id: 'pixels', label: '04 Pixels' },
  { id: 'ascii', label: '05 Characters' },
  { id: 'depth', label: '06 Depth' },
] as const;
export type ProcessStage = typeof PROCESS_STEPS[number]['id'];
export function isProcessStage(value: string | null): value is ProcessStage {
  return PROCESS_STEPS.some(step => step.id === value);
}
export function processView(stage: ProcessStage) {
  return { mode: ({ motion: 'path', spine: 'spine', body: 'low-poly', pixels: 'pixels', ascii: 'ascii', depth: 'ascii' } as const)[stage], depth: stage === 'depth' };
}
