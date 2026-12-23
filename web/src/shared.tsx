import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { api, type Crop, photoUrl, type Region } from './api';

export const useCrops = () => useQuery({ queryKey: ['crops'], queryFn: () => api<Crop[]>('/crops'), staleTime: Infinity });
export const useRegions = () => useQuery({ queryKey: ['regions'], queryFn: () => api<Region[]>('/regions'), staleTime: Infinity });
/** Turns codes into the words people see. */
export function useNames() {
  const crops = useCrops().data, regions = useRegions().data;
  return {
    crop: (code?: string) => crops?.find((c) => c.code === code)?.name_en ?? 'Produce',
    place: (l?: { district: string | null; region: string | null }) => l?.district ?? regions?.find((r) => r.code === l?.region)?.name ?? 'Ghana',
  };
}
export const Problem = ({ error }: { error: unknown }) => error ? <p className="problem" role="alert">{(error as Error).message}</p> : null;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

/** A person's photo, or their initials when there is none. */
export const Avatar = ({ name, id }: { name: string; id?: string | null }) => <span className="avatar" aria-hidden="true">{initials(name) || '?'}{id && <img key={id} src={photoUrl(id)} alt="" onError={(e) => e.currentTarget.remove()} />}</span>;

/** The farmer's own photo, or a photo of that crop when there is none. */
export function Photo({ crop, id, small, alt = '' }: { crop?: string; id?: string | null; small?: boolean; alt?: string }) {
  const stock = `/crops/${crop}.jpg`, wanted = id ? photoUrl(id, small) : stock;
  const [failed, setFailed] = useState('');
  return <img className="photo" src={failed === wanted ? stock : wanted} alt={alt} loading="lazy" decoding="async" onError={() => id && setFailed(wanted)} />;
}

export function Sheet({ label, close, wide, children }: { label: string; close: () => void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); ref.current?.focus(); }, []);
  return <dialog ref={ref} tabIndex={-1} className={wide ? 'sheet wide' : 'sheet'} aria-label={label} onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === ref.current) close(); }}>
    <div className="sheet-body">{children}</div><button type="button" className="close" aria-label="Close" onClick={close}>×</button>
  </dialog>;
}
export const Loading = () => <ul className="grid" aria-label="Loading">{[1, 2, 3].map((n) => <li key={n} className="card ghost"><div className="art" /><div className="body"><i /><i /><i /></div></li>)}</ul>;
