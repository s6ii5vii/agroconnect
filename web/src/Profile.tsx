import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, day, shrink, type User } from './api';
import { Avatar, Problem, Sheet, useRegions } from './shared';

const APPROVAL: Record<string, string> = { verified: 'Approved', pending: 'Waiting for approval', rejected: 'Not approved' };
export function Profile({ me, close, leave }: { me: User; close: () => void; leave: () => void }) {
  const qc = useQueryClient(), regions = useRegions().data;
  const [name, setName] = useState(me.display_name), [region, setRegion] = useState(me.region ?? ''), [business, setBusiness] = useState(me.buyer_business_name ?? '');
  const buyer = me.role === 'buyer', approved = me.buyer_verification === 'verified';
  const save = useMutation({
    mutationFn: () => api<User>('/me', { method: 'PATCH', body: { display_name: name.trim(), ...(region ? { region } : {}), ...(buyer && !approved && business.trim() ? { buyer_business_name: business.trim() } : {}) } }),
    onSuccess: (u) => { qc.setQueryData(['me'], u); close(); },
  });
  const photo = useMutation({
    mutationFn: async (f: File | null) => api<User>('/me/photo', f ? { method: 'PUT', body: await shrink(f) } : { method: 'DELETE' }),
    onSuccess: (u) => qc.setQueryData(['me'], u),
  });
  return <Sheet label="Your profile" close={close}>
    <div className="profile"><Avatar name={me.display_name} id={me.photo_id} /><div><h2>{me.display_name || 'Your profile'}</h2><p className="soft">{me.role === 'admin' ? 'Administrator' : buyer ? 'Buyer' : 'Farmer'}, joined {day(me.created_at)}</p>
      <div className="row"><label className="button quiet">{photo.isPending ? 'Saving…' : me.photo_id ? 'Change photo' : 'Add a photo'}<input type="file" accept="image/*" disabled={photo.isPending} onChange={(e) => { const f = e.target.files?.[0]; if (f) photo.mutate(f); e.target.value = ''; }} /></label>{me.photo_id && <button type="button" className="quiet" disabled={photo.isPending} onClick={() => photo.mutate(null)}>Remove</button>}</div></div></div>
    <Problem error={photo.error} />{me.role !== 'admin' && <p className="soft">{buyer ? 'Farmers you send offers to' : 'Approved buyers'} can see your name and photo.</p>}
    <dl><dt>Phone</dt><dd>{me.phone}</dd>{buyer && <><dt>Business</dt><dd>{me.buyer_business_name || 'Not given'}</dd><dt>Status</dt><dd>{APPROVAL[me.buyer_verification ?? 'pending']}</dd></>}</dl>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <label>Name<input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} required /></label>
      {buyer && !approved && <label>Business name<input value={business} maxLength={120} onChange={(e) => setBusiness(e.target.value)} /></label>}
      {me.role !== 'admin' && <label>Region<select value={region} onChange={(e) => setRegion(e.target.value)}>{!region && <option value="">Choose a region</option>}{regions?.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</select></label>}
      <Problem error={save.error} /><div className="row"><button disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save changes'}</button><button type="button" className="quiet" onClick={leave}>Sign out</button></div>
    </form><p className="soft"><a href="/credits.html">Photo credits</a></p></Sheet>;
}
