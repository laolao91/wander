export type CheckName = 'route' | 'poi' | 'food' | 'wiki' | 'map'
export function evaluate(
  name: CheckName,
  status: number,
  contentType: string,
  body: string,
  otherBody?: string,
): { ok: boolean; message: string }
export function checkUrl(base: string, path: string): string
export function foodPath(): string
