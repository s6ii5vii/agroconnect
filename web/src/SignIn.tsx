import { useMutation } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { z } from 'zod';
import { api, ApiError, keepSession } from './api';
import { Problem } from './shared';

const phoneForm = z.string().transform((s) => s.replace(/[\s-]/g, '').replace(/^0/, '+233')).pipe(z.string().regex(/^\+233\d{9}$/, 'Enter a Ghana number, for example 024 123 4567'));
const DEMO = [['Buyer', '020 000 0002'], ['Farmer', '020 000 0010'], ['Administrator', '020 000 0001']];

/** Phone, then code. Only a number we have not seen before is asked to register. */
export function SignIn({ done }: { done: () => void }) {
  const [step, setStep] = useState<'phone' | 'code' | 'register'>('phone');
  const [phone, setPhone] = useState(''), [sent, setSent] = useState<{ phone: string; dev_code?: string }>(), [code, setCode] = useState('');
  const [role, setRole] = useState<'buyer' | 'farmer'>('buyer'), [name, setName] = useState(''), [business, setBusiness] = useState(''), [region, setRegion] = useState('ashanti');
  const [consent, setConsent] = useState(false), [factor, setFactor] = useState('');
  const admin = sent?.phone === '+233200000001';
  const ask = useMutation({
    mutationFn: async (number: string) => {
      const p = phoneForm.safeParse(number); if (!p.success) throw new Error(p.error.issues[0].message);
      return { phone: p.data, ...(await api<{ dev_code?: string }>('/auth/otp/request', { body: { phone: p.data } })) };
    },
    onSuccess: (r) => { setSent(r); setCode(r.dev_code ?? ''); setStep('code'); },
  });
  const verify = useMutation({
    mutationFn: async () => {
      const details = step === 'register' ? { role, consent, display_name: name } : admin ? { second_factor: factor } : {};
      keepSession(await api('/auth/otp/verify', { body: { phone: sent!.phone, code, ...details } }));
      if (step === 'register') await api('/me', { method: 'PATCH', body: { region, ...(role === 'buyer' ? { buyer_business_name: business } : {}) } });
    },
    onSuccess: done,
    onError: (e) => { if (e instanceof ApiError && e.code === 'signup_details_required') { setStep('register'); verify.reset(); } },
  });
  const regions = [['ahafo', 'Ahafo'], ['ashanti', 'Ashanti'], ['bono', 'Bono'], ['bono-east', 'Bono East'], ['central', 'Central'], ['eastern', 'Eastern'], ['greater-accra', 'Greater Accra'], ['north-east', 'North East'], ['northern', 'Northern'], ['oti', 'Oti'], ['savannah', 'Savannah'], ['upper-east', 'Upper East'], ['upper-west', 'Upper West'], ['volta', 'Volta'], ['western', 'Western'], ['western-north', 'Western North']];
  const submit = (e: FormEvent) => { e.preventDefault(); step === 'phone' ? ask.mutate(phone) : verify.mutate(); };
  const restart = () => { setStep('phone'); setSent(undefined); setCode(''); verify.reset(); };
  return <main className="welcome">
    <section className="pitch"><p className="brand">AgroConnect</p><div><h1>Fresh produce, straight from the farmer</h1><p>Farmers list what they have. Buyers make an offer. You speak directly once it is accepted.</p></div></section>
    <section className="entry">
      <h2>{step === 'register' ? 'Create your account' : step === 'code' ? 'Enter your code' : 'Sign in or register'}</h2>
      <form onSubmit={submit} className="stack">
        {step === 'phone' && <>
          <label>Phone number<input type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="024 123 4567" required autoFocus /></label>
          <Problem error={ask.error} /><button disabled={ask.isPending}>{ask.isPending ? 'Sending…' : 'Continue'}</button>
          {import.meta.env.DEV && <div className="demo"><p>Try a demo account</p><div className="row">{DEMO.map(([who, number]) => <button key={who} type="button" className="quiet" disabled={ask.isPending} onClick={() => { setPhone(number); ask.mutate(number); }}>{who}</button>)}</div></div>}
        </>}
        {step === 'code' && <>
          <p>We sent 6 numbers to {sent!.phone}.</p>
          {sent!.dev_code && <p className="note">Demo mode: no SMS is sent, so your code is filled in for you.</p>}
          <label>Code<input className="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} required autoFocus /></label>
          {admin && <label>Admin passphrase<input type="password" value={factor} onChange={(e) => setFactor(e.target.value)} required /></label>}
        </>}
        {step === 'register' && <>
          <p>{sent!.phone} is new here. How will you use AgroConnect?</p>
          <div className="choice" role="radiogroup" aria-label="Account type">
            {([['buyer', 'I buy produce', 'Search, make offers, collect'], ['farmer', 'I sell produce', 'List your harvest, answer offers']] as const).map(([r, title, text]) =>
              <label key={r} className={role === r ? 'on' : ''}><input type="radio" name="role" checked={role === r} onChange={() => setRole(r)} /><strong>{title}</strong><span>{text}</span></label>)}
          </div>
          <label>Your name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" required /></label>
          {role === 'buyer' && <label>Business name<input value={business} onChange={(e) => setBusiness(e.target.value)} maxLength={120} autoComplete="organization" required /></label>}
          <label>Region<select value={region} onChange={(e) => setRegion(e.target.value)}>{regions.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>
          <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />I agree that AgroConnect keeps my name, phone number and region. The other person sees my phone number only after an offer is accepted.</label>
        </>}
        {step !== 'phone' && <><Problem error={verify.error} /><button disabled={verify.isPending}>{verify.isPending ? 'One moment…' : step === 'register' ? 'Create account' : 'Sign in'}</button><button type="button" className="quiet" onClick={restart}>Use another number</button></>}
      </form>
      <p className="soft"><a href="/credits.html">Photo credits</a></p>
    </section>
  </main>;
}
