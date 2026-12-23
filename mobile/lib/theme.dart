import 'package:flutter/material.dart' hide Banner;
import 'reference.dart';

/// The same colours as web/src/styles.css.
abstract final class AgroColors {
  static const leaf = Color(0xFF1F6B3A), leafDark = Color(0xFF12472A), ink = Color(0xFF17251B), gold = Color(0xFFF6B92B), page = Color(0xFFF1F5EE);
  static const mint = Color(0xFFD9EFD9), sun = Color(0xFFFFEDB8), stone = Color(0xFFE6E9E4), blush = Color(0xFFFFE0DA), bad = Color(0xFFA32018);
}

ThemeData agroTheme() => ThemeData(
      colorScheme: ColorScheme.fromSeed(seedColor: AgroColors.leaf, primary: AgroColors.leaf, surface: AgroColors.page),
      scaffoldBackgroundColor: AgroColors.page,
      appBarTheme: const AppBarTheme(backgroundColor: AgroColors.leafDark, foregroundColor: Colors.white),
      cardTheme: CardThemeData(color: Colors.white, elevation: 0, margin: const EdgeInsets.only(bottom: 12), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18))),
      filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)), textStyle: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
      outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)), side: const BorderSide(color: AgroColors.leaf), textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
      floatingActionButtonTheme: const FloatingActionButtonThemeData(backgroundColor: AgroColors.gold, foregroundColor: AgroColors.ink, extendedTextStyle: TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
      navigationBarTheme: const NavigationBarThemeData(backgroundColor: Colors.white, indicatorColor: AgroColors.mint),
      inputDecorationTheme: InputDecorationTheme(filled: true, fillColor: Colors.white, border: OutlineInputBorder(borderRadius: BorderRadius.circular(14))),
    );

/// Dark green panel with a woven strip along the bottom edge.
class Banner extends StatelessWidget {
  const Banner({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity, color: AgroColors.leafDark,
        child: Column(children: [
          SafeArea(bottom: false, child: Padding(padding: const EdgeInsets.fromLTRB(20, 12, 20, 18), child: Align(alignment: Alignment.centerLeft, child: child))),
          const SizedBox(height: 10, width: double.infinity, child: CustomPaint(painter: _Weave())),
        ]),
      );
}
class _Weave extends CustomPainter {
  const _Weave();
  @override
  void paint(Canvas canvas, Size size) {
    const colours = [AgroColors.gold, AgroColors.leaf, Color(0xFFD8432F), AgroColors.ink];
    for (var i = 0; i * 14 < size.width; i++) {
      final x = i * 14.0;
      canvas.drawRect(Rect.fromLTWH(x, 0, 14, 5), Paint()..color = colours[i % 4]);
      canvas.drawRect(Rect.fromLTWH(x, 5, 14, 5), Paint()..color = colours[(i + 2) % 4]);
    }
  }
  @override
  bool shouldRepaint(_) => false;
}

class CropPicture extends StatelessWidget {
  const CropPicture(this.code, {super.key, required this.size});
  final String code;
  final double size;
  @override
  Widget build(BuildContext context) => Container(
        width: size, height: size, padding: EdgeInsets.all(size * .1),
        decoration: BoxDecoration(color: Color(cropOf(code).tint), borderRadius: BorderRadius.circular(size * .2)),
        child: Image.asset('assets/crops/$code.png', excludeFromSemantics: true, errorBuilder: (_, _, _) => const FittedBox(child: Icon(Icons.eco, color: AgroColors.leaf))),
      );
}

/// Status shown with a picture, words and colour, never colour alone.
class Tag extends StatelessWidget {
  const Tag(this.state, {super.key});
  final (String, IconData, Color, Color) state;
  @override
  Widget build(BuildContext context) {
    final (text, icon, back, front) = state;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5), decoration: BoxDecoration(color: back, borderRadius: BorderRadius.circular(8)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [Icon(icon, size: 18, color: front), const SizedBox(width: 6), Flexible(child: Text(text, style: TextStyle(color: front, fontSize: 15, fontWeight: FontWeight.w600)))]),
    );
  }
}
