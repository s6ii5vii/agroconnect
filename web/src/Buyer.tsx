import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, cedis, type Contact, day, kg, type Listing, type Offer, type Page, type User } from './api';
import { Avatar, Loading, Photo, Problem, Sheet, useCrops, useNames, useRegions } from './shared';

export function Buyer({ me }: { me: User }) {
  const [tab, setTab] = useState<'find' | 'offers'>('find');
  if (me.buyer_verification !== 'verified') return <main className="narrow"><h1>{me.buyer_verification === 'rejected' ? 'Your account was not approved' : 'We are checking your business'}</h1>
    <p>Farmers share their phone numbers here, so an administrator approves each buyer first. {me.buyer_verification === 'pending' && 'This page opens the market by itself once you are approved.'}</p>
    {import.meta.env.DEV && me.buyer_verification === 'pending' && <p className="note">Demo: in another browser window, sign in as Administrator (020 000 0001) and approve {me.buyer_business_name || 'this buyer'}.</p>}</main>;
  return <main>
    <nav className="tabs"><button aria-current={tab === 'find'} onClick={() => setTab('find')}>Find produce</button><button aria-current={tab === 'offers'} onClick={() => setTab('offers')}>My offers</button></nav>
    {tab === 'find' ? <Find goToOffers={() => setTab('offers')} /> : <Offers find={() => setTab('find')} />}
  </main>;
}

const START = { crop: '', region: '', from: '', radius: '50', available_from: '', available_to: '', min_quantity_kg: '', sort: 'newest' };
function Find({ goToOffers }: { goToOffers: () => void }) {
  const crops = useCrops(), regions = useRegions(), names = useNames();
  const [f, setF] = useState(START), [more, setMore] = useState(false), [cursors, setCursors] = useState<string[]>([]), [open, setOpen] = useState<Listing>();
  const change = (v: Partial<typeof START>) => { setCursors([]); setF({ ...f, ...v }); };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => change({ [k]: e.target.value });
  const q = new URLSearchParams({ limit: '18' });
  for (const k of ['crop', 'region', 'available_from', 'available_to', 'min_quantity_kg', 'sort'] as const) if (f[k]) q.set(k, f[k]);
  const centre = regions.data?.find((r) => r.code === f.from)?.centre;
  if (centre) { q.set('near', `${centre.lat},${centre.lng}`); q.set('radius_km', f.radius); }
  if (cursors.length) q.set('cursor', cursors.at(-1)!);
  const found = useQuery({ queryKey: ['listings', q.toString()], queryFn: () => api<Page<Listing>>(`/listings?${q}`), placeholderData: (old) => old, refetchInterval: 15000 });
  const filtered = f.crop || f.region || f.from || f.available_from || f.available_to || f.min_quantity_kg;
  return <>
    <div className="strip" role="group" aria-label="Crop"><button aria-pressed={!f.crop} onClick={() => change({ crop: '' })}><span className="all">All</span>Everything</button>{crops.data?.map((c) => <button key={c.code} aria-pressed={f.crop === c.code} onClick={() => change({ crop: c.code })}><Photo crop={c.code} />{c.name_en}</button>)}</div>
    <form className="filters" onSubmit={(e) => e.preventDefault()}>
      <label>Region<select value={f.region} onChange={set('region')}><option value="">All of Ghana</option>{regions.data?.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</select></label>
      <label>Sort by<select value={f.sort} onChange={set('sort')}>{f.from && <option value="distance">Nearest</option>}<option value="newest">Newest</option><option value="price">Lowest price</option><option value="available_soonest">Available soonest</option></select></label>
      <button type="button" className="quiet" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Fewer filters' : 'More filters'}</button>
      {filtered && <button type="button" className="quiet" onClick={() => { setCursors([]); setF(START); }}>Clear</button>}
      {more && <div className="extra">
        <label>Distance from<select value={f.from} onChange={(e) => change({ from: e.target.value, sort: e.target.value ? 'distance' : 'newest' })}><option value="">Anywhere</option>{regions.data?.map((r) => <option key={r.code} value={r.code}>{r.name} (centre)</option>)}</select></label>
        {f.from && <label>Within<select value={f.radius} onChange={set('radius')}>{[25, 50, 100, 200, 300].map((n) => <option key={n} value={n}>{n} km</option>)}</select></label>}
        <label>Needed from<input type="date" value={f.available_from} onChange={set('available_from')} /></label><label>Needed by<input type="date" value={f.available_to} onChange={set('available_to')} /></label>
        <label>At least (kg)<input type="number" min="1" value={f.min_quantity_kg} onChange={set('min_quantity_kg')} /></label></div>}
    </form>
    <Problem error={found.error} />{!found.data && !found.error && <Loading />}
    {found.data?.items.length === 0 && <p className="empty">Nothing matches these filters. Try another region or fewer filters.</p>}
    <ul className={found.isPlaceholderData ? 'grid waiting' : 'grid'} aria-live="polite">{found.data?.items.map((l) => <li key={l.id} className="card"><button className="open" onClick={() => setOpen(l)}>
      <span className="art"><Photo crop={l.crop} id={l.photo_id} small /><span className="tag">Grade {l.quality_grade}</span><span className="cue" aria-hidden="true">View and make an offer</span></span>
      <span className="body"><span className="line"><strong className="name">{names.crop(l.crop)}</strong><span className="cost"><strong>{cedis(l.price_pesewas_per_kg)}</strong> per kg</span></span>
        <span>{kg(l.quantity_kg)} in {names.place(l)}{l.distance_km != null && `, ${l.distance_km} km away`}</span><span className="soft">{l.farmer.display_name}, until {day(l.available_to)}</span></span></button></li>)}</ul>
    {(cursors.length > 0 || found.data?.next_cursor) && <div className="row pager"><button className="quiet" disabled={!cursors.length} onClick={() => setCursors(cursors.slice(0, -1))}>Previous</button><button className="quiet" disabled={!found.data?.next_cursor} onClick={() => setCursors([...cursors, found.data!.next_cursor!])}>Next</button></div>}
    {open && <Details l={open} close={() => setOpen(undefined)} sent={goToOffers} />}
  </>;
}

function Details({ l, close, sent }: { l: Listing; close: () => void; sent: () => void }) {
  const qc = useQueryClient(), names = useNames();
  // One key for this form, so pressing Send twice still makes one offer.
  const [key] = useState(() => crypto.randomUUID());
  const [qty, setQty] = useState(String(l.quantity_kg)), [price, setPrice] = useState((l.price_pesewas_per_kg / 100).toFixed(2)), [pickup, setPickup] = useState(''), [message, setMessage] = useState('');
  const send = useMutation({
    mutationFn: () => api(`/listings/${l.id}/interests`, { key, body: { quantity_kg: Number(qty), offered_price_pesewas_per_kg: Math.round(Number(price) * 100), pickup_date: pickup || null, message } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['offers'] }); close(); sent(); },
  });
  const crop = names.crop(l.crop);
  return <Sheet label={`${crop} from ${l.farmer.display_name}`} close={close} wide><div className="details">
    <div><div className="big"><Photo crop={l.crop} id={l.photo_id} alt={crop} /></div>{!l.photo_id && <p className="soft">Example photo. The farmer has not added one.</p>}
      <h2>{crop}</h2><p className="cost"><strong>{cedis(l.price_pesewas_per_kg)}</strong> per kg</p>{l.description && <p>{l.description}</p>}
      <dl><dt>Available</dt><dd>{kg(l.quantity_kg)}, grade {l.quality_grade}</dd><dt>Where</dt><dd>{names.place(l)}</dd><dt>When</dt><dd>{day(l.available_from)} to {day(l.available_to)}</dd></dl>
      <p className="farmer"><Avatar name={l.farmer.display_name} id={l.farmer.photo_id} /><span>{l.farmer.display_name}<small>{l.farmer.completed_sales ? `${l.farmer.completed_sales} sold before` : 'Verified phone number'}</small></span></p></div>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}><h3>Make an offer</h3>
      <label>Quantity (kg)<input type="number" min="1" max={l.quantity_kg} value={qty} onChange={(e) => setQty(e.target.value)} required /></label>
      <label>Your price per kg (GH₵)<input type="number" min="0.01" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} required /></label>
      <label>Pickup date (optional)<input type="date" value={pickup} onChange={(e) => setPickup(e.target.value)} /></label>
      <label>Message (optional)<textarea rows={2} maxLength={300} value={message} onChange={(e) => setMessage(e.target.value)} /></label>
      <p className="total"><span>Total</span><strong>{cedis(Math.round(Number(price) * 100) * Number(qty))}</strong></p>
      <Problem error={send.error} /><button disabled={send.isPending}>{send.isPending ? 'Sending…' : 'Send offer'}</button><p className="soft">You get the farmer's phone number if they accept.</p></form>
  </div></Sheet>;
}

const STATUS: Record<string, string> = { pending: 'Waiting for the farmer', accepted: 'Accepted', declined: 'Declined', withdrawn: 'Withdrawn', expired: 'Listing closed' };
function Offers({ find }: { find: () => void }) {
  const offers = useQuery({ queryKey: ['offers'], queryFn: () => api<Page<Offer>>('/me/interests?limit=50'), refetchInterval: 5000 });
  return <><Problem error={offers.error} />{offers.data?.items.length === 0 && <div className="empty"><p>You have not made an offer yet.</p><button onClick={find}>Find produce</button></div>}
    <ul className="results">{offers.data?.items.map((o) => <OfferRow key={o.id} o={o} />)}</ul></>;
}
function OfferRow({ o }: { o: Offer }) {
  const qc = useQueryClient(), names = useNames();
  const contact = useMutation({ mutationFn: () => api<Contact>(`/interests/${o.id}/contact`) });
  const withdraw = useMutation({ mutationFn: () => api(`/interests/${o.id}/withdraw`, { method: 'POST' }), onSettled: () => qc.invalidateQueries({ queryKey: ['offers'] }) });
  const c = contact.data;
  return <li><div className="thumb"><Photo crop={o.listing?.crop} id={o.listing?.photo_id} small /></div>
    <div className="grow"><h2>{names.crop(o.listing?.crop)} <span className={`status ${o.status}`}>{STATUS[o.status]}</span></h2>
      <p>{kg(o.quantity_kg)}{o.offered_price_pesewas_per_kg && ` at ${cedis(o.offered_price_pesewas_per_kg)} per kg`}, {names.place(o.listing)}</p><p className="soft">Sent {day(o.created_at)}</p>
      {c && <p className="contact"><strong>{c.name}</strong><a href={`tel:${c.phone}`}>{c.phone}</a>{c.pickup_point && <a href={`https://www.openstreetmap.org/?mlat=${c.pickup_point.lat}&mlon=${c.pickup_point.lng}#map=14/${c.pickup_point.lat}/${c.pickup_point.lng}`} target="_blank" rel="noreferrer">Pickup point on map</a>}</p>}
      <Problem error={contact.error ?? withdraw.error} /></div>
    <div className="row">{o.status === 'accepted' && !c && <button onClick={() => contact.mutate()}>Show contact</button>}{o.status === 'pending' && <button className="quiet" onClick={() => withdraw.mutate()}>Withdraw</button>}</div></li>;
}
