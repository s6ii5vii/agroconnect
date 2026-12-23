import 'dart:async';
import 'package:flutter/material.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart' as sqf;
import 'api.dart';
import 'screens.dart';
import 'store.dart';
import 'sync.dart';
import 'theme.dart';

/// With a phone on USB, `adb reverse tcp:3000 tcp:3000` makes this reach the laptop.
const apiUrl = String.fromEnvironment('API_URL', defaultValue: 'http://127.0.0.1:3000');

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final store = await Store.open(sqf.databaseFactory, p.join(await sqf.getDatabasesPath(), 'agroconnect.db'));
  final sync = Sync(store, Api(apiUrl, store));
  final signedIn = await store.get('refresh') != null;
  if (signedIn) await sync.start();
  runApp(FarmerApp(sync: sync, signedIn: signedIn));
}

class FarmerApp extends StatefulWidget {
  const FarmerApp({super.key, required this.sync, required this.signedIn});
  final Sync sync;
  final bool signedIn;
  @override
  State<FarmerApp> createState() => _FarmerAppState();
}
class _FarmerAppState extends State<FarmerApp> {
  late bool signedIn = widget.signedIn;
  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'AgroConnect',
        debugShowCheckedModeBanner: false,
        theme: agroTheme(),
        home: signedIn
            ? Home(sync: widget.sync, signOut: () async { widget.sync.stop(); await widget.sync.api.signOut(); setState(() => signedIn = false); })
            : SignIn(sync: widget.sync, done: () async { await widget.sync.start(); setState(() => signedIn = true); }),
      );
}
