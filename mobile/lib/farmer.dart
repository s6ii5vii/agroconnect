import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'reference.dart';
import 'screens.dart';
import 'sync.dart';
import 'theme.dart';

/// Camera or gallery. The picture is made small on the phone before it is kept or sent.
Future<Uint8List?> takePhoto(BuildContext context) async {
  final from = await showModalBottomSheet<ImageSource>(context: context, showDragHandle: true, builder: (c) => SafeArea(child: Column(mainAxisSize: MainAxisSize.min, children: [
        ListTile(minTileHeight: 64, leading: const Icon(Icons.photo_camera, size: 30), title: const Text('Take a photo', style: TextStyle(fontSize: 18)), onTap: () => Navigator.pop(c, ImageSource.camera)),
        ListTile(minTileHeight: 64, leading: const Icon(Icons.photo_library, size: 30), title: const Text('Choose from gallery', style: TextStyle(fontSize: 18)), onTap: () => Navigator.pop(c, ImageSource.gallery))])));
  if (from == null) return null;
  try {
    return await (await ImagePicker().pickImage(source: from, maxWidth: 1280, maxHeight: 1280, imageQuality: 75, requestFullMetadata: false))?.readAsBytes();
  } on PlatformException { if (context.mounted) say(context, 'Could not open the camera or gallery. Check the app\'s permissions.'); return null; }
}

class Produce extends StatelessWidget {
  const Produce(this.sync, {super.key});
  final Sync sync;
  static const Map<String, Status> states = {
    'active': ('On sale', Icons.check_circle, AgroColors.mint, AgroColors.leafDark), 'sold': ('Sold', Icons.sell, AgroColors.stone, AgroColors.ink),
    'expired': ('Date passed', Icons.event_busy, AgroColors.stone, AgroColors.ink), 'withdrawn': ('Removed', Icons.remove_circle, AgroColors.stone, AgroColors.ink),
    'hidden': ('Hidden by AgroConnect', Icons.visibility_off, AgroColors.blush, AgroColors.bad),
  };
  @override
  Widget build(BuildContext context) {
    if (sync.drafts.isEmpty && sync.listings.isEmpty) return const Empty('Nothing on sale yet. Add your first harvest with the button below.');
    // What still needs the farmer comes first, finished sales last.
    final open = sync.listings.where((l) => l['status'] == 'active'), done = sync.listings.where((l) => l['status'] != 'active');
    return ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 100), children: [
      for (final d in sync.drafts) _item(context, d.body, d.error == null ? ('Waiting to send', Icons.schedule, AgroColors.sun, AgroColors.ink) : ('Not sent: ${d.error}', Icons.error, AgroColors.blush, AgroColors.bad), const [], () => _delete(context, d.body, () => sync.discard(d.id), 'It has not been sent to buyers yet.')),
      for (final l in open) _item(context, l, states['active']!, [
        OutlinedButton(onPressed: () async { final p = await takePhoto(context); if (p != null) await sync.addPhoto(l['id'], p); }, child: Text(l['photo_id'] == null && sync.photos[l['id']] == null ? 'Add photo' : 'Change photo')),
        OutlinedButton(onPressed: () => _sold(context, l), child: const Text('Mark as sold'))], () => _delete(context, l, () => sync.remove(l['id']), 'Buyers will stop seeing it, and offers still waiting will close.')),
      for (final l in done) Opacity(opacity: .65, child: _item(context, l, states[l['status']]!, const [], l['status'] == 'hidden' ? null : () => _delete(context, l, () => sync.remove(l['id']), 'It will leave your list.'))),
    ]);
  }
  Future<void> _delete(BuildContext context, Map<String, dynamic> l, Future<void> Function() work, String effect) async {
    final yes = await showDialog<bool>(context: context, builder: (c) => AlertDialog(
          icon: const Icon(Icons.delete, size: 36, color: AgroColors.bad), title: Text('Delete this ${cropOf(l['crop']).name.toLowerCase()} listing?'), content: Text('$effect You cannot undo this.'),
          actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Keep it')), TextButton(style: TextButton.styleFrom(foregroundColor: AgroColors.bad), onPressed: () => Navigator.pop(c, true), child: const Text('Delete'))]));
    if (yes != true) return;
    try { await work(); if (context.mounted) say(context, 'Listing deleted'); } catch (e) { if (context.mounted) say(context, problem(e)); }
  }
  /// Selling cannot be undone, so ask first.
  Future<void> _sold(BuildContext context, Map<String, dynamic> l) async {
    final yes = await showDialog<bool>(context: context, builder: (c) => AlertDialog(
          title: Text('Is all the ${cropOf(l['crop']).name.toLowerCase()} sold?'), content: const Text('Buyers will stop seeing it, and other offers for it will close. You cannot undo this.'),
          actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Not yet')), TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Yes, sold'))]));
    if (yes != true) return;
    try { await sync.act('/listings/${l['id']}/sold'); } catch (e) { if (context.mounted) say(context, problem(e)); }
  }
  Widget _item(BuildContext context, Map<String, dynamic> l, Status state, List<Widget> actions, VoidCallback? delete) => Padding(padding: const EdgeInsets.only(bottom: 26), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        AspectRatio(aspectRatio: 16 / 9, child: Stack(children: [
          Photo(l['crop'], waiting: sync.photos[l['id']], url: l['photo_id'] == null ? null : sync.api.photoUrl(l['photo_id'])),
          Positioned(left: 10, top: 10, right: 64, child: Align(alignment: Alignment.topLeft, child: Tag(state))),
          if (delete != null) Positioned(right: 6, top: 6, child: IconButton.filled(onPressed: delete, tooltip: 'Delete', style: IconButton.styleFrom(backgroundColor: Colors.white, foregroundColor: AgroColors.ink, minimumSize: const Size(48, 48)), icon: const Icon(Icons.delete_outline))),
          if (sync.photos[l['id']] != null) const Positioned(left: 10, bottom: 10, child: Tag(('Photo waiting to send', Icons.cloud_upload, AgroColors.sun, AgroColors.ink)))])),
        const SizedBox(height: 10), Text(cropOf(l['crop']).name, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
        Text('${l['quantity_kg']} kg at ${cedis(l['price_pesewas_per_kg'])} per kg', style: const TextStyle(fontSize: 16)),
        if (actions.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 10), child: Row(children: [for (final (i, a) in actions.indexed) ...[if (i > 0) const SizedBox(width: 10), Expanded(child: a)]])),
      ]));
}

class FarmerOffers extends StatelessWidget {
  const FarmerOffers(this.sync, {super.key});
  final Sync sync;
  static const Map<String, Status> states = {'pending': ('New', Icons.notifications_active, AgroColors.sun, AgroColors.ink), 'accepted': ('You accepted', Icons.check_circle, AgroColors.mint, AgroColors.leafDark), 'declined': ('You said no', Icons.cancel, AgroColors.stone, AgroColors.ink), 'withdrawn': ('Buyer cancelled', Icons.undo, AgroColors.stone, AgroColors.ink), 'expired': ('Listing closed', Icons.event_busy, AgroColors.stone, AgroColors.ink)};
  @override
  Widget build(BuildContext context) {
    if (sync.offers.isEmpty) return const Empty('No offers yet. Buyers will appear here.', icon: Icons.handshake);
    Future<void> act(String path) async { try { await sync.act(path); } catch (e) { if (context.mounted) say(context, problem(e)); } }
    return ListView.separated(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), itemCount: sync.offers.length, separatorBuilder: (_, _) => const Divider(height: 33, color: AgroColors.line), itemBuilder: (_, i) {
      final o = sync.offers[i], l = o['listing'], price = o['offered_price_pesewas_per_kg'];
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(width: 92, height: 80, child: Photo(l?['crop'] ?? '', url: l?['photo_id'] == null ? null : sync.api.photoUrl(l['photo_id'], small: true))), const SizedBox(width: 14),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [Avatar(o['buyer']['display_name'] ?? '', radius: 14, url: o['buyer']['photo_id'] == null ? null : sync.api.photoUrl(o['buyer']['photo_id'])), const SizedBox(width: 8),
              Expanded(child: Text(o['buyer']['business_name'] ?? o['buyer']['display_name'] ?? 'Buyer', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)))]),
            Text('${o['quantity_kg']} kg of ${cropOf(l?['crop'] ?? '').name.toLowerCase()}${price == null ? '' : ' at ${cedis(price)} per kg'}', style: const TextStyle(fontSize: 16)),
            if ((o['message'] as String).isNotEmpty) Text('"${o['message']}"', style: const TextStyle(color: AgroColors.soft)), const SizedBox(height: 6), Tag(states[o['status']]!)]))]),
        if (o['status'] == 'pending') Padding(padding: const EdgeInsets.only(top: 12), child: Row(children: [
          Expanded(child: FilledButton.icon(onPressed: () => act('/interests/${o['id']}/accept'), icon: const Icon(Icons.check), label: const Text('Accept'))), const SizedBox(width: 12),
          Expanded(child: OutlinedButton.icon(style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(54)), onPressed: () => act('/interests/${o['id']}/decline'), icon: const Icon(Icons.close), label: const Text('No')))])),
        if (o['status'] == 'accepted') Padding(padding: const EdgeInsets.only(top: 12), child: FilledButton.icon(onPressed: () => showContact(context, sync, o['id']), icon: const Icon(Icons.phone), label: const Text('Show phone number'))),
      ]);
    });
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
  Uint8List? photo;
  late String region = widget.sync.me?['region'] ?? 'ashanti';
  final qty = TextEditingController(), price = TextEditingController();
  bool saving = false;
  int? get kg => int.tryParse(qty.text);
  int? get pesewas { final v = double.tryParse(price.text); return v == null ? null : (v * 100).round(); }
  bool get ready => switch (step) { 0 => crop != null, 1 => (kg ?? 0) > 0 && kg! <= 1000000, 2 => (pesewas ?? 0) > 0 && pesewas! <= 10000000, _ => true };

  @override
  void initState() { super.initState(); widget.sync.store.get('region').then((r) { if (r != null && mounted) setState(() => region = r); }); }
  Future<void> next() async {
    if (step < 4) { FocusScope.of(context).unfocus(); setState(() => step++); return; }
    setState(() => saving = true);
    final r = regions.firstWhere((x) => x.code == region), today = DateTime.now().toUtc();
    await widget.sync.store.set('region', region);
    await widget.sync.addDraft({'crop': crop!.code, 'quantity_kg': kg, 'price_pesewas_per_kg': pesewas, 'available_from': isoDay(today), 'available_to': isoDay(today.add(Duration(days: days))), 'region': region, 'location': {'lat': r.lat, 'lng': r.lng}}, photo: photo);
    if (mounted) { say(context, 'Saved on your phone'); Navigator.pop(context); }
  }
  Future<void> pick() async { final p = await takePhoto(context); if (p != null && mounted) setState(() => photo = p); }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: step == 0, onPopInvokedWithResult: (popped, _) { if (!popped) setState(() => step--); },
        child: Scaffold(
          appBar: AppBar(title: Text('Step ${step + 1} of 5', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: AgroColors.ink)), bottom: PreferredSize(preferredSize: const Size.fromHeight(5), child: TweenAnimationBuilder(tween: Tween<double>(end: (step + 1) / 5), duration: const Duration(milliseconds: 280), curve: Curves.easeOut, builder: (_, v, _) => LinearProgressIndicator(value: v, minHeight: 5, backgroundColor: AgroColors.stone)))),
          body: SafeArea(child: Padding(padding: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(const ['What are you selling?', 'How many kilograms?', 'Price for one kilogram?', 'How long will it be available?', 'Add a photo and check'][step], style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800)), const SizedBox(height: 16),
            Expanded(child: AnimatedSwitcher(duration: const Duration(milliseconds: 220), layoutBuilder: (now, before) => Stack(alignment: Alignment.topCenter, children: [...before, ?now]), child: KeyedSubtree(key: ValueKey(step), child: switch (step) {
              0 => GridView.extent(maxCrossAxisExtent: 190, mainAxisSpacing: 14, crossAxisSpacing: 12, childAspectRatio: .98, children: [for (final c in crops) Pressable(onTap: () => setState(() { crop = c; step = 1; }), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Expanded(child: DecoratedBox(position: DecorationPosition.foreground, decoration: BoxDecoration(borderRadius: BorderRadius.circular(14), border: c == crop ? Border.all(color: AgroColors.leaf, width: 4) : null), child: Photo(c.code))), const SizedBox(height: 6),
                    Text(c.name, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)), Text(c.twi, style: const TextStyle(fontSize: 14, color: AgroColors.soft))]))]),
              1 => _ask(TextField(key: const Key('qty'), controller: qty, autofocus: true, keyboardType: TextInputType.number, inputFormatters: [FilteringTextInputFormatter.digitsOnly], style: const TextStyle(fontSize: 32), decoration: const InputDecoration(suffixText: 'kg'), onChanged: (_) => setState(() {}))),
              2 => _ask(TextField(key: const Key('price'), controller: price, autofocus: true, keyboardType: const TextInputType.numberWithOptions(decimal: true), style: const TextStyle(fontSize: 32), decoration: const InputDecoration(prefixText: 'GH₵ '), onChanged: (_) => setState(() {}))),
              3 => ListView(children: [for (final (d, label) in const [(3, '3 days'), (7, '1 week'), (14, '2 weeks'), (30, '1 month')]) Padding(padding: const EdgeInsets.only(bottom: 10), child: ListTile(minTileHeight: 64, tileColor: d == days ? AgroColors.mint : null, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(width: d == days ? 2 : 1, color: d == days ? AgroColors.leaf : AgroColors.line)), title: Text(label, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w600)), trailing: d == days ? const Icon(Icons.check_circle, color: AgroColors.leaf) : null, onTap: () => setState(() => days = d)))]),
              _ => ListView(children: [
                AspectRatio(aspectRatio: 16 / 9, child: InkWell(onTap: pick, borderRadius: BorderRadius.circular(14), child: photo != null ? Photo(crop!.code, waiting: photo) : DecoratedBox(decoration: BoxDecoration(color: const Color(0xFFF4F6F3), borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFFB3BEB5), width: 2)), child: const Column(mainAxisAlignment: MainAxisAlignment.center, children: [Icon(Icons.add_a_photo, size: 44, color: AgroColors.leaf), SizedBox(height: 8), Text('Add a photo of your produce', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700)), Text('Buyers trust a real photo more', style: TextStyle(color: AgroColors.soft))])))),
                if (photo != null) TextButton(onPressed: pick, child: const Text('Use a different photo')), const SizedBox(height: 14),
                Text('${crop!.name}, $kg kg at ${cedis(pesewas!)} per kg', style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700)), const SizedBox(height: 18),
                DropdownButtonFormField(isExpanded: true, initialValue: region, decoration: const InputDecoration(labelText: 'Where is it?'), items: [for (final r in regions) DropdownMenuItem(value: r.code, child: Text(r.name))], onChanged: (v) => setState(() => region = v!)), const SizedBox(height: 12)]),
            }))),
            const SizedBox(height: 12), FilledButton(onPressed: ready && !saving ? next : null, child: Text(step == 4 ? 'Put on sale' : 'Next')),
          ]))),
        ));
  Widget _ask(Widget field) => ListView(children: [Row(children: [SizedBox(width: 64, height: 56, child: Photo(crop!.code)), const SizedBox(width: 12), Text(crop!.name, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700))]), const SizedBox(height: 18), field]);
}
