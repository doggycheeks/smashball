// PickleGame: a small JSON value that behaves like a JavaScript value, so the progress / settings code can be ported
// line for line (the browser game keeps everything in plain JS objects: S, S.prof, S.career) and the save files stay
// byte-compatible with the browser game's (same key order, same number formatting as JSON.stringify).
//   - Undef = JavaScript's undefined (a missing key); objects keep their keys in insertion order (like JS, except
//     that JS puts integer-like keys first: none of the game's saves use such keys).
//   - toNumber / toInt32 / truthy / toString = the JS coercions +v, v | 0, !!v, String(v).
//   - dump() = JSON.stringify(v) (undefined members are left out, NaN / Infinity become null).
// No Unreal dependency: the Unreal project can convert to / from FJsonObject at its edges, or keep using this.
#pragma once
#include <cmath>
#include <cstdint>
#include <initializer_list>
#include <string>
#include <utility>
#include <vector>

namespace pickle {

class Json {
 public:
  enum class T : unsigned char { Undef, Null, Bool, Num, Str, Arr, Obj };

  Json() = default;                                   // undefined
  Json(std::nullptr_t) : t_(T::Null) {}
  Json(bool b) : t_(T::Bool), b_(b) {}
  Json(double d) : t_(T::Num), d_(d) {}
  Json(int i) : t_(T::Num), d_(i) {}
  Json(long long i) : t_(T::Num), d_(double(i)) {}
  Json(unsigned i) : t_(T::Num), d_(double(i)) {}
  Json(unsigned long i) : t_(T::Num), d_(double(i)) {}
  Json(const char* s) : t_(T::Str), s_(s) {}
  Json(std::string s) : t_(T::Str), s_(std::move(s)) {}
  static Json null() { return Json(nullptr); }
  static Json array(std::initializer_list<Json> v = {}) { Json j; j.t_ = T::Arr; j.a_ = v; return j; }
  static Json object() { Json j; j.t_ = T::Obj; return j; }
  // {"k", v, "k2", v2, ...} - an object literal
  static Json obj(std::initializer_list<std::pair<const char*, Json>> kv) {
    Json j = object(); for (auto& p : kv) j.set(p.first, p.second); return j;
  }

  T type() const { return t_; }
  bool isUndef() const { return t_ == T::Undef; }
  bool isNull() const { return t_ == T::Null; }
  bool isNullish() const { return t_ == T::Undef || t_ == T::Null; }   // v == null
  bool isBool() const { return t_ == T::Bool; }
  bool isNum() const { return t_ == T::Num; }
  bool isStr() const { return t_ == T::Str; }
  bool isArr() const { return t_ == T::Arr; }
  bool isObj() const { return t_ == T::Obj; }

  bool b() const { return b_; }
  double d() const { return d_; }
  const std::string& s() const { return s_; }

  // ---- objects (a non-object reads as empty; writing turns undefined / null into an object first)
  const Json& operator[](const std::string& k) const;
  Json& operator[](const std::string& k);           // creates the key (undefined) if missing
  Json& set(const std::string& k, Json v);          // o[k] = v (keeps the key's place if it exists)
  bool has(const std::string& k) const;              // k in o (own key, any value but a missing one)
  void erase(const std::string& k);                  // delete o[k]
  const std::vector<std::string>& keys() const { return k_; }
  // ---- arrays
  const Json& operator[](size_t i) const;
  Json& operator[](size_t i);
  const Json& operator[](int i) const { return (*this)[size_t(i)]; }
  Json& operator[](int i) { return (*this)[size_t(i)]; }
  size_t size() const { return t_ == T::Arr ? a_.size() : t_ == T::Obj ? k_.size() : 0; }
  void push(Json v);
  std::vector<Json>& elems() { return a_; }
  const std::vector<Json>& elems() const { return a_; }
  bool includes(const Json& v) const;               // arr.includes(v) (SameValueZero)

  // ---- JavaScript coercions
  double toNumber() const;     // +v
  int32_t toInt32() const;     // v | 0
  bool truthy() const;         // !!v
  std::string toString() const;  // String(v)

  // ---- JSON text
  std::string dump() const;    // JSON.stringify(v)
  static Json parse(const std::string& text, bool* ok = nullptr);   // JSON.parse (undefined + ok=false on bad text)

  bool operator==(const Json& o) const;   // deep, strict (numbers ===, NaN != NaN)
  bool operator!=(const Json& o) const { return !(*this == o); }

 private:
  T t_ = T::Undef;
  bool b_ = false;
  double d_ = 0;
  std::string s_;
  std::vector<Json> a_;            // array elements, or object values (same order as k_)
  std::vector<std::string> k_;     // object keys
  void dumpTo(std::string& out) const;
};

// Object.assign(target, src) for objects (src undefined / null / not an object: nothing)
void assign(Json& target, const Json& src);
// JavaScript's Number -> String (shortest round-trip digits, the same layout as V8 / JavaScriptCore)
std::string jsNumberToString(double d);
// Math.round, Math.max / Math.min with JavaScript's NaN rules
double jsRound(double x);
double jsMax(double a, double b);
double jsMin(double a, double b);
std::u16string toUtf16(const std::string& s);        // the UTF-16 code units a JS string holds
std::string jsSlice(const std::string& s, size_t n);   // s.slice(0, n): the first n UTF-16 units (half a pair stays, like JS)
// v.length for a string (UTF-16 units) or an array; nothing for anything else (undefined.length / null.length)
bool jsLength(const Json& v, double& len);
bool jsLess(const Json& a, const Json& b);            // a < b (two strings: by code units, else as numbers; NaN -> false)
inline bool jsGreater(const Json& a, const Json& b) { return jsLess(b, a); }
inline bool jsGreaterEq(const Json& a, const Json& b) { return a.isStr() && b.isStr() ? !jsLess(a, b) : a.toNumber() >= b.toNumber(); }   // a >= b
inline Json jsOr(const Json& a, const Json& b) { return a.truthy() ? a : b; }   // a || b

}  // namespace pickle
