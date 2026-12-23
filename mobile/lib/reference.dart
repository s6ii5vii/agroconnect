/// Bundled so that a farmer can list produce before ever being online. Matches the API's lists.
class Crop {
  const Crop(this.code, this.name, this.twi, this.tint);
  final String code, name, twi;
  /// Background colour behind the picture, the same as on the website.
  final int tint;
}
const crops = [
  Crop('tomato', 'Tomato', 'Ntoosi', 0xFFFFE3DC), Crop('pepper', 'Pepper', 'Mako', 0xFFFFE1D6), Crop('onion', 'Onion', 'Gyeene', 0xFFF6DFE9), Crop('okra', 'Okra', 'Nkruma', 0xFFDDF0D3),
  Crop('garden_egg', 'Garden egg', 'Nyaadewa', 0xFFE3EBD0), Crop('plantain', 'Plantain', 'Borɔdeɛ', 0xFFEAF3C8), Crop('cassava', 'Cassava', 'Bankye', 0xFFF3E4D3), Crop('yam', 'Yam', 'Bayerɛ', 0xFFF0E3D6),
  Crop('maize', 'Maize', 'Aburo', 0xFFFFF0C2), Crop('pineapple', 'Pineapple', 'Aborɔbɛ', 0xFFFFEBC4),
];
Crop cropOf(String code) => crops.firstWhere((c) => c.code == code, orElse: () => Crop(code, code, '', 0xFFE3EBD0));

class Region {
  const Region(this.code, this.name, this.lat, this.lng);
  final String code, name;
  final double lat, lng;
}
const regions = [
  Region('ahafo', 'Ahafo', 6.8, -2.52), Region('ashanti', 'Ashanti', 6.69, -1.62), Region('bono', 'Bono', 7.34, -2.33), Region('bono-east', 'Bono East', 7.59, -1.94),
  Region('central', 'Central', 5.11, -1.25), Region('eastern', 'Eastern', 6.09, -0.26), Region('greater-accra', 'Greater Accra', 5.6, -0.19), Region('north-east', 'North East', 10.53, -0.37),
  Region('northern', 'Northern', 9.4, -0.84), Region('oti', 'Oti', 8.07, 0.18), Region('savannah', 'Savannah', 9.08, -1.82), Region('upper-east', 'Upper East', 10.79, -0.85),
  Region('upper-west', 'Upper West', 10.06, -2.5), Region('volta', 'Volta', 6.61, 0.47), Region('western', 'Western', 4.9, -1.76), Region('western-north', 'Western North', 6.2, -2.49),
];
