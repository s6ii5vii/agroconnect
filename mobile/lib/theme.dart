import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'reference.dart';

/// The same colours as web/src/styles.css.
abstract final class AgroColors {
  static const leaf = Color(0xFF1F6B3A), leafDark = Color(0xFF12472A), ink = Color(0xFF18221B), soft = Color(0xFF59655C), gold = Color(0xFFF6B92B), line = Color(0xFFE0E5DF);
  static const mint = Color(0xFFDFF0DF), sun = Color(0xFFFFEDB8), stone = Color(0xFFE9ECE8), blush = Color(0xFFFFE0DA), bad = Color(0xFFA32018);
}

ThemeData agroTheme() {
  RoundedRectangleBorder shape(double r) => RoundedRectangleBorder(borderRadius: BorderRadius.circular(r));
  return ThemeData(
    colorScheme: ColorScheme.fromSeed(seedColor: AgroColors.leaf, primary: AgroColors.leaf, surface: Colors.white, onSurface: AgroColors.ink),
    scaffoldBackgroundColor: Colors.white,
    appBarTheme: const AppBarTheme(backgroundColor: Colors.white, foregroundColor: AgroColors.ink, surfaceTintColor: Colors.transparent, elevation: 0, titleTextStyle: TextStyle(color: AgroColors.ink, fontSize: 24, fontWeight: FontWeight.w800)),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54), shape: shape(12), textStyle: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700))),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48), foregroundColor: AgroColors.ink, shape: shape(12), side: const BorderSide(color: Color(0xFFC5CEC6)), textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600))),
    floatingActionButtonTheme: const FloatingActionButtonThemeData(backgroundColor: AgroColors.gold, foregroundColor: AgroColors.ink, extendedTextStyle: TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
    navigationBarTheme: const NavigationBarThemeData(backgroundColor: Colors.white, indicatorColor: AgroColors.mint, surfaceTintColor: Colors.transparent),
    inputDecorationTheme: InputDecorationTheme(border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
    pageTransitionsTheme: const PageTransitionsTheme(builders: {TargetPlatform.android: PredictiveBackPageTransitionsBuilder()}),
  );
}

/// A person's photo, or their initials when there is none or it cannot load.
class Avatar extends StatelessWidget {
  const Avatar(this.name, {super.key, this.url, this.radius = 20});
  final String name;
  final String? url;
  final double radius;
  @override
  Widget build(BuildContext context) {
    final letters = name.split(' ').where((w) => w.isNotEmpty).take(2).map((w) => w.characters.first.toUpperCase()).join();
    return ExcludeSemantics(child: CircleAvatar(radius: radius, backgroundColor: AgroColors.leaf, foregroundColor: Colors.white, foregroundImage: url == null ? null : NetworkImage(url!), onForegroundImageError: url == null ? null : (_, _) {},
        child: Text(letters.isEmpty ? '?' : letters, style: TextStyle(fontSize: radius * .68, fontWeight: FontWeight.w700))));
  }
}

/// The farmer's own photo if there is one, else a photo of that crop.
class Photo extends StatelessWidget {
  const Photo(this.crop, {super.key, this.url, this.waiting, this.radius = 14});
  final String crop;
  final String? url;
  final Uint8List? waiting;
  final double radius;
  @override
  Widget build(BuildContext context) {
    Widget stock() => Image.asset('assets/crops/$crop.jpg', fit: BoxFit.cover, excludeFromSemantics: true, errorBuilder: (_, _, _) => const ColoredBox(color: AgroColors.stone, child: Center(child: Icon(Icons.eco, color: AgroColors.leaf))));
    return ClipRRect(borderRadius: BorderRadius.circular(radius), child: SizedBox.expand(child: waiting != null
        ? Image.memory(waiting!, fit: BoxFit.cover, gaplessPlayback: true)
        : url == null ? stock()
        : Image.network(url!, fit: BoxFit.cover, gaplessPlayback: true, errorBuilder: (_, _, _) => stock(),
            frameBuilder: (_, child, frame, now) => ColoredBox(color: AgroColors.stone, child: AnimatedOpacity(opacity: now || frame != null ? 1 : 0, duration: const Duration(milliseconds: 250), child: SizedBox.expand(child: child))))));
  }
}

/// Shrinks a little under the finger, so a tap feels answered. The website does this on hover.
class Pressable extends StatefulWidget {
  const Pressable({super.key, required this.onTap, required this.child, this.radius = 14});
  final VoidCallback onTap;
  final Widget child;
  final double radius;
  @override
  State<Pressable> createState() => _PressableState();
}
class _PressableState extends State<Pressable> {
  bool down = false;
  @override
  Widget build(BuildContext context) => AnimatedScale(scale: down && !MediaQuery.disableAnimationsOf(context) ? .95 : 1, duration: const Duration(milliseconds: 130), curve: Curves.easeOut,
        child: InkWell(borderRadius: BorderRadius.circular(widget.radius), onTap: widget.onTap, onHighlightChanged: (v) => setState(() => down = v), child: widget.child));
}

/// Status shown with a picture, words and colour, never colour alone.
typedef Status = (String, IconData, Color, Color);
class Tag extends StatelessWidget {
  const Tag(this.state, {super.key});
  final Status state;
  @override
  Widget build(BuildContext context) {
    final (text, icon, back, front) = state;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4), decoration: BoxDecoration(color: back, borderRadius: BorderRadius.circular(8)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [Icon(icon, size: 17, color: front), const SizedBox(width: 5), Flexible(child: Text(text, style: TextStyle(color: front, fontSize: 14, fontWeight: FontWeight.w600)))]));
  }
}

class Empty extends StatelessWidget {
  const Empty(this.text, {super.key, this.icon = Icons.agriculture, this.action});
  final String text;
  final IconData icon;
  final Widget? action;
  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.fromLTRB(32, 72, 32, 32), children: [
        Icon(icon, size: 64, color: AgroColors.leaf), const SizedBox(height: 20), Text(text, textAlign: TextAlign.center, style: const TextStyle(fontSize: 18)), if (action != null) ...[const SizedBox(height: 24), action!]]);
}

class CropStrip extends StatelessWidget {
  const CropStrip({super.key, required this.chosen, required this.choose});
  final String? chosen;
  final ValueChanged<String?> choose;
  @override
  Widget build(BuildContext context) => SizedBox(height: 104, child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 16), children: [
        for (final c in [null, ...crops]) Semantics(button: true, selected: chosen == c?.code, child: Pressable(radius: 12, onTap: () => choose(c?.code), child: SizedBox(width: 80, child: Column(children: [
              AnimatedContainer(duration: const Duration(milliseconds: 180), width: 66, height: 66, padding: const EdgeInsets.all(3), decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(width: 3, color: chosen == c?.code ? AgroColors.leaf : Colors.transparent)),
                child: c == null ? const CircleAvatar(backgroundColor: AgroColors.stone, foregroundColor: AgroColors.ink, child: Text('All', style: TextStyle(fontWeight: FontWeight.w700))) : Photo(c.code, radius: 40)),
              const SizedBox(height: 4), Text(c?.name ?? 'Everything', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, fontWeight: chosen == c?.code ? FontWeight.w700 : FontWeight.w500))]))))]));
}
