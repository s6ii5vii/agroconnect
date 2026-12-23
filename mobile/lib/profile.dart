import 'package:flutter/material.dart';
import 'credits.dart';
import 'farmer.dart' show takePhoto;
import 'reference.dart';
import 'screens.dart';
import 'sync.dart';
import 'theme.dart';

/// Who is signed in. The details show offline; saving a change needs a connection.
class Profile extends StatefulWidget {
  const Profile({super.key, required this.sync, required this.signOut});
  final Sync sync;
  final Future<void> Function() signOut;
  @override
  State<Profile> createState() => _ProfileState();
}
class _ProfileState extends State<Profile> {
  Map<String, dynamic> get me => widget.sync.me ?? const {};
  late final name = TextEditingController(text: me['display_name']), business = TextEditingController(text: me['buyer_business_name']);
  late String? region = me['region'];
  bool busy = false;
  @override
  void initState() { super.initState(); refresh(); }
  @override
  void dispose() { name.dispose(); business.dispose(); super.dispose(); }

  /// Picks up changes made on the website, such as an approval.
  Future<void> refresh() async {
    try {
      final before = me, now = Map<String, dynamic>.from(await widget.sync.api.call('GET', '/me'));
      await widget.sync.remember(now);
      if (!mounted) return;
      setState(() {
        if (name.text == (before['display_name'] ?? '')) name.text = now['display_name'] ?? '';
        if (business.text == (before['buyer_business_name'] ?? '')) business.text = now['buyer_business_name'] ?? '';
        if (region == before['region']) region = now['region'];
      });
    } catch (_) {} // the saved copy stays on screen
  }
  Future<void> photo({bool remove = false}) async {
    final p = remove ? null : await takePhoto(context);
    if (!mounted || p == null && !remove) return;
    setState(() => busy = true);
    try {
      await widget.sync.remember(await widget.sync.api.call(remove ? 'DELETE' : 'PUT', '/me/photo', body: p));
    } catch (e) { if (mounted) say(context, problem(e)); } finally { if (mounted) setState(() => busy = false); }
  }
  Future<void> save() async {
    if (name.text.trim().isEmpty) { say(context, 'Enter your name'); return; }
    setState(() => busy = true);
    try {
      await widget.sync.remember(await widget.sync.api.call('PATCH', '/me', body: {'display_name': name.text.trim(), 'region': ?region, if (widget.sync.buyer && !widget.sync.approved && business.text.trim().isNotEmpty) 'buyer_business_name': business.text.trim()}));
      if (mounted) say(context, 'Profile saved');
    } catch (e) { if (mounted) say(context, problem(e)); } finally { if (mounted) setState(() => busy = false); }
  }
  @override
  Widget build(BuildContext context) {
    final buyer = widget.sync.buyer, shown = me['display_name'] as String? ?? '';
    Widget line(IconData icon, String label, String value) => ListTile(contentPadding: EdgeInsets.zero, leading: Icon(icon, color: AgroColors.leaf), title: Text(label, style: const TextStyle(fontSize: 14, color: AgroColors.soft)), subtitle: Text(value, style: const TextStyle(fontSize: 17, color: AgroColors.ink)));
    return Scaffold(appBar: AppBar(title: const Text('Your profile')), body: ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 32), children: [
      Row(children: [Avatar(shown, radius: 44, url: me['photo_id'] == null ? null : widget.sync.api.photoUrl(me['photo_id'])), const SizedBox(width: 16),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(shown, style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w800)), Text(buyer ? 'Buyer' : 'Farmer', style: const TextStyle(fontSize: 16, color: AgroColors.soft))]))]), const SizedBox(height: 14),
      Row(children: [Expanded(child: OutlinedButton.icon(onPressed: busy ? null : photo, icon: const Icon(Icons.photo_camera), label: Text(me['photo_id'] == null ? 'Add a photo' : 'Change photo'))),
        if (me['photo_id'] != null) ...[const SizedBox(width: 10), Expanded(child: OutlinedButton(onPressed: busy ? null : () => photo(remove: true), child: const Text('Remove')))]]), const SizedBox(height: 8),
      Text('${buyer ? 'Farmers you send offers to' : 'Approved buyers'} can see your name and photo.', style: const TextStyle(color: AgroColors.soft)),
      line(Icons.phone, 'Phone number', me['phone'] ?? 'Shown when you are connected'),
      if (buyer) ...[line(Icons.store, 'Business', me['buyer_business_name'] ?? 'Not given'),
        line(Icons.verified_user, 'Status', const {'verified': 'Approved', 'rejected': 'Not approved'}[me['buyer_verification']] ?? 'Waiting for approval')], const SizedBox(height: 14),
      TextField(controller: name, maxLength: 60, textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'Name', counterText: '')), const SizedBox(height: 14),
      if (buyer && !widget.sync.approved) ...[TextField(controller: business, maxLength: 120, decoration: const InputDecoration(labelText: 'Business name', counterText: '')), const SizedBox(height: 14)],
      DropdownButtonFormField<String>(key: ValueKey(region), isExpanded: true, initialValue: region, decoration: const InputDecoration(labelText: 'Region'), items: [for (final r in regions) DropdownMenuItem(value: r.code, child: Text(r.name))], onChanged: (v) => setState(() => region = v)), const SizedBox(height: 22),
      FilledButton(onPressed: busy ? null : save, child: Text(busy ? 'Saving…' : 'Save changes')), const SizedBox(height: 10),
      OutlinedButton.icon(onPressed: widget.signOut, icon: const Icon(Icons.logout), label: const Text('Sign out')), const SizedBox(height: 6),
      TextButton(onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const Credits())), child: const Text('Photo credits')),
    ]));
  }
}
