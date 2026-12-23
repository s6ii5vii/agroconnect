import 'package:flutter/material.dart';
import 'package:uuid/uuid.dart';
import 'reference.dart';
import 'screens.dart';
import 'sync.dart';
import 'theme.dart';

class Find extends StatefulWidget {
  const Find({super.key, required this.sync, required this.sent});
  final Sync sync;
  final VoidCallback sent;
  @override
  State<Find> createState() => _FindState();
}
class _FindState extends State<Find> {
  String? crop, region, cursor;
  String sort = 'newest';
  List<Map<String, dynamic>>? found;
  Object? error;
  bool busy = false;
  int _asked = 0;

  @override
  void initState() { super.initState(); search(); }
  Future<void> search({bool more = false}) async {
    final mine = ++_asked; // an older, slower answer must not replace a newer one
    setState(() { busy = true; error = null; });
    try {
      final q = {'limit': '20', 'sort': sort, 'crop': ?crop, 'region': ?region, if (more) 'cursor': ?cursor};
      final page = await widget.sync.api.call('GET', '/listings?${Uri(queryParameters: q).query}');
      if (!mounted || mine != _asked) return;
      setState(() { found = [if (more) ...?found, ...(page['items'] as List).cast()]; cursor = page['next_cursor']; });
    } catch (e) { if (mounted && mine == _asked) setState(() => error = e); } finally { if (mounted && mine == _asked) setState(() => busy = false); }
  }
  @override
  Widget build(BuildContext context) {
    final items = found;
    return RefreshIndicator(onRefresh: search, child: CustomScrollView(physics: const AlwaysScrollableScrollPhysics(), slivers: [
      SliverToBoxAdapter(child: Padding(padding: const EdgeInsets.only(top: 6), child: CropStrip(chosen: crop, choose: (c) { crop = c; search(); }))),
      SliverToBoxAdapter(child: Padding(padding: const EdgeInsets.fromLTRB(16, 10, 16, 14), child: Row(children: [
        Expanded(child: DropdownButtonFormField<String?>(isExpanded: true, initialValue: region, decoration: const InputDecoration(labelText: 'Region', isDense: true), items: [const DropdownMenuItem(child: Text('All of Ghana')), for (final r in regions) DropdownMenuItem(value: r.code, child: Text(r.name))], onChanged: (v) { region = v; search(); })), const SizedBox(width: 10),
        Expanded(child: DropdownButtonFormField(isExpanded: true, initialValue: sort, decoration: const InputDecoration(labelText: 'Sort by', isDense: true), items: const [DropdownMenuItem(value: 'newest', child: Text('Newest')), DropdownMenuItem(value: 'price', child: Text('Lowest price')), DropdownMenuItem(value: 'available_soonest', child: Text('Soonest'))], onChanged: (v) { sort = v!; search(); }))]))),
      SliverToBoxAdapter(child: SizedBox(height: 3, child: busy ? const LinearProgressIndicator() : null)),
      if (error != null) SliverToBoxAdapter(child: Padding(padding: const EdgeInsets.all(24), child: Column(children: [Text(problem(error!), textAlign: TextAlign.center), const SizedBox(height: 12), OutlinedButton(onPressed: search, child: const Text('Try again'))])))
      else if (items != null && items.isEmpty) const SliverToBoxAdapter(child: Padding(padding: EdgeInsets.all(40), child: Text('Nothing here yet. Try another crop or region.', textAlign: TextAlign.center, style: TextStyle(fontSize: 17)))),
      if (items != null) SliverPadding(padding: const EdgeInsets.fromLTRB(16, 10, 16, 16), sliver: SliverGrid.builder(
        gridDelegate: SliverGridDelegateWithMaxCrossAxisExtent(maxCrossAxisExtent: 240, crossAxisSpacing: 14, mainAxisSpacing: 18, mainAxisExtent: 128 + MediaQuery.textScalerOf(context).scale(100)), itemCount: items.length, itemBuilder: (_, i) {
          final l = items[i];
          return Pressable(onTap: () async {
            final sent = await Navigator.push<bool>(context, MaterialPageRoute(builder: (_) => Details(sync: widget.sync, listing: l)));
            if (sent == true) widget.sent();
          }, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SizedBox(height: 126, child: Hero(tag: l['id'], child: Photo(l['crop'], url: l['photo_id'] == null ? null : widget.sync.api.photoUrl(l['photo_id'], small: true)))), const SizedBox(height: 8),
            Text(cropOf(l['crop']).name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
            Text('${cedis(l['price_pesewas_per_kg'])} per kg', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)),
            Text('${l['quantity_kg']} kg, ${place(l)}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: AgroColors.soft))]));
        })),
      if (cursor != null && error == null) SliverToBoxAdapter(child: Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), child: OutlinedButton(onPressed: busy ? null : () => search(more: true), child: const Text('Show more')))),
    ]));
  }
}

class Details extends StatefulWidget {
  const Details({super.key, required this.sync, required this.listing});
  final Sync sync;
  final Map<String, dynamic> listing;
  @override
  State<Details> createState() => _DetailsState();
}
class _DetailsState extends State<Details> {
  late final l = widget.listing;
  late final qty = TextEditingController(text: '${l['quantity_kg']}'), price = TextEditingController(text: ((l['price_pesewas_per_kg'] as int) / 100).toStringAsFixed(2)), message = TextEditingController();
  /// One key for this screen, so tapping twice still makes one offer.
  final key = const Uuid().v4();
  bool busy = false;
  String? error;
  int get kg => int.tryParse(qty.text) ?? 0;
  int get pesewas => ((double.tryParse(price.text) ?? 0) * 100).round();

  Future<void> send() async {
    setState(() { busy = true; error = null; });
    try {
      await widget.sync.api.call('POST', '/listings/${l['id']}/interests', key: key, body: {'quantity_kg': kg, 'offered_price_pesewas_per_kg': pesewas, 'message': message.text.trim()});
      await widget.sync.run(now: true);
      if (mounted) { say(context, 'Offer sent'); Navigator.pop(context, true); }
    } catch (e) { if (mounted) setState(() { busy = false; error = problem(e); }); }
  }
  @override
  Widget build(BuildContext context) {
    final f = l['farmer'], photo = l['photo_id'], ok = kg > 0 && kg <= l['quantity_kg'] && pesewas > 0;
    return Scaffold(
      appBar: AppBar(title: Text(cropOf(l['crop']).name)),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 32), children: [
        AspectRatio(aspectRatio: 4 / 3, child: Hero(tag: l['id'], child: Photo(l['crop'], url: photo == null ? null : widget.sync.api.photoUrl(photo)))),
        if (photo == null) const Padding(padding: EdgeInsets.only(top: 6), child: Text('Example photo. The farmer has not added one.', style: TextStyle(color: AgroColors.soft))), const SizedBox(height: 16),
        Text('${cedis(l['price_pesewas_per_kg'])} per kg', style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800)), const SizedBox(height: 4),
        Text('${l['quantity_kg']} kg, grade ${l['quality_grade']}, in ${place(l)}', style: const TextStyle(fontSize: 16)),
        Text('Available ${niceDay(l['available_from'])} to ${niceDay(l['available_to'])}', style: const TextStyle(fontSize: 16)),
        if ((l['description'] as String).isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(l['description'], style: const TextStyle(fontSize: 16))), const SizedBox(height: 14),
        Row(children: [Avatar(f['display_name'], url: f['photo_id'] == null ? null : widget.sync.api.photoUrl(f['photo_id'])), const SizedBox(width: 12), Expanded(child: Text('${f['display_name']}\n${f['completed_sales'] > 0 ? '${f['completed_sales']} sold before' : 'Verified phone number'}'))]),
        const Divider(height: 40, color: AgroColors.line),
        const Text('Make an offer', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)), const SizedBox(height: 14),
        Row(children: [
          Expanded(child: TextField(controller: qty, keyboardType: TextInputType.number, onChanged: (_) => setState(() {}), decoration: InputDecoration(labelText: 'Quantity', suffixText: 'kg', errorText: kg > l['quantity_kg'] ? 'Only ${l['quantity_kg']} kg' : null))), const SizedBox(width: 12),
          Expanded(child: TextField(controller: price, keyboardType: const TextInputType.numberWithOptions(decimal: true), onChanged: (_) => setState(() {}), decoration: const InputDecoration(labelText: 'Price per kg', prefixText: 'GH₵ ')))]), const SizedBox(height: 14),
        TextField(controller: message, maxLength: 300, decoration: const InputDecoration(labelText: 'Message (optional)', counterText: '')), const SizedBox(height: 16),
        Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [const Text('Total', style: TextStyle(fontSize: 17)), const SizedBox(width: 12), Flexible(child: Text(cedis(kg * pesewas), textAlign: TextAlign.end, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)))]),
        if (error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(error!, style: const TextStyle(color: AgroColors.bad, fontWeight: FontWeight.w600))), const SizedBox(height: 16),
        FilledButton(onPressed: ok && !busy ? send : null, child: Text(busy ? 'Sending…' : 'Send offer')), const SizedBox(height: 10),
        const Text("You get the farmer's phone number if they accept.", textAlign: TextAlign.center, style: TextStyle(color: AgroColors.soft)),
      ]));
  }
}

class BuyerOffers extends StatelessWidget {
  const BuyerOffers(this.sync, {super.key});
  final Sync sync;
  static const Map<String, Status> states = {'pending': ('Waiting for the farmer', Icons.schedule, AgroColors.sun, AgroColors.ink), 'accepted': ('Accepted', Icons.check_circle, AgroColors.mint, AgroColors.leafDark), 'declined': ('Declined', Icons.cancel, AgroColors.stone, AgroColors.ink), 'withdrawn': ('You cancelled', Icons.undo, AgroColors.stone, AgroColors.ink), 'expired': ('Listing closed', Icons.event_busy, AgroColors.stone, AgroColors.ink)};
  @override
  Widget build(BuildContext context) {
    if (sync.offers.isEmpty) return const Empty('You have not made an offer yet.', icon: Icons.handshake);
    return ListView.separated(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), itemCount: sync.offers.length, separatorBuilder: (_, _) => const Divider(height: 33, color: AgroColors.line), itemBuilder: (_, i) {
      final o = sync.offers[i], l = o['listing'], price = o['offered_price_pesewas_per_kg'];
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(width: 92, height: 80, child: Photo(l?['crop'] ?? '', url: l?['photo_id'] == null ? null : sync.api.photoUrl(l['photo_id'], small: true))), const SizedBox(width: 14),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(cropOf(l?['crop'] ?? '').name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            Text('${o['quantity_kg']} kg${price == null ? '' : ' at ${cedis(price)} per kg'}, ${place(l)}', style: const TextStyle(fontSize: 16)), const SizedBox(height: 6), Tag(states[o['status']]!)]))]),
        if (o['status'] == 'accepted') Padding(padding: const EdgeInsets.only(top: 12), child: FilledButton.icon(onPressed: () => showContact(context, sync, o['id']), icon: const Icon(Icons.phone), label: const Text("Show farmer's number"))),
        if (o['status'] == 'pending') Align(alignment: Alignment.centerRight, child: TextButton(onPressed: () async { try { await sync.act('/interests/${o['id']}/withdraw'); } catch (e) { if (context.mounted) say(context, problem(e)); } }, child: const Text('Cancel offer'))),
      ]);
    });
  }
}
