import type { Db } from './db.js';
/** Invented demo people and produce. Runs only on an empty development database. */
export async function seed(db: Db) {
  const [{ n }] = await db.query('SELECT count(*)::int AS n FROM identity.users');
  if (n) return;
  const user = async (phone: string, role: string, name: string, region: string | null, district: string | null, business: string | null = null, ver: string | null = null) =>
    (await db.query(`INSERT INTO identity.users (phone, role, display_name, region, district, buyer_business_name, buyer_verification, consented_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,now()) RETURNING id`, [phone, role, name, region, district, business, ver]))[0].id as string;
  await user('+233200000001', 'admin', 'Demo Admin', null, null);
  await user('+233200000002', 'buyer', 'Kofi Asante', 'ashanti', 'Kumasi', 'Asante Fresh Foods', 'verified');
  await user('+233200000003', 'buyer', 'Efua Owusu', 'greater-accra', 'Accra', 'Owusu Catering', 'pending');
  const farmers = [
    [await user('+233200000010', 'farmer', 'Akosua Mensah', 'ashanti', 'Ejura-Sekyedumase'), 7.38, -1.36, 'ashanti', 'Ejura-Sekyedumase'],
    [await user('+233200000011', 'farmer', 'Yaw Boateng', 'bono-east', 'Techiman'), 7.59, -1.94, 'bono-east', 'Techiman'],
    [await user('+233200000012', 'farmer', 'Abena Darko', 'eastern', 'Nsawam Adoagyiri'), 5.81, -0.35, 'eastern', 'Nsawam Adoagyiri'],
  ] as const;
  const add = (f: number, crop: string, kg: number, price: number, grade: string, to: number, text: string) => {
    const [id, lat, lng, region, district] = farmers[f];
    return db.query(`INSERT INTO listings.listings (id, owner_id, crop, quantity_kg, price_pesewas_per_kg, quality_grade, description, available_from, available_to, region, district, location)
      VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,$6,current_date,current_date+$7::int,$8,$9,ST_SetSRID(ST_MakePoint($10::float8,$11::float8),4326)::geography)`,
      [id, crop, kg, price, grade, text, to, region, district, lng, lat]);
  };
  await add(0, 'tomato', 400, 450, 'A', 7, 'Firm, picked this week.');
  await add(0, 'maize', 2000, 380, 'B', 60, 'Dried and bagged.');
  await add(1, 'tomato', 900, 400, 'B', 5, 'Ready for collection.');
  await add(1, 'yam', 1500, 700, 'A', 40, 'Large tubers.');
  await add(2, 'pineapple', 1200, 520, 'A', 10, 'Sweet, export size.');
  await add(2, 'pepper', 150, 1400, 'B', 4, 'Fresh red pepper.');
}
