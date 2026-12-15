/**
 * Recursively converts Firestore Timestamp / Date objects into plain ISO strings
 * so records can be safely passed from Next.js Server Components / Actions to Client Components.
 */
export function serializeFirestoreData(obj: any): any {
  if (obj === null || obj === undefined) return obj;

  if (typeof obj.toDate === 'function') {
    return obj.toDate().toISOString();
  }
  if (typeof obj.toMillis === 'function') {
    return new Date(obj.toMillis()).toISOString();
  }
  if (typeof obj === 'object' && '_seconds' in obj && '_nanoseconds' in obj) {
    return new Date(obj._seconds * 1000 + obj._nanoseconds / 1_000_000).toISOString();
  }
  if (obj instanceof Date) {
    return obj.toISOString();
  }
  if (Array.isArray(obj)) {
    return obj.map(serializeFirestoreData);
  }
  if (typeof obj === 'object') {
    const res: Record<string, any> = {};
    for (const key of Object.keys(obj)) {
      res[key] = serializeFirestoreData(obj[key]);
    }
    return res;
  }
  return obj;
}
