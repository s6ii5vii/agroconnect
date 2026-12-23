import 'package:flutter/material.dart';

/// The licences of the example photos require naming the photographers. The same list is in docs/photo_credits.md.
const _credits = [
  ("Tomato", "Fresh Tomatoes.jpg", "Flixtey", 'CC BY-SA 4.0'),
  ("Pepper", "Habanero pepper at Bakin Dogo market Kaduna 02.jpg", "Weyham", 'CC BY-SA 4.0'),
  ("Onion", "A basket of onions in Ghana.jpg", "Edithobayaa1", 'CC BY-SA 4.0'),
  ("Okra", "Lady's Fingers.jpg", "Rahimatu03", 'CC BY-SA 4.0'),
  ("Garden egg", "Garden eggs or egg plant.jpg", "Daara Original", 'CC0'),
  ("Plantain", "Unripped plantain in Ghana.jpg", "Edithobayaa1", 'CC BY-SA 4.0'),
  ("Cassava", "Cassava tubers 1.2.jpg", "Hajia Hijjah", 'CC BY-SA 4.0'),
  ("Yam", "Yam market 01.jpg", "Ibn Dagara", 'CC BY-SA 4.0'),
  ("Maize", "Corn cobs lie in piles, showcasing their golden-brown tones and textures.jpg", "Shixart1985", 'CC BY 2.0'),
  ("Pineapple", "Pineapple fruits.jpg", "Hajia Hijjah", 'CC BY-SA 4.0'),
  ("Welcome screen", "Tomato sellers 9 - Ghana.jpeg", "Runjiv", 'CC BY-SA 4.0'),
];

class Credits extends StatelessWidget {
  const Credits({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const Text('Photo credits')), body: ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 32), children: [
        const Text('The example photos come from Wikimedia Commons (commons.wikimedia.org). We cropped, resized and compressed them; the changed versions keep the same licence as the original. Licence texts are at creativecommons.org/licenses.'),
        for (final (use, title, by, licence) in _credits) ListTile(contentPadding: EdgeInsets.zero, title: Text(use), subtitle: Text('$title\nBy $by, $licence')),
      ]));
}
