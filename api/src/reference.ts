import { Controller, Get, Header } from '@nestjs/common';
import { Public } from './common.js';
const c = (code: string, name_en: string, tw: string, unit: string, perishable_days: number) =>
  ({ code, name_en, local_names: { tw }, unit, perishable_days });
export const CROPS = [
  c('tomato', 'Tomato', 'Ntoosi', 'crate', 7), c('pepper', 'Pepper', 'Mako', 'bag', 7),
  c('onion', 'Onion', 'Gyeene', 'bag', 60), c('okra', 'Okra', 'Nkruma', 'bag', 5),
  c('garden_egg', 'Garden egg', 'Nyaadewa', 'bag', 7), c('plantain', 'Plantain', 'Borɔdeɛ', 'bunch', 10),
  c('cassava', 'Cassava', 'Bankye', 'bag', 3), c('yam', 'Yam', 'Bayerɛ', 'tuber', 90),
  c('maize', 'Maize', 'Aburo', 'bag', 180), c('pineapple', 'Pineapple', 'Aborɔbɛ', 'crate', 7),
];
const r = (code: string, name: string, lat: number, lng: number, ...districts: string[]) =>
  ({ code, name, centre: { lat, lng }, districts: districts.map((d) => ({ code: d.toLowerCase().replaceAll(' ', '-'), name: d })) });
export const REGIONS = [
  r('ahafo', 'Ahafo', 6.8, -2.52, 'Asunafo North'), r('ashanti', 'Ashanti', 6.69, -1.62, 'Ejura-Sekyedumase', 'Offinso North', 'Kumasi'),
  r('bono', 'Bono', 7.34, -2.33, 'Sunyani', 'Wenchi'), r('bono-east', 'Bono East', 7.59, -1.94, 'Techiman', 'Kintampo North'),
  r('central', 'Central', 5.11, -1.25, 'Mfantseman', 'Cape Coast'), r('eastern', 'Eastern', 6.09, -0.26, 'Kwahu South', 'Nsawam Adoagyiri'),
  r('greater-accra', 'Greater Accra', 5.6, -0.19, 'Accra', 'Ada East'), r('north-east', 'North East', 10.53, -0.37, 'East Mamprusi'),
  r('northern', 'Northern', 9.4, -0.84, 'Tamale', 'Savelugu'), r('oti', 'Oti', 8.07, 0.18, 'Krachi East'),
  r('savannah', 'Savannah', 9.08, -1.82, 'West Gonja'), r('upper-east', 'Upper East', 10.79, -0.85, 'Bolgatanga', 'Kassena Nankana'),
  r('upper-west', 'Upper West', 10.06, -2.5, 'Wa'), r('volta', 'Volta', 6.61, 0.47, 'Ho', 'Ketu South'),
  r('western', 'Western', 4.9, -1.76, 'Sekondi Takoradi'), r('western-north', 'Western North', 6.2, -2.49, 'Sefwi Wiawso'),
];
@Public() @Controller('v1')
export class ReferenceController {
  @Get('crops') @Header('Cache-Control', 'public, max-age=86400') crops() { return CROPS; }
  @Get('regions') @Header('Cache-Control', 'public, max-age=86400') regions() { return REGIONS; }
}
