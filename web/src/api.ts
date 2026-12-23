export interface User { id: string; role: 'farmer' | 'buyer' | 'admin'; display_name: string; photo_id: string | null; phone?: string; buyer_business_name: string | null; buyer_verification: string | null; region: string | null; created_at: string }
export interface Listing {
  id: string; crop: string; quantity_kg: number; price_pesewas_per_kg: number; quality_grade: string; description: string;
  available_from: string; available_to: string; photo_id: string | null; created_at: string; district: string | null; region: string | null; distance_km: number | null; status: string;
  farmer: { display_name: string; photo_id: string | null; completed_sales: number };
}
export interface Offer {
  id: string; status: string; quantity_kg: number; offered_price_pesewas_per_kg: number | null; created_at: string;
  message: string; pickup_date: string | null; buyer: { display_name: string; photo_id: string | null; business_name: string | null; verified: boolean };
  listing?: { id: string; crop: string; quantity_kg: number; region: string | null; district: string | null; photo_id: string | null; price_pesewas_per_kg: number };
}
export interface Page<T> { items: T[]; next_cursor: string | null }
export interface Crop { code: string; name_en: string; local_names: { tw: string } }
export interface Region { code: string; name: string; centre: { lat: number; lng: number } }
export interface Contact { name: string; phone: string; pickup_point: { lat: number; lng: number } | null }

const BASE = (import.meta.env.VITE_API_URL ?? 'http://localhost:3000') + '/v1';
const KEY = 'agroconnect.refresh';
let access = '';
let refreshing: Promise<boolean> | null = null;

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export function keepSession(t: { access_token: string; refresh_token: string } | null) {
  access = t?.access_token ?? '';
  if (t) sessionStorage.setItem(KEY, t.refresh_token); else sessionStorage.removeItem(KEY);
}
export const hasSession = () => !!sessionStorage.getItem(KEY);

/** Shared by all waiting requests: a refresh token works only once. */
function refresh() {
  return refreshing ??= (async () => {
    const token = sessionStorage.getItem(KEY);
    if (!token) return false;
    const r = await fetch(`${BASE}/auth/token/refresh`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: token }) });
    keepSession(r.ok ? await r.json() : null);
    return r.ok;
  })().finally(() => { refreshing = null; });
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; key?: string } = {}): Promise<T> {
  const file = init.body instanceof Blob ? init.body : null;
  const send = () => fetch(BASE + path, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: { ...(init.body ? { 'content-type': file ? file.type : 'application/json' } : {}), ...(access ? { authorization: `Bearer ${access}` } : {}), ...(init.key ? { 'idempotency-key': init.key } : {}) },
    body: file ?? (init.body ? JSON.stringify(init.body) : undefined),
  });
  let r: Response;
  try {
    if (!access && hasSession()) await refresh();
    r = await send();
    if (r.status === 401 && hasSession() && await refresh()) r = await send();
  } catch { throw new ApiError(0, 'offline', 'Cannot reach AgroConnect. Check your connection and try again.'); }
  if (r.status === 204) return undefined as T;
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, body.code ?? 'error', body.errors?.[0]?.message ?? body.title ?? 'Something went wrong');
  return body;
}
export const cedis = (pesewas: number) => `GH₵ ${(pesewas / 100).toFixed(2)}`;
export const kg = (n: number) => `${n.toLocaleString('en-GH')} kg`;
export const day = (d: string) => new Date(d.slice(0, 10) + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const photoUrl = (id: string, small = false) => `${BASE}/photos/${id}${small ? '?size=small' : ''}`;

/** Shrinks a photo in the browser first, so uploading does not use up mobile data. */
export async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('That file is not a picture we can read'); });
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((ok, no) => canvas.toBlob((b) => b ? ok(b) : no(new Error('Could not read that picture')), 'image/jpeg', 0.8));
}
