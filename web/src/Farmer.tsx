import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { api, cedis, type Contact, day, kg, type Listing, type Offer, type Page, shrink, type User } from './api';
import { Avatar, Loading, Photo, Problem, Sheet, useCrops, useNames, useRegions } from './shared';

const STATE: Record<string, string> = { active: 'On sale', sold: 'Sold', expired: 'Date passed', withdrawn: 'Removed', hidden: 'Hidden by AgroConnect' };
const addPhoto = async (id: string, file: File) => api<Listing>(`/listings/${id}/photo`, { method: 'PUT', body: await shrink(file) });

export function Farmer({ me }: { me: User }) {
  const [tab, setTab] = useState<'produce' | 'offers'>('produce'), [selling, setSelling] = useState(false);
  const offers = useQuery({ queryKey: ['offers'], queryFn: () => api<Page<Offer>>('/me/interests?limit=50'), refetchInterval: 5000 });
  const waiting = offers.data?.items.filter((o) => o.status === 'pending').length ?? 0;
  return <main>
    <div className="heading"><h1>Hello, {me.display_name.split(' ')[0] || 'farmer'}</h1><button className="gold" onClick={() => setSelling(true)}>Sell produce</button></div>
    <nav className="tabs"><button aria-current={tab === 'produce'} onClick={() => setTab('produce')}>My produce</button><button aria-current={tab === 'offers'} onClick={() => setTab('offers')}>Offers{waiting > 0 && <b className="count">{waiting}</b>}</button></nav>
    {tab === 'produce' ? <Produce sell={() => setSelling(true)} /> : <><Problem error={offers.error} />{offers.data?.items.length === 0 && <p className="empty">No offers yet. They will appear here as soon as a buyer sends one.</p>}
      <ul className="results">{offers.data?.items.map((o) => <OfferRow key={o.id} o={o} />)}</ul></>}
    {selling && <Sell me={me} close={() => setSelling(false)} />}
  </main>;
}

function Produce({ sell }: { sell: () => void }) {
  const mine = useQuery({ queryKey: ['mine'], queryFn: () => api<Page<Listing>>('/me/listings?limit=50'), refetchInterval: 10000 });
  if (mine.error) return <Problem error={mine.error} />;
  if (!mine.data) return <Loading />;
  if (!mine.data.items.length) return <div className="empty"><p>You have nothing on sale yet.</p><button onClick={sell}>List your first harvest</button></div>;
  const items = [...mine.data.items].sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active') || b.created_at.localeCompare(a.created_at));
  return <ul className="grid">{items.map((l) => <Card key={l.id} l={l} />)}</ul>;
}
function Card({ l }: { l: Listing }) {
  const qc = useQueryClient(), names = useNames(), [asking, setAsking] = useState<'sold' | 'delete'>();
  const refresh = () => qc.invalidateQueries({ queryKey: ['mine'] });
  const photo = useMutation({ mutationFn: (f: File) => addPhoto(l.id, f), onSuccess: refresh });
  const sold = useMutation({ mutationFn: () => api(`/listings/${l.id}/sold`, { method: 'POST' }), onSuccess: () => { setAsking(undefined); refresh(); qc.invalidateQueries({ queryKey: ['offers'] }); } });
  const remove = useMutation({ mutationFn: () => api(`/listings/${l.id}`, { method: 'DELETE' }), onSuccess: () => { setAsking(undefined); refresh(); qc.invalidateQueries({ queryKey: ['offers'] }); } });
  const crop = names.crop(l.crop).toLowerCase();
  return <li className={l.status === 'active' ? 'card' : 'card past'}>
    <div className="art"><Photo crop={l.crop} id={l.photo_id} small /><span className={`tag ${l.status}`}>{STATE[l.status]}</span>
      {l.status !== 'hidden' && <button className="bin" aria-label={`Delete ${crop} listing`} title="Delete" onClick={() => setAsking('delete')}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg></button>}</div>
    <div className="body"><div className="line"><h2>{names.crop(l.crop)}</h2><p className="cost"><strong>{cedis(l.price_pesewas_per_kg)}</strong> per kg</p></div><p>{kg(l.quantity_kg)} in {names.place(l)}</p><p className="soft">Available {day(l.available_from)} to {day(l.available_to)}</p>
      <Problem error={photo.error} />
      {l.status === 'active' && <div className="row end"><label className="button quiet">{photo.isPending ? 'Uploading…' : l.photo_id ? 'Change photo' : 'Add your photo'}<input type="file" accept="image/*" disabled={photo.isPending} onChange={(e) => { const f = e.target.files?.[0]; if (f) photo.mutate(f); e.target.value = ''; }} /></label><button className="quiet" onClick={() => setAsking('sold')}>Mark as sold</button></div>}</div>
    {asking === 'sold' && <Sheet label="Mark as sold" close={() => setAsking(undefined)}><h2>Is all of it sold?</h2><p>Buyers will stop seeing it, and other offers for it will close. You cannot undo this.</p><Problem error={sold.error} /><div className="row"><button disabled={sold.isPending} onClick={() => sold.mutate()}>Yes, sold</button><button className="quiet" onClick={() => setAsking(undefined)}>Not yet</button></div></Sheet>}
    {asking === 'delete' && <Sheet label="Delete listing" close={() => setAsking(undefined)}><h2>Delete this {crop} listing?</h2><p>{l.status === 'active' ? 'Buyers will stop seeing it, and offers still waiting will close. ' : 'It will leave your list. '}You cannot undo this.</p><Problem error={remove.error} /><div className="row"><button className="danger" disabled={remove.isPending} onClick={() => remove.mutate()}>{remove.isPending ? 'Deleting…' : 'Delete'}</button><button className="quiet" onClick={() => setAsking(undefined)}>Keep it</button></div></Sheet>}
  </li>;
}

const WHO: Record<string, string> = { pending: 'New', accepted: 'You accepted', declined: 'You said no', withdrawn: 'Buyer cancelled', expired: 'Listing closed' };
function OfferRow({ o }: { o: Offer }) {
  const qc = useQueryClient(), names = useNames();
  const answer = useMutation({ mutationFn: (a: string) => api(`/interests/${o.id}/${a}`, { method: 'POST' }), onSettled: () => qc.invalidateQueries({ queryKey: ['offers'] }) });
  const contact = useMutation({ mutationFn: () => api<Contact>(`/interests/${o.id}/contact`) });
  return <li><div className="thumb"><Photo crop={o.listing?.crop} id={o.listing?.photo_id} small /></div>
    <div className="grow"><h2 className="from"><Avatar name={o.buyer.display_name} id={o.buyer.photo_id} />{o.buyer.business_name || o.buyer.display_name} <span className={`status ${o.status}`}>{WHO[o.status]}</span></h2>
      <p>{kg(o.quantity_kg)} of {names.crop(o.listing?.crop).toLowerCase()}{o.offered_price_pesewas_per_kg && <> at <strong>{cedis(o.offered_price_pesewas_per_kg)}</strong> per kg</>}</p>
      <p className="soft">{o.listing && `You asked ${cedis(o.listing.price_pesewas_per_kg)}. `}{o.pickup_date && `Pickup ${day(o.pickup_date)}.`}</p>{o.message && <p className="quote">{o.message}</p>}
      {contact.data && <p className="contact"><strong>{contact.data.name}</strong><a href={`tel:${contact.data.phone}`}>{contact.data.phone}</a></p>}<Problem error={answer.error ?? contact.error} /></div>
    <div className="row">{o.status === 'pending' && <><button disabled={answer.isPending} onClick={() => answer.mutate('accept')}>Accept</button><button className="quiet" disabled={answer.isPending} onClick={() => answer.mutate('decline')}>Decline</button></>}{o.status === 'accepted' && !contact.data && <button onClick={() => contact.mutate()}>Show contact</button>}</div></li>;
}

function Sell({ me, close }: { me: User; close: () => void }) {
  const qc = useQueryClient(), crops = useCrops().data, regions = useRegions().data, names = useNames();
  // Fixed for this form, so sending twice still makes one listing.
  const [ids] = useState(() => ({ id: crypto.randomUUID(), key: crypto.randomUUID() }));
  const [crop, setCrop] = useState(''), [qty, setQty] = useState(''), [price, setPrice] = useState(''), [days, setDays] = useState(7), [grade, setGrade] = useState('B'), [text, setText] = useState('');
  const [region, setRegion] = useState(me.region ?? 'ashanti'), [file, setFile] = useState<File>(), [saved, setSaved] = useState(false);
  const preview = useMemo(() => file && URL.createObjectURL(file), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const send = useMutation({
    mutationFn: async () => {
      if (!saved) {
        const now = Date.now(), iso = (n: number) => new Date(now + n * 864e5).toISOString().slice(0, 10);
        await api('/listings', { key: ids.key, body: { id: ids.id, crop, quantity_kg: Number(qty), price_pesewas_per_kg: Math.round(Number(price) * 100), quality_grade: grade, description: text, available_from: iso(0), available_to: iso(days), region, location: regions!.find((r) => r.code === region)!.centre } });
        setSaved(true); qc.invalidateQueries({ queryKey: ['mine'] });
      }
      if (file) await addPhoto(ids.id, file);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['mine'] }); close(); },
  });
  return <Sheet label="Sell produce" close={close} wide>
    <h2>Sell produce</h2>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      <fieldset className="crops" disabled={saved}><legend>What are you selling?</legend>{crops?.map((c) => <label key={c.code} className={crop === c.code ? 'on' : ''}><input type="radio" name="crop" required checked={crop === c.code} onChange={() => setCrop(c.code)} /><Photo crop={c.code} /><span>{c.name_en}</span></label>)}</fieldset>
      <label className="drop">{preview ? <img src={preview} alt="Your photo" /> : <span><strong>Add a photo of your {crop ? names.crop(crop).toLowerCase() : 'produce'}</strong>Buyers trust a real photo more. Optional.</span>}<input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0])} /></label>
      <fieldset className="pair" disabled={saved}>
        <label>Quantity (kg)<input type="number" min="1" max="1000000" value={qty} onChange={(e) => setQty(e.target.value)} required /></label>
        <label>Price per kg (GH₵)<input type="number" min="0.01" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} required /></label>
        <label>Available for<select value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={3}>3 days</option><option value={7}>1 week</option><option value={14}>2 weeks</option><option value={30}>1 month</option></select></label>
        <label>Quality<select value={grade} onChange={(e) => setGrade(e.target.value)}><option value="A">Grade A, best</option><option value="B">Grade B, good</option><option value="C">Grade C, fair</option></select></label>
        <label>Region<select value={region} onChange={(e) => setRegion(e.target.value)}>{regions?.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</select></label>
        <label>Note (optional)<input value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder="Picked this morning" /></label>
      </fieldset>
      {saved && send.error && <p className="note">Your listing is on sale. Only the photo did not upload.</p>}<Problem error={send.error} />
      <button disabled={send.isPending || !regions}>{send.isPending ? 'Saving…' : saved ? 'Try the photo again' : 'Put on sale'}</button>
    </form></Sheet>;
}
