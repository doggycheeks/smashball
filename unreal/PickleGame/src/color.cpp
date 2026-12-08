#include "pickle/game/color.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>

namespace pickle {

double srgbToLinear(double c) { return c < 0.04045 ? c * 0.0773993808 : std::pow(c * 0.9478672986 + 0.0521327014, 2.4); }
double linearToSrgb(double c) { return c < 0.0031308 ? c * 12.92 : 1.055 * std::pow(c, 0.41666) - 0.055; }

Rgb colorFromHex(const std::string& css) {
  std::string h = css.size() && css[0] == '#' ? css.substr(1) : css;
  if (h.size() == 3) h = std::string{h[0], h[0], h[1], h[1], h[2], h[2]};
  long v = std::strtol(h.c_str(), nullptr, 16);
  return {srgbToLinear(((v >> 16) & 255) / 255.0), srgbToLinear(((v >> 8) & 255) / 255.0), srgbToLinear((v & 255) / 255.0)};
}
Rgb colorLerp(const Rgb& a, const Rgb& b, double t) {
  Rgb o = a; o.r += (b.r - o.r) * t; o.g += (b.g - o.g) * t; o.b += (b.b - o.b) * t; return o;
}
static int byte255(double lin) {
  double v = linearToSrgb(lin) * 255; v = v < 0 ? 0 : v > 255 ? 255 : v;
  return int(std::floor(v + 0.5));   // Math.round (v >= 0)
}
std::string colorHexString(const Rgb& c) {
  char buf[8]; std::snprintf(buf, sizeof buf, "%02x%02x%02x", byte255(c.r), byte255(c.g), byte255(c.b)); return buf;
}

}  // namespace pickle
