import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, day, hasSession, keepSession, type Page, type User } from './api';
import { Buyer } from './Buyer';
import { Farmer } from './Farmer';
import { Profile } from './Profile';
import { Avatar, Problem } from './shared';
import { SignIn } from './SignIn';

export function App() {
  const qc = useQueryClient();
  const [signedIn, setSignedIn] = useState(hasSession), [profile, setProfile] = useState(false);
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<User>('/me'), enabled: signedIn, refetchInterval: (q) => q.state.data?.buyer_verification === 'pending' ? 5000 : false });
  const leave = async () => { await api('/auth/logout', { body: {} }).catch(() => {}); keepSession(null); qc.clear(); setProfile(false); setSignedIn(false); };
  if (!signedIn || (me.error && !hasSession())) return <SignIn done={() => { qc.clear(); setSignedIn(true); }} />;
  if (me.error) return <main className="narrow"><Problem error={me.error} /><button onClick={() => me.refetch()}>Try again</button></main>;
  if (!me.data) return <main className="narrow"><p>Loading…</p></main>;
  const u = me.data;
  return <>
    <header className="bar"><strong className="brand">AgroConnect</strong><button className="me" onClick={() => setProfile(true)} aria-label="Your profile"><span className="who">{u.buyer_business_name || u.display_name}<small>{u.role === 'admin' ? 'Administrator' : u.role === 'buyer' ? 'Buyer' : 'Farmer'}</small></span><Avatar name={u.display_name} id={u.photo_id} /></button></header>
    {profile && <Profile me={u} close={() => setProfile(false)} leave={leave} />}
    {u.role === 'admin' ? <Admin /> : u.role === 'buyer' ? <Buyer me={u} /> : <Farmer me={u} />}
  </>;
}

function Admin() {
  const qc = useQueryClient();
  const buyers = useQuery({ queryKey: ['buyers'], queryFn: () => api<Page<User>>('/admin/buyers?limit=50'), refetchInterval: 5000 });
  const decide = useMutation({ mutationFn: (v: { id: string; decision: string }) => api(`/admin/buyers/${v.id}/verify`, { body: { decision: v.decision } }), onSettled: () => qc.invalidateQueries({ queryKey: ['buyers'] }) });
  return <main><div className="heading"><h1>Buyers to approve</h1></div><Problem error={buyers.error ?? decide.error} />
    {buyers.data?.items.length === 0 && <p className="empty">No buyers are waiting.</p>}
    <ul className="results">{buyers.data?.items.map((b) => <li key={b.id}><Avatar name={b.buyer_business_name || b.display_name} id={b.photo_id} /><div className="grow"><h2>{b.buyer_business_name || 'No business name'}</h2><p>{b.display_name}</p><p className="soft">Joined {day(b.created_at)}</p></div>
      <div className="row"><button disabled={decide.isPending} onClick={() => decide.mutate({ id: b.id, decision: 'verified' })}>Approve</button><button className="quiet" disabled={decide.isPending} onClick={() => decide.mutate({ id: b.id, decision: 'rejected' })}>Reject</button></div></li>)}</ul></main>;
}
