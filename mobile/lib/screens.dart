import 'package:flutter/material.dart' hide Banner;
import 'package:flutter/services.dart';
import 'api.dart';
import 'reference.dart';
import 'store.dart';
import 'sync.dart';
import 'theme.dart';

String cedis(int pesewas) => 'GH₵ ${(pesewas / 100).toStringAsFixed(2)}';
String isoDay(DateTime d) => d.toIso8601String().substring(0, 10);
String problem(Object e) => e is Offline ? 'No connection. Try again when you have signal.' : e.toString();
void say(BuildContext c, String text) => ScaffoldMessenger.of(c).showSnackBar(SnackBar(content: Text(text)));

class SignIn extends StatefulWidget {
  const SignIn({super.key, required this.sync, required this.done});
  final Sync sync;
  final Future<void> Function() done;
  @override
  State<SignIn> createState() => _SignInState();
}
class _SignInState extends State<SignIn> {
  final phone = TextEditingController(), code = TextEditingController(), name = TextEditingController();
  String? sentTo, demoCode, error;
  String region = 'ashanti';
  bool isNew = false, consent = false, busy = false;

  Future<void> go(Future<void> Function() work) async {
    setState(() { busy = true; error = null; });
    try { await work(); } catch (e) { if (mounted) setState(() => error = problem(e)); } finally { if (mounted) setState(() => busy = false); }
  }
  Future<void> ask() => go(() async {
        final n = phone.text.replaceAll(RegExp(r'[\s-]'), '').replaceFirst(RegExp('^0'), '+233');
        if (!RegExp(r'^\+233\d{9}$').hasMatch(n)) throw ApiError(400, 'Enter your number, for example 024 123 4567');
        final r = await widget.sync.api.call('POST', '/auth/otp/request', body: {'phone': n});
        setState(() { sentTo = n; demoCode = r['dev_code']; });
      });
  Future<void> verify() => go(() async {
        if (isNew && (!consent || name.text.trim().isEmpty)) throw ApiError(400, 'Enter your name and accept the privacy notice');
        final api = widget.sync.api;
        final r = await api.call('POST', '/auth/otp/verify', body: {'phone': sentTo, 'code': code.text, if (isNew) ...{'role': 'farmer', 'consent': true, 'display_name': name.text.trim()}});
        if (r['user']['role'] != 'farmer') throw ApiError(403, 'This number belongs to a buyer. Use the website instead.');
        await api.signedIn(r);
        if (isNew) await api.call('PATCH', '/me', body: {'region': region});
        await widget.done();
      });

  @override
  Widget build(BuildContext context) => Scaffold(
        body: ListView(padding: EdgeInsets.zero, children: [
          Banner(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('AgroConnect', style: TextStyle(color: AgroColors.gold, fontSize: 18, fontWeight: FontWeight.w700)), const SizedBox(height: 12),
            const Text('Sell your harvest to buyers near you', style: TextStyle(color: Colors.white, fontSize: 30, height: 1.15, fontWeight: FontWeight.w800)), const SizedBox(height: 20),
            Row(children: [for (final c in const ['tomato', 'maize', 'pineapple', 'plantain']) Padding(padding: const EdgeInsets.only(right: 10), child: CropPicture(c, size: 60))]),
          ])),
          Padding(padding: const EdgeInsets.all(24), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (sentTo == null) ...[
            TextField(controller: phone, keyboardType: TextInputType.phone, style: const TextStyle(fontSize: 20), decoration: const InputDecoration(labelText: 'Phone number', prefixIcon: Icon(Icons.phone))),
          ] else ...[
            Text('Enter the 6 numbers sent to $sentTo'),
            if (demoCode != null) Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text('Demo mode, no SMS is sent. Your code is $demoCode', style: const TextStyle(fontWeight: FontWeight.w600))),
            const SizedBox(height: 8),
            TextField(controller: code, keyboardType: TextInputType.number, maxLength: 6, style: const TextStyle(fontSize: 24, letterSpacing: 6), decoration: const InputDecoration(labelText: 'Code')),
            SwitchListTile(contentPadding: EdgeInsets.zero, title: const Text('I am new here'), value: isNew, onChanged: (v) => setState(() => isNew = v)),
            if (isNew) ...[
              TextField(controller: name, decoration: const InputDecoration(labelText: 'Your name', prefixIcon: Icon(Icons.person))), const SizedBox(height: 16),
              DropdownButtonFormField(initialValue: region, decoration: const InputDecoration(labelText: 'Your region'), items: [for (final r in regions) DropdownMenuItem(value: r.code, child: Text(r.name))], onChanged: (v) => setState(() => region = v!)),
              CheckboxListTile(contentPadding: EdgeInsets.zero, controlAffinity: ListTileControlAffinity.leading, value: consent, onChanged: (v) => setState(() => consent = v!), title: const Text('I agree that AgroConnect keeps my name, phone number and farm location. A buyer sees my phone number only after I accept their offer.')),
            ],
          ],
          if (error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(error!, style: TextStyle(color: Theme.of(context).colorScheme.error, fontWeight: FontWeight.w600))),
          const SizedBox(height: 24),
          FilledButton(onPressed: busy ? null : (sentTo == null ? ask : verify), child: Text(sentTo == null ? 'Send code' : 'Sign in')),
          if (sentTo != null) TextButton(onPressed: () => setState(() { sentTo = null; code.clear(); error = null; }), child: const Text('Use another number')),
          ])),
        ]),
      );
}

class Home extends StatefulWidget {
  const Home({super.key, required this.sync, required this.signOut});
  final Sync sync;
  final Future<void> Function() signOut;
  @override
  State<Home> createState() => _HomeState();
}
class _HomeState extends State<Home> {
  int tab = 0;
  Sync get sync => widget.sync;
  Future<void> confirmSignOut() async {
    final waiting = sync.drafts.length;
    final yes = await showDialog<bool>(context: context, builder: (c) => AlertDialog(
          title: const Text('Sign out?'),
          content: Text(waiting == 0 ? 'You will need a new code to sign in again.' : '$waiting listing(s) not sent yet will be lost from this phone.'),
          actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Stay')), TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Sign out'))]));
    if (yes == true) await widget.signOut();
  }
  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: sync, builder: (context, _) {
        final pending = sync.offers.where((o) => o['status'] == 'pending').length;
        final onSale = sync.listings.where((l) => l['status'] == 'active').length, sold = sync.listings.where((l) => l['status'] == 'sold').length;
        final first = sync.name?.trim().split(' ').first ?? '';
        return Scaffold(
          body: Column(children: [
            Banner(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(child: Text(tab == 1 ? 'Offers' : first.isEmpty ? 'My produce' : 'Hello, $first', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 28, fontWeight: FontWeight.w800))),
                IconButton(onPressed: confirmSignOut, tooltip: 'Sign out', color: Colors.white, icon: const Icon(Icons.logout)),
              ]),
              const SizedBox(height: 12),
              Row(children: [_count(onSale, 'on sale'), const SizedBox(width: 10), _count(pending, pending == 1 ? 'new offer' : 'new offers', bright: pending > 0), const SizedBox(width: 10), _count(sold, 'sold')]),
            ])),
            if (!sync.online) Container(width: double.infinity, color: AgroColors.sun, padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12), child: const Row(children: [Icon(Icons.cloud_off), SizedBox(width: 12), Expanded(child: Text('No connection. You can still add produce. It will be sent later.'))])),
            Expanded(child: RefreshIndicator(onRefresh: () => sync.run(now: true), child: tab == 0 ? _Produce(sync) : _Offers(sync))),
          ]),
          floatingActionButton: tab == 0 ? FloatingActionButton.extended(onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => Sell(sync: sync))), icon: const Icon(Icons.add), label: const Text('Sell produce')) : null,
          bottomNavigationBar: NavigationBar(selectedIndex: tab, onDestinationSelected: (i) => setState(() => tab = i), destinations: [
            const NavigationDestination(icon: Icon(Icons.agriculture), label: 'My produce'),
            NavigationDestination(icon: Badge(isLabelVisible: pending > 0, label: Text('$pending'), child: const Icon(Icons.handshake)), label: 'Offers'),
          ]),
        );
      });
}

Widget _count(int n, String label, {bool bright = false}) => Expanded(child: Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(color: bright ? AgroColors.gold : const Color(0x26FFFFFF), borderRadius: BorderRadius.circular(12)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('$n', style: TextStyle(fontSize: 24, height: 1.1, fontWeight: FontWeight.w800, color: bright ? AgroColors.ink : Colors.white)),
        Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 14, color: bright ? AgroColors.ink : Colors.white)),
      ])));

class _Empty extends StatelessWidget {
  const _Empty(this.crop, this.text);
  final String crop, text;
  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.all(32), children: [
        Center(child: CropPicture(crop, size: 120)), const SizedBox(height: 20), Text(text, textAlign: TextAlign.center, style: const TextStyle(fontSize: 18))]);
}

class _Produce extends StatelessWidget {
  const _Produce(this.sync);
  final Sync sync;
  static const states = {
    'active': ('On sale', Icons.check_circle, AgroColors.mint, AgroColors.leafDark), 'sold': ('Sold', Icons.sell, AgroColors.stone, AgroColors.ink),
    'expired': ('Date passed', Icons.event_busy, AgroColors.stone, AgroColors.ink), 'withdrawn': ('Removed', Icons.remove_circle, AgroColors.stone, AgroColors.ink),
    'hidden': ('Hidden by AgroConnect', Icons.visibility_off, AgroColors.blush, AgroColors.bad),
  };
  @override
  Widget build(BuildContext context) {
    if (sync.drafts.isEmpty && sync.listings.isEmpty) return const _Empty('maize', 'Nothing on sale yet. Add your first harvest with the button below.');
    // What still needs the farmer comes first, finished sales last.
    final open = sync.listings.where((l) => l['status'] == 'active'), done = sync.listings.where((l) => l['status'] != 'active');
    return ListView(padding: const EdgeInsets.fromLTRB(16, 16, 16, 96), children: [
      for (final Draft d in sync.drafts) d.error == null
          ? _card(d.body, ('Waiting to send', Icons.schedule, AgroColors.sun, AgroColors.ink), null)
          : _card(d.body, ('Not sent: ${d.error}', Icons.error, AgroColors.blush, AgroColors.bad), OutlinedButton(onPressed: () => sync.discard(d.id), child: const Text('Delete'))),
      for (final l in open) _card(l, states['active']!, OutlinedButton.icon(onPressed: () => _sold(context, l), icon: const Icon(Icons.sell), label: const Text('Mark as sold'))),
      for (final l in done) _card(l, states[l['status']]!, null),
    ]);
  }
  /// Selling cannot be undone, so ask first.
  Future<void> _sold(BuildContext context, Map<String, dynamic> l) async {
    final yes = await showDialog<bool>(context: context, builder: (c) => AlertDialog(
          icon: CropPicture(l['crop'], size: 72), title: Text('Is all the ${cropOf(l['crop']).name.toLowerCase()} sold?'),
          content: const Text('Buyers will stop seeing it, and other offers for it will close. You cannot undo this.'),
          actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Not yet')), TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Yes, sold'))]));
    if (yes != true) return;
    try { await sync.act('/listings/${l['id']}/sold'); } catch (e) { if (context.mounted) say(context, problem(e)); }
  }
  Widget _card(Map<String, dynamic> l, (String, IconData, Color, Color) state, Widget? action) => Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          CropPicture(l['crop'], size: 84), const SizedBox(width: 14),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(cropOf(l['crop']).name, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
            Text('${l['quantity_kg']} kg at ${cedis(l['price_pesewas_per_kg'])} per kg', style: const TextStyle(fontSize: 16)), const SizedBox(height: 8), Tag(state)])),
        ]),
        if (action != null) ...[const SizedBox(height: 12), action],
      ])));
}

class _Offers extends StatelessWidget {
  const _Offers(this.sync);
  final Sync sync;
  static const states = {'accepted': ('You accepted', Icons.check_circle, AgroColors.mint, AgroColors.leafDark), 'declined': ('You said no', Icons.cancel, AgroColors.stone, AgroColors.ink), 'withdrawn': ('Buyer cancelled', Icons.undo, AgroColors.stone, AgroColors.ink), 'expired': ('Listing closed', Icons.event_busy, AgroColors.stone, AgroColors.ink)};
  @override
  Widget build(BuildContext context) {
    if (sync.offers.isEmpty) return const _Empty('tomato', 'No offers yet. Buyers will appear here.');
    Future<void> act(String path) async { try { await sync.act(path); } catch (e) { if (context.mounted) say(context, problem(e)); } }
    Future<void> contact(String id) async {
      try {
        final c = await sync.api.call('GET', '/interests/$id/contact');
        if (context.mounted) await showDialog<void>(context: context, builder: (d) => AlertDialog(title: Text(c['name']), content: SelectableText(c['phone'], style: const TextStyle(fontSize: 24)), actions: [TextButton(onPressed: () => Navigator.pop(d), child: const Text('Close'))]));
      } catch (e) { if (context.mounted) say(context, problem(e)); }
    }
    return ListView(padding: const EdgeInsets.all(12), children: [for (final o in sync.offers) Card(child: Padding(padding: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        CropPicture(o['listing']?['crop'] ?? '', size: 72), const SizedBox(width: 14),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${o['quantity_kg']} kg${o['offered_price_pesewas_per_kg'] == null ? '' : ' at ${cedis(o['offered_price_pesewas_per_kg'])} per kg'}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          Text(o['buyer']['business_name'] ?? o['buyer']['display_name'] ?? 'Buyer', style: const TextStyle(fontSize: 16)),
          if ((o['message'] as String).isNotEmpty) Text('"${o['message']}"', style: const TextStyle(fontStyle: FontStyle.italic)),
        ])),
      ]), const SizedBox(height: 14),
      if (o['status'] == 'pending') Row(children: [
        Expanded(child: FilledButton.icon(onPressed: () => act('/interests/${o['id']}/accept'), icon: const Icon(Icons.check), label: const Text('Accept'))), const SizedBox(width: 12),
        Expanded(child: OutlinedButton.icon(style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(56)), onPressed: () => act('/interests/${o['id']}/decline'), icon: const Icon(Icons.close), label: const Text('No'))),
      ]) else Row(children: [Flexible(child: Tag(states[o['status']]!)), const Spacer(), if (o['status'] == 'accepted') FilledButton.icon(style: FilledButton.styleFrom(minimumSize: const Size(0, 48)), onPressed: () => contact(o['id']), icon: const Icon(Icons.phone), label: const Text('Show phone'))]),
    ])))]);
  }
}

/// One question per screen, pictures first (QR04). Works with no connection (QR02).
class Sell extends StatefulWidget {
  const Sell({super.key, required this.sync});
  final Sync sync;
  @override
  State<Sell> createState() => _SellState();
}
class _SellState extends State<Sell> {
  int step = 0, days = 7;
  Crop? crop;
  String region = 'ashanti';
  final qty = TextEditingController(), price = TextEditingController();
  bool saving = false;
  int? get kg => int.tryParse(qty.text);
  int? get pesewas { final v = double.tryParse(price.text); return v == null ? null : (v * 100).round(); }
  bool get ready => switch (step) { 0 => crop != null, 1 => (kg ?? 0) > 0 && kg! <= 1000000, 2 => (pesewas ?? 0) > 0 && pesewas! <= 10000000, _ => true };

  @override
  void initState() { super.initState(); widget.sync.store.get('region').then((r) { if (r != null && mounted) setState(() => region = r); }); }
  Future<void> next() async {
    if (step < 4) { setState(() => step++); return; }
    setState(() => saving = true);
    final r = regions.firstWhere((x) => x.code == region), today = DateTime.now().toUtc();
    await widget.sync.store.set('region', region);
    await widget.sync.addDraft({'crop': crop!.code, 'quantity_kg': kg, 'price_pesewas_per_kg': pesewas, 'available_from': isoDay(today), 'available_to': isoDay(today.add(Duration(days: days))), 'location': {'lat': r.lat, 'lng': r.lng}});
    if (mounted) { say(context, 'Saved on your phone'); Navigator.pop(context); }
  }
  @override
  Widget build(BuildContext context) => PopScope(
        canPop: step == 0, onPopInvokedWithResult: (popped, _) { if (!popped) setState(() => step--); },
        child: Scaffold(
          appBar: AppBar(title: Text('Step ${step + 1} of 5'), bottom: PreferredSize(preferredSize: const Size.fromHeight(6), child: LinearProgressIndicator(value: (step + 1) / 5, minHeight: 6, color: AgroColors.gold, backgroundColor: const Color(0x33FFFFFF)))),
          body: SafeArea(child: Padding(padding: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(const ['What are you selling?', 'How many kilograms?', 'Price for one kilogram?', 'How long will it be available?', 'Where is it?'][step], style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800)), const SizedBox(height: 16),
            if (step > 0 && step < 4) Padding(padding: const EdgeInsets.only(bottom: 16), child: Row(children: [CropPicture(crop!.code, size: 56), const SizedBox(width: 12), Text(crop!.name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600))])),
            Expanded(child: switch (step) {
              0 => GridView.extent(maxCrossAxisExtent: 180, mainAxisSpacing: 12, crossAxisSpacing: 12, childAspectRatio: .95, children: [for (final c in crops) Material(
                    color: Color(c.tint), clipBehavior: Clip.antiAlias, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18), side: c == crop ? const BorderSide(color: AgroColors.leaf, width: 3) : BorderSide.none),
                    child: InkWell(onTap: () => setState(() { crop = c; step = 1; }), child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [CropPicture(c.code, size: 84), Text(c.name, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)), Text(c.twi, style: const TextStyle(fontSize: 15))])))]),
              1 => TextField(key: const Key('qty'), controller: qty, autofocus: true, keyboardType: TextInputType.number, inputFormatters: [FilteringTextInputFormatter.digitsOnly], style: const TextStyle(fontSize: 32), decoration: const InputDecoration(suffixText: 'kg'), onChanged: (_) => setState(() {})),
              2 => TextField(key: const Key('price'), controller: price, autofocus: true, keyboardType: const TextInputType.numberWithOptions(decimal: true), style: const TextStyle(fontSize: 32), decoration: const InputDecoration(prefixText: 'GH₵ '), onChanged: (_) => setState(() {})),
              3 => ListView(children: [for (final (d, label) in const [(3, '3 days'), (7, '1 week'), (14, '2 weeks'), (30, '1 month')]) Card(color: d == days ? Theme.of(context).colorScheme.primaryContainer : null, child: ListTile(leading: const Icon(Icons.calendar_month), title: Text(label, style: const TextStyle(fontSize: 20)), trailing: d == days ? const Icon(Icons.check) : null, onTap: () => setState(() => days = d)))]),
              _ => ListView(children: [DropdownButtonFormField(initialValue: region, decoration: const InputDecoration(labelText: 'Region'), items: [for (final r in regions) DropdownMenuItem(value: r.code, child: Text(r.name))], onChanged: (v) => setState(() => region = v!)), const SizedBox(height: 24), Card(child: Padding(padding: const EdgeInsets.all(14), child: Row(children: [CropPicture(crop!.code, size: 84), const SizedBox(width: 14), Expanded(child: Text('${crop!.name}, $kg kg at ${cedis(pesewas!)} per kg', style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w600)))])))]),
            }),
            FilledButton(onPressed: ready && !saving ? next : null, child: Text(step == 4 ? 'Put on sale' : 'Next')),
          ]))),
        ));
}
