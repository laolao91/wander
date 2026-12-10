export type CheckName = 'route' | 'poi' | 'food' | 'wiki' | 'map'
export function evaluate(
  name: CheckName,
  status: number,
  contentType: string,
  body: string,
): { ok: boolean; message: string }
