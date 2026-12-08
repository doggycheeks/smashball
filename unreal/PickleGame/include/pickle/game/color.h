// PickleGame: the bits of THREE.Color the game's logic uses (skin tones for the computer players' looks).
// Colours are kept like three.js keeps them: linear RGB in 0..1, read from / written to sRGB hex strings.
#pragma once
#include <string>

namespace pickle {

struct Rgb { double r = 1, g = 1, b = 1; };
double srgbToLinear(double c);
double linearToSrgb(double c);
Rgb colorFromHex(const std::string& css);                 // new THREE.Color('#rrggbb' or '#rgb')
Rgb colorLerp(const Rgb& a, const Rgb& b, double t);      // a.clone().lerp(b, t)
std::string colorHexString(const Rgb& c);                 // c.getHexString(): 'rrggbb', no '#'

}  // namespace pickle
