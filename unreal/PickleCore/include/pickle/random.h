// PickleCore: the one source of randomness. The browser game uses Math.random; the port uses this seeded
// generator (mulberry32) so a C++ run and a JavaScript run with Math.random swapped for the same generator
// (test/js_reference.js) make identical choices and can be compared number for number.
#pragma once
#include <cstdint>

namespace pickle {

struct Rng {
  uint32_t s = 1;
  void seed(uint32_t v) { s = v; }
  double next() {   // [0, 1), the same bits as test/js_reference.js mulberry32
    s += 0x6D2B79F5u;
    uint32_t t = s;
    t = (t ^ (t >> 15)) * (t | 1u);
    t ^= t + (t ^ (t >> 7)) * (t | 61u);
    return double(t ^ (t >> 14)) / 4294967296.0;
  }
};
inline Rng& rng() { static Rng r; return r; }
inline double random01() { return rng().next(); }

}  // namespace pickle
