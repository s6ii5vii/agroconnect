import 'package:flutter/material.dart';
import 'api.dart';
import 'buyer.dart';
import 'farmer.dart';
import 'profile.dart';
import 'reference.dart';
import 'sync.dart';
import 'theme.dart';
export 'farmer.dart' show Sell;

String cedis(int pesewas) => 'GH₵ ${(pesewas / 100).toStringAsFixed(2)}';
String isoDay(DateTime d) => d.toIso8601String().substring(0, 10);
const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
String niceDay(String iso) => '${int.parse(iso.substring(8, 10))} ${_months[int.parse(iso.substring(5, 7)) - 1]}';
String place(Map? l) => l?['district'] ?? regions.where((r) => r.code == l?['region']).firstOrNull?.name ?? 'Ghana';
String problem(Object e) => e is Offline ? 'No connection. Try again when you have signal.' : e.toString();
void say(BuildContext c, String text) => ScaffoldMessenger.of(c).showSnackBar(SnackBar(content: Text(text)));

/// The other person's number: the server gives it only after an offer is accepted.
Future<void> showContact(BuildContext context, Sync sync, String offer) async {
  try {
    final c = await sync.api.call('GET', '/interests/$offer/contact');
    if (context.mounted) await showDialog<void>(context: context, builder: (d) => AlertDialog(title: Text(c['name']), content: SelectableText(c['phone'], style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w700)), actions: [TextButton(onPressed: () => Navigator.pop(d), child: const Text('Close'))]));
  } catch (e) { if (context.mounted) say(context, problem(e)); }
}

/// Phone, then code. Only a number we have not seen before is asked to register.
class SignIn extends StatefulWidget {
  const SignIn({super.key, required this.sync, required this.done});
  final Sync sync;
  final Future<void> Function() done;
  @override
  State<SignIn> createState() => _SignInState();
}
class _SignInState extends State<SignIn> {
  final phone = TextEditingController(), code = TextEditingController(), name = TextEditingController(), business = TextEditingController();
  String? sentTo, demoCode, error;
  String region = 'ashanti', role = 'farmer';
  bool register = false, consent = false, busy = false;

  Future<void> go(Future<void> Function() work) async {
    setState(() { busy = true; error = null; });
    try { await work(); } catch (e) {
      if (!mounted) return;
      setState(() { if (e is ApiError && e.code == 'signup_details_required') { register = true; } else { error = problem(e); } });
    } finally { if (mounted) setState(() => busy = false); }
  }
  Future<void> ask() => go(() async {
        final n = phone.text.replaceAll(RegExp(r'[\s-]'), '').replaceFirst(RegExp('^0'), '+233');
        if (!RegExp(r'^\+233\d{9}$').hasMatch(n)) throw ApiError(400, 'Enter your number, for example 024 123 4567');
        final r = await widget.sync.api.call('POST', '/auth/otp/request', body: {'phone': n});
        setState(() { sentTo = n; demoCode = r['dev_code']; code.text = demoCode ?? ''; });
      });
  Future<void> verify() => go(() async {
        if (register && name.text.trim().isEmpty) throw ApiError(400, 'Enter your name');
        if (register && role == 'buyer' && business.text.trim().isEmpty) throw ApiError(400, 'Enter your business name');
        if (register && !consent) throw ApiError(400, 'Please accept the privacy notice');
        final api = widget.sync.api;
        final r = await api.call('POST', '/auth/otp/verify', body: {'phone': sentTo, 'code': code.text, if (register) ...{'role': role, 'consent': true, 'display_name': name.text.trim()}});
        if (r['user']['role'] == 'admin') throw ApiError(403, 'Administrators sign in on the website.');
        await api.signedIn(r);
        final me = register ? await api.call('PATCH', '/me', body: {'region': region, if (role == 'buyer') 'buyer_business_name': business.text.trim()}) : r['user'];
        await widget.sync.remember(me);
        await widget.done();
      });

  @override
  Widget build(BuildContext context) => Scaffold(
        body: ListView(padding: EdgeInsets.zero, children: [
          if (!register) SizedBox(height: 330, child: Stack(fit: StackFit.expand, children: [
            Image.asset('assets/photos/market.jpg', fit: BoxFit.cover, errorBuilder: (_, _, _) => const ColoredBox(color: AgroColors.leafDark)),
            const DecoratedBox(decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0x550A1C10), Color(0x000A1C10), Color(0xE00A1C10)]))),
            const Padding(padding: EdgeInsets.fromLTRB(24, 56, 24, 22), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('AgroConnect', style: TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800)), Spacer(),
              Text('Fresh produce, straight from the farmer', style: TextStyle(color: Colors.white, fontSize: 30, height: 1.12, fontWeight: FontWeight.w800))])),
          ])),
          SafeArea(top: register, child: Padding(padding: const EdgeInsets.all(24), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(register ? 'Create your account' : sentTo != null ? 'Enter your code' : 'Sign in or register', style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800)), const SizedBox(height: 16),
            if (sentTo == null) TextField(controller: phone, keyboardType: TextInputType.phone, autofillHints: const [AutofillHints.telephoneNumber], style: const TextStyle(fontSize: 20), decoration: const InputDecoration(labelText: 'Phone number', hintText: '024 123 4567', prefixIcon: Icon(Icons.phone)))
            else if (!register) ...[
              Text('We sent 6 numbers to $sentTo.', style: const TextStyle(fontSize: 16)),
              if (demoCode != null) const Padding(padding: EdgeInsets.only(top: 8), child: Text('Demo mode: no SMS is sent, so your code is filled in for you.', style: TextStyle(color: AgroColors.soft))),
              const SizedBox(height: 16), TextField(controller: code, keyboardType: TextInputType.number, maxLength: 6, style: const TextStyle(fontSize: 26, letterSpacing: 8), decoration: const InputDecoration(labelText: 'Code', counterText: '')),
            ] else ...[
              Text('$sentTo is new here. How will you use AgroConnect?', style: const TextStyle(fontSize: 16)), const SizedBox(height: 12),
              Row(children: [_role('farmer', 'I sell produce', Icons.agriculture), const SizedBox(width: 12), _role('buyer', 'I buy produce', Icons.shopping_basket)]), const SizedBox(height: 16),
              TextField(controller: name, textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'Your name')), const SizedBox(height: 14),
              if (role == 'buyer') ...[TextField(controller: business, textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'Business name')), const SizedBox(height: 14)],
              DropdownButtonFormField(isExpanded: true, initialValue: region, decoration: const InputDecoration(labelText: 'Region'), items: [for (final r in regions) DropdownMenuItem(value: r.code, child: Text(r.name))], onChanged: (v) => setState(() => region = v!)),
              CheckboxListTile(contentPadding: EdgeInsets.zero, controlAffinity: ListTileControlAffinity.leading, value: consent, onChanged: (v) => setState(() => consent = v!), title: const Text('I agree that AgroConnect keeps my name, phone number and region. The other person sees my phone number only after an offer is accepted.', style: TextStyle(fontSize: 14))),
            ],
            if (error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(error!, style: const TextStyle(color: AgroColors.bad, fontWeight: FontWeight.w600))),
            const SizedBox(height: 20),
            FilledButton(onPressed: busy ? null : (sentTo == null ? ask : verify), child: busy ? const SizedBox.square(dimension: 22, child: CircularProgressIndicator(strokeWidth: 3)) : Text(sentTo == null ? 'Continue' : register ? 'Create account' : 'Sign in')),
            if (sentTo != null) TextButton(onPressed: () => setState(() { sentTo = null; register = false; code.clear(); error = null; }), child: const Text('Use another number')),
          ]))),
        ]),
      );
  Widget _role(String r, String label, IconData icon) => Expanded(child: Semantics(selected: role == r, button: true, child: InkWell(borderRadius: BorderRadius.circular(14), onTap: () => setState(() => role = r), child: AnimatedContainer(
        duration: const Duration(milliseconds: 180), padding: const EdgeInsets.symmetric(vertical: 18), decoration: BoxDecoration(color: role == r ? AgroColors.mint : Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(width: 2, color: role == r ? AgroColors.leaf : AgroColors.line)),
        child: Column(children: [Icon(icon, size: 34, color: AgroColors.leaf), const SizedBox(height: 6), Text(label, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700))])))));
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
    final waiting = sync.drafts.length + sync.photos.keys.where((id) => !sync.drafts.any((d) => d.id == id)).length;
    final yes = await showDialog<bool>(context: context, builder: (c) => AlertDialog(
          title: const Text('Sign out?'),
          content: Text(waiting == 0 ? 'You will need a new code to sign in again.' : '$waiting item(s) not sent yet will be lost from this phone.'),
          actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Stay')), TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Sign out'))]));
    if (yes != true || !mounted) return;
    Navigator.of(context).popUntil((r) => r.isFirst);
    await widget.signOut();
  }
  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: sync, builder: (context, _) {
        final buyer = sync.buyer, pending = sync.offers.where((o) => o['status'] == 'pending').length;
        final first = (sync.me?['display_name'] as String? ?? '').trim().split(' ').first;
        final notice = sync.photoProblem;
        if (notice != null) { sync.photoProblem = null; WidgetsBinding.instance.addPostFrameCallback((_) { if (context.mounted) say(context, notice); }); }
        return Scaffold(
          appBar: AppBar(title: Text(tab == 1 ? (buyer ? 'My offers' : 'Offers') : buyer ? 'Find produce' : first.isEmpty ? 'My produce' : 'Hello, $first'), actions: [IconButton(onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => Profile(sync: sync, signOut: confirmSignOut))), tooltip: 'Your profile', icon: Avatar(sync.me?['display_name'] ?? '', radius: 18, url: sync.me?['photo_id'] == null ? null : sync.api.photoUrl(sync.me!['photo_id']))), const SizedBox(width: 8)]),
          body: Column(children: [
            AnimatedSize(duration: const Duration(milliseconds: 220), child: sync.online ? const SizedBox(width: double.infinity) : Container(width: double.infinity, color: AgroColors.sun, padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12), child: Row(children: [const Icon(Icons.cloud_off), const SizedBox(width: 12), Expanded(child: Text(buyer ? 'No connection. Your offers are shown as last seen.' : 'No connection. You can still add produce. It will be sent later.'))]))),
            Expanded(child: buyer
                ? (!sync.approved ? _Waiting(sync) : IndexedStack(index: tab, children: [Find(sync: sync, sent: () => setState(() => tab = 1)), RefreshIndicator(onRefresh: () => sync.run(now: true), child: BuyerOffers(sync))]))
                : RefreshIndicator(onRefresh: () => sync.run(now: true), child: tab == 0 ? Produce(sync) : FarmerOffers(sync))),
          ]),
          floatingActionButton: tab == 0 && !buyer ? FloatingActionButton.extended(onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => Sell(sync: sync))), icon: const Icon(Icons.add_a_photo), label: const Text('Sell produce')) : null,
          bottomNavigationBar: NavigationBar(selectedIndex: tab, onDestinationSelected: (i) => setState(() => tab = i), destinations: [
            NavigationDestination(icon: Icon(buyer ? Icons.search : Icons.agriculture), label: buyer ? 'Find produce' : 'My produce'),
            NavigationDestination(icon: Badge(isLabelVisible: pending > 0 && !buyer, label: Text('$pending'), child: const Icon(Icons.handshake)), label: buyer ? 'My offers' : 'Offers'),
          ]),
        );
      });
}

class _Waiting extends StatelessWidget {
  const _Waiting(this.sync);
  final Sync sync;
  @override
  Widget build(BuildContext context) => RefreshIndicator(onRefresh: () => sync.run(now: true), child: Empty(sync.me?['buyer_verification'] == 'rejected'
      ? 'Your account was not approved.'
      : 'We are checking your business. Farmers share their phone numbers here, so an administrator approves each buyer first. This page opens by itself once you are approved.', icon: Icons.verified_user));
}
