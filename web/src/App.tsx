import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { z } from 'zod';
import { api, cedis, type Contact, type Crop, day, hasSession, keepSession, kg, type Listing, type Offer, type Page, type Region, type User } from './api';

const useCrops = () => useQuery({ queryKey: ['crops'], queryFn: () => api<Crop[]>('/crops'), staleTime: Infinity });
const useRegions = () => useQuery({ queryKey: ['regions'], queryFn: () => api<Region[]>('/regions'), staleTime: Infinity });
const Problem = ({ error }: { error: unknown }) => error ? <p className="problem" role="alert">{(error as Error).message}</p> : null;

const Crop = ({ code }: { code?: string }) => <span className={`crop ${code}`}>{code && <img src={`/crops/${code}.svg`} alt="" width="96" height="96" />}</span>;
const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

export function App() {
  const qc = useQueryClient();
  const [signedIn, setSignedIn] = useState(hasSession);
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<User>('/me'), enabled: signedIn, refetchInterval: (q) => q.state.data?.buyer_verification === 'pending' ? 5000 : false });
  const leave = async () => { await api('/auth/logout', { body: {} }).catch(() => {}); keepSession(null); qc.clear(); setSignedIn(false); };
  if (!signedIn || (me.error && !hasSession())) return <SignIn done={() => { qc.removeQueries({ queryKey: ['me'] }); setSignedIn(true); }} />;
  if (me.error) return <main className="narrow"><Problem error={me.error} /><button onClick={() => me.refetch()}>Try again</button></main>;
  if (!me.data) return <main className="narrow"><p>Loading…</p></main>;
  return <>
    <header className="bar"><strong className="brand">AgroConnect</strong><span className="who">{me.data.buyer_business_name || me.data.display_name}</span><button className="onDark" onClick={leave}>Sign out</button></header>
    {me.data.role === 'admin' ? <Admin /> : me.data.role === 'buyer' ? <Buyer me={me.data} /> : <main className="narrow"><h1>Use the mobile app</h1><p>Farmers list produce and answer offers in the AgroConnect mobile app.</p></main>}
  </>;
}

const phoneForm = z.string().transform((s) => s.replace(/[\s-]/g, '').replace(/^0/, '+233')).pipe(z.string().regex(/^\+233\d{9}$/, 'Enter a Ghana number, for example 024 123 4567'));

function SignIn({ done }: { done: () => void }) {
  const [phone, setPhone] = useState(''); const [sent, setSent] = useState<{ phone: string; dev_code?: string }>();
  const [code, setCode] = useState(''); const [isNew, setNew] = useState(false); const [isAdmin, setAdmin] = useState(false);
  const [name, setName] = useState(''); const [business, setBusiness] = useState(''); const [consent, setConsent] = useState(false); const [factor, setFactor] = useState('');
  const ask = useMutation({ mutationFn: async () => {
    const p = phoneForm.safeParse(phone); if (!p.success) throw new Error(p.error.issues[0].message);
    return { phone: p.data, ...(await api<{ dev_code?: string }>('/auth/otp/request', { body: { phone: p.data } })) };
  }, onSuccess: setSent });
  const verify = useMutation({ mutationFn: async () => {
    keepSession(await api('/auth/otp/verify', { body: { phone: sent!.phone, code, ...(isNew ? { role: 'buyer', consent, display_name: name } : {}), ...(isAdmin ? { second_factor: factor } : {}) } }));
    if (isNew) await api('/me', { method: 'PATCH', body: { buyer_business_name: business } });
  }, onSuccess: done });
  const submit = (e: FormEvent) => { e.preventDefault(); sent ? verify.mutate() : ask.mutate(); };
  return <main className="welcome">
    <section className="pitch"><p className="brand">AgroConnect</p><h1>Buy produce straight from the farm</h1><p>Find what is ready near you, make an offer, and speak to the farmer when they accept.</p>
      <div className="crops" aria-hidden="true">{['tomato', 'maize', 'pineapple', 'plantain', 'pepper', 'yam'].map((c) => <Crop key={c} code={c} />)}</div></section>
    <section className="entry"><h2>Sign in</h2>
    <form onSubmit={submit} className="stack">
      {!sent ? <>
        <label>Phone number<input type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="024 123 4567" required /></label>
        <Problem error={ask.error} /><button disabled={ask.isPending}>Send code</button>
      </> : <>
        <p>We sent a 6-digit code to {sent.phone}.</p>
        {sent.dev_code && <p className="note">Demo mode, no SMS is sent. Your code is <strong>{sent.dev_code}</strong></p>}
        <label>Code<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} required autoFocus /></label>
        <label className="check"><input type="checkbox" checked={isNew} onChange={(e) => { setNew(e.target.checked); setAdmin(false); }} />I am a new buyer</label>
        {isNew && <>
          <label>Your name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required /></label>
          <label>Business name<input value={business} onChange={(e) => setBusiness(e.target.value)} maxLength={120} required /></label>
          <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />I agree that AgroConnect stores my name, business and phone number to verify me, and shares my phone number with a farmer only after they accept my offer.</label>
        </>}
        {!isNew && <label className="check"><input type="checkbox" checked={isAdmin} onChange={(e) => setAdmin(e.target.checked)} />I am an administrator</label>}
        {isAdmin && <label>Admin passphrase<input type="password" value={factor} onChange={(e) => setFactor(e.target.value)} required /></label>}
        <Problem error={verify.error} /><button disabled={verify.isPending}>Sign in</button>
        <button type="button" className="quiet" onClick={() => { setSent(undefined); setCode(''); verify.reset(); }}>Use another number</button>
      </>}
    </form></section>
  </main>;
}

function Buyer({ me }: { me: User }) {
  const [tab, setTab] = useState<'find' | 'offers'>('find');
  if (me.buyer_verification !== 'verified') return <main className="narrow"><h1>{me.buyer_verification === 'rejected' ? 'Your account was not approved' : 'We are checking your business'}</h1><p>You can search and make offers once an administrator approves your account.</p></main>;
  return <main>
    <nav className="tabs"><button aria-current={tab === 'find'} onClick={() => setTab('find')}>Find produce</button><button aria-current={tab === 'offers'} onClick={() => setTab('offers')}>My offers</button></nav>
    {tab === 'find' ? <Find goToOffers={() => setTab('offers')} /> : <Offers />}
  </main>;
}

function Find({ goToOffers }: { goToOffers: () => void }) {
  const crops = useCrops(), regions = useRegions();
  const [f, setF] = useState({ crop: '', region: '', from: '', radius: '50', available_from: '', available_to: '', min_quantity_kg: '', sort: 'newest' });
  const [cursors, setCursors] = useState<string[]>([]);
  const [open, setOpen] = useState<Listing>();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setCursors([]); setF({ ...f, [k]: e.target.value, ...(k === 'from' ? { sort: e.target.value ? 'distance' : 'newest' } : {}) }); };
  const q = new URLSearchParams();
  for (const k of ['crop', 'region', 'available_from', 'available_to', 'min_quantity_kg', 'sort'] as const) if (f[k]) q.set(k, f[k]);
  const centre = regions.data?.find((r) => r.code === f.from)?.centre;
  if (centre) { q.set('near', `${centre.lat},${centre.lng}`); q.set('radius_km', f.radius); }
  if (cursors.length) q.set('cursor', cursors.at(-1)!);
  const found = useQuery({ queryKey: ['listings', q.toString()], queryFn: () => api<Page<Listing>>(`/listings?${q}`), placeholderData: (old) => old, refetchInterval: 15000 });
  const place = (l: Listing) => l.district ?? regions.data?.find((r) => r.code === l.region)?.name ?? 'Ghana';
  const cropName = (c: string) => crops.data?.find((x) => x.code === c)?.name_en ?? c;
  return <>
    <div className="heading"><h1>Find produce</h1><p className="soft">Prices are set by the farmer. You can offer a different one.</p></div>
    <form className="filters" onSubmit={(e) => e.preventDefault()}>
      <label>Crop<select value={f.crop} onChange={set('crop')}><option value="">All crops</option>{crops.data?.map((c) => <option key={c.code} value={c.code}>{c.name_en} ({c.local_names.tw})</option>)}</select></label>
      <label>Region<select value={f.region} onChange={set('region')}><option value="">All regions</option>{regions.data?.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</select></label>
      <label>Distance from<select value={f.from} onChange={set('from')}><option value="">Anywhere</option>{regions.data?.map((r) => <option key={r.code} value={r.code}>{r.name} (centre)</option>)}</select></label>
      {f.from && <label>Within<select value={f.radius} onChange={set('radius')}>{[25, 50, 100, 200, 300].map((n) => <option key={n} value={n}>{n} km</option>)}</select></label>}
      <label>Needed from<input type="date" value={f.available_from} onChange={set('available_from')} /></label>
      <label>Needed by<input type="date" value={f.available_to} onChange={set('available_to')} /></label>
      <label>At least (kg)<input type="number" min="1" value={f.min_quantity_kg} onChange={set('min_quantity_kg')} /></label>
      <label>Sort by<select value={f.sort} onChange={set('sort')}>{f.from && <option value="distance">Nearest</option>}<option value="newest">Newest</option><option value="price">Lowest price</option><option value="available_soonest">Available soonest</option></select></label>
    </form>
    <Problem error={found.error} />
    {found.data?.items.length === 0 && <p className="empty">Nothing matches these filters. Try a wider distance or fewer filters.</p>}
    <ul className="grid" aria-live="polite">{found.data?.items.map((l) => <li key={l.id} className="card">
      <div className={`art ${l.crop}`}><img src={`/crops/${l.crop}.svg`} alt="" width="96" height="96" /><span className="grade">Grade {l.quality_grade}</span></div>
      <div className="body"><div className="line"><h2>{cropName(l.crop)}</h2><p className="cost"><strong>{cedis(l.price_pesewas_per_kg)}</strong> per kg</p></div>
        <p>{kg(l.quantity_kg)} in {place(l)}{l.distance_km != null && `, ${l.distance_km} km away`}</p>
        <p className="soft">Available {day(l.available_from)} to {day(l.available_to)}</p>
        <p className="farmer"><span className="initials" aria-hidden="true">{initials(l.farmer.display_name)}</span><span>{l.farmer.display_name}{l.farmer.completed_sales > 0 && <small>{l.farmer.completed_sales} sold before</small>}</span></p>
        <button onClick={() => setOpen(l)}>Make offer</button></div>
    </li>)}</ul>
    {(cursors.length > 0 || found.data?.next_cursor) && <div className="pager"><button className="quiet" disabled={!cursors.length} onClick={() => setCursors(cursors.slice(0, -1))}>Previous</button><button className="quiet" disabled={!found.data?.next_cursor} onClick={() => setCursors([...cursors, found.data!.next_cursor!])}>Next</button></div>}
    {open && <OfferForm listing={open} name={cropName(open.crop)} place={place(open)} close={() => setOpen(undefined)} sent={goToOffers} />}
  </>;
}

function OfferForm({ listing: l, name, place, close, sent }: { listing: Listing; name: string; place: string; close: () => void; sent: () => void }) {
  const qc = useQueryClient();
  // One key for this form, so pressing Send twice still makes one offer.
  const [key] = useState(() => crypto.randomUUID());
  const [qty, setQty] = useState(String(l.quantity_kg)); const [price, setPrice] = useState((l.price_pesewas_per_kg / 100).toFixed(2));
  const [pickup, setPickup] = useState(''); const [message, setMessage] = useState('');
  const send = useMutation({
    mutationFn: () => api(`/listings/${l.id}/interests`, { key, body: { quantity_kg: Number(qty), offered_price_pesewas_per_kg: Math.round(Number(price) * 100), pickup_date: pickup || null, message } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['offers'] }); close(); sent(); },
  });
  return <dialog className="sheet" ref={(d) => { if (d && !d.open) d.showModal(); }} onCancel={close} aria-labelledby="offer-title">
    <div className="line start"><Crop code={l.crop} /><div><h2 id="offer-title">Offer for {name}</h2><p className="soft">{l.farmer.display_name} · {place} · asking {cedis(l.price_pesewas_per_kg)} per kg.</p></div></div>{l.description && <p>{l.description}</p>}
    <form className="stack" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      <label>Quantity (kg)<input type="number" min="1" max={l.quantity_kg} value={qty} onChange={(e) => setQty(e.target.value)} required /></label>
      <label>Your price per kg (GH₵)<input type="number" min="0.01" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} required /></label>
      <label>Pickup date (optional)<input type="date" value={pickup} onChange={(e) => setPickup(e.target.value)} /></label>
      <label>Message (optional)<textarea maxLength={300} value={message} onChange={(e) => setMessage(e.target.value)} /></label>
      <p className="total"><span>Total</span><strong>{cedis(Math.round(Number(price) * 100) * Number(qty))}</strong></p><p className="soft">The farmer's phone number is shared if they accept.</p>
      <Problem error={send.error} /><div className="row"><button disabled={send.isPending}>Send offer</button><button type="button" className="quiet" onClick={close}>Cancel</button></div>
    </form>
  </dialog>;
}

const STATUS: Record<string, string> = { pending: 'Waiting for the farmer', accepted: 'Accepted', declined: 'Declined', withdrawn: 'Withdrawn', expired: 'Listing closed' };
function Offers() {
  const crops = useCrops();
  const offers = useQuery({ queryKey: ['offers'], queryFn: () => api<Page<Offer>>('/me/interests?limit=50'), refetchInterval: 5000 });
  return <><h1>My offers</h1><Problem error={offers.error} />
    {offers.data?.items.length === 0 && <p className="empty">You have not made an offer yet.</p>}
    <ul className="results">{offers.data?.items.map((o) => <OfferRow key={o.id} o={o} name={crops.data?.find((c) => c.code === o.listing?.crop)?.name_en ?? o.listing?.crop ?? 'Produce'} />)}</ul></>;
}
function OfferRow({ o, name }: { o: Offer; name: string }) {
  const qc = useQueryClient();
  const contact = useMutation({ mutationFn: () => api<Contact>(`/interests/${o.id}/contact`) });
  const withdraw = useMutation({ mutationFn: () => api(`/interests/${o.id}/withdraw`, { method: 'POST' }), onSettled: () => qc.invalidateQueries({ queryKey: ['offers'] }) });
  const c = contact.data;
  return <li><Crop code={o.listing?.crop} /><div><h2>{name} <span className={`status ${o.status}`}>{STATUS[o.status]}</span></h2>
    <p>{kg(o.quantity_kg)}{o.offered_price_pesewas_per_kg && ` at ${cedis(o.offered_price_pesewas_per_kg)} per kg`}{o.listing?.district && `, ${o.listing.district}`}</p><p className="soft">Sent {day(o.created_at)}</p>
    {c && <p className="contact"><strong>{c.name}</strong> <a href={`tel:${c.phone}`}>{c.phone}</a>{c.pickup_point && <> <a href={`https://www.openstreetmap.org/?mlat=${c.pickup_point.lat}&mlon=${c.pickup_point.lng}#map=14/${c.pickup_point.lat}/${c.pickup_point.lng}`} target="_blank" rel="noreferrer">Pickup point on map</a></>}</p>}
    <Problem error={contact.error ?? withdraw.error} /></div>
    <div className="price">{o.status === 'accepted' && !c && <button onClick={() => contact.mutate()}>Show contact</button>}{o.status === 'pending' && <button className="quiet" onClick={() => withdraw.mutate()}>Withdraw</button>}</div></li>;
}

function Admin() {
  const qc = useQueryClient();
  const buyers = useQuery({ queryKey: ['buyers'], queryFn: () => api<Page<User>>('/admin/buyers?limit=50'), refetchInterval: 5000 });
  const decide = useMutation({ mutationFn: (v: { id: string; decision: string }) => api(`/admin/buyers/${v.id}/verify`, { body: { decision: v.decision } }), onSettled: () => qc.invalidateQueries({ queryKey: ['buyers'] }) });
  return <main><h1>Buyers to verify</h1><Problem error={buyers.error ?? decide.error} />
    {buyers.data?.items.length === 0 && <p className="empty">No buyers are waiting.</p>}
    <ul className="results">{buyers.data?.items.map((b) => <li key={b.id}><span className="initials" aria-hidden="true">{initials(b.buyer_business_name || b.display_name)}</span><div><h2>{b.buyer_business_name || 'No business name'}</h2><p>{b.display_name}</p><p className="soft">Joined {day(b.created_at)}</p></div>
      <div className="row"><button disabled={decide.isPending} onClick={() => decide.mutate({ id: b.id, decision: 'verified' })}>Approve</button><button className="quiet" disabled={decide.isPending} onClick={() => decide.mutate({ id: b.id, decision: 'rejected' })}>Reject</button></div></li>)}</ul></main>;
}
