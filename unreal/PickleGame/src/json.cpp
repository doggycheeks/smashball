#include "pickle/game/json.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>

namespace pickle {

static const Json& undefRef() { static const Json u; return u; }

// ---------------------------------------------------------------- objects / arrays
const Json& Json::operator[](const std::string& k) const {
  if (t_ != T::Obj) return undefRef();
  for (size_t i = 0; i < k_.size(); i++) if (k_[i] == k) return a_[i];
  return undefRef();
}
Json& Json::operator[](const std::string& k) {
  if (t_ != T::Obj) { *this = object(); }
  for (size_t i = 0; i < k_.size(); i++) if (k_[i] == k) return a_[i];
  k_.push_back(k); a_.emplace_back(); return a_.back();
}
Json& Json::set(const std::string& k, Json v) { (*this)[k] = std::move(v); return *this; }
bool Json::has(const std::string& k) const {
  if (t_ != T::Obj) return false;
  for (auto& x : k_) if (x == k) return true;
  return false;
}
void Json::erase(const std::string& k) {
  if (t_ != T::Obj) return;
  for (size_t i = 0; i < k_.size(); i++) if (k_[i] == k) { k_.erase(k_.begin() + long(i)); a_.erase(a_.begin() + long(i)); return; }
}
const Json& Json::operator[](size_t i) const { return t_ == T::Arr && i < a_.size() ? a_[i] : undefRef(); }
Json& Json::operator[](size_t i) {
  if (t_ != T::Arr) { *this = array(); }
  if (i >= a_.size()) a_.resize(i + 1);
  return a_[i];
}
void Json::push(Json v) { if (t_ != T::Arr) *this = array(); a_.push_back(std::move(v)); }
bool Json::includes(const Json& v) const {
  if (t_ != T::Arr) return false;
  for (auto& e : a_) {
    if (e.t_ == T::Num && v.t_ == T::Num && std::isnan(e.d_) && std::isnan(v.d_)) return true;
    if (e == v) return true;
  }
  return false;
}

void assign(Json& target, const Json& src) {
  if (!src.isObj()) return;
  if (!target.isObj()) target = Json::object();
  for (size_t i = 0; i < src.keys().size(); i++) {
    const Json& v = src[src.keys()[i]];
    target.set(src.keys()[i], v);
  }
}

// ---------------------------------------------------------------- JavaScript numbers
double jsRound(double x) {
  if (std::isnan(x) || std::isinf(x)) return x;
  double r = std::floor(x);
  return x - r >= 0.5 ? r + 1 : r;
}
double jsMax(double a, double b) { if (std::isnan(a) || std::isnan(b)) return NAN; return a > b ? a : b; }
double jsMin(double a, double b) { if (std::isnan(a) || std::isnan(b)) return NAN; return a < b ? a : b; }

std::string jsNumberToString(double d) {
  if (std::isnan(d)) return "NaN";
  if (std::isinf(d)) return d > 0 ? "Infinity" : "-Infinity";
  if (d == 0) return "0";
  if (d < 0) return "-" + jsNumberToString(-d);
  // shortest digit string that reads back as d (ES Number::toString: k digits, decimal exponent n)
  char buf[40]; std::string digits; int n = 0;
  for (int p = 1; p <= 17; p++) {
    std::snprintf(buf, sizeof buf, "%.*e", p - 1, d);
    if (std::strtod(buf, nullptr) == d || p == 17) {
      const char* e = std::strchr(buf, 'e');
      for (const char* c = buf; c < e; c++) if (*c >= '0' && *c <= '9') digits += *c;
      n = std::atoi(e + 1) + 1;
      break;
    }
  }
  while (digits.size() > 1 && digits.back() == '0') digits.pop_back();
  int k = int(digits.size());
  std::string out;
  if (k <= n && n <= 21) { out = digits + std::string(size_t(n - k), '0'); }
  else if (0 < n && n <= 21) { out = digits.substr(0, size_t(n)) + "." + digits.substr(size_t(n)); }
  else if (-6 < n && n <= 0) { out = "0." + std::string(size_t(-n), '0') + digits; }
  else {
    int e = n - 1; std::string es = (e >= 0 ? "+" : "-") + std::to_string(std::abs(e));
    out = k == 1 ? digits + "e" + es : digits.substr(0, 1) + "." + digits.substr(1) + "e" + es;
  }
  return out;
}

// ---------------------------------------------------------------- coercions
static double strToNumber(const std::string& s0) {
  size_t a = 0, b = s0.size();
  auto ws = [](char c) { return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f' || c == '\v'; };
  while (a < b && ws(s0[a])) a++;
  while (b > a && ws(s0[b - 1])) b--;
  std::string s = s0.substr(a, b - a);
  if (s.empty()) return 0;
  if (s == "Infinity" || s == "+Infinity") return INFINITY;
  if (s == "-Infinity") return -INFINITY;
  if (s.size() > 2 && s[0] == '0' && (s[1] == 'x' || s[1] == 'X' || s[1] == 'o' || s[1] == 'O' || s[1] == 'b' || s[1] == 'B')) {
    int base = (s[1] == 'x' || s[1] == 'X') ? 16 : (s[1] == 'o' || s[1] == 'O') ? 8 : 2;
    double v = 0;
    for (size_t i = 2; i < s.size(); i++) {
      char c = s[i]; int dg = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : 99;
      if (dg >= base) return NAN;
      v = v * base + dg;
    }
    return v;
  }
  // a plain decimal literal only (strtod would also take "inf", "nan", hex floats)
  size_t i = 0; if (s[i] == '+' || s[i] == '-') i++;
  bool dig = false; while (i < s.size() && isdigit((unsigned char)s[i])) { i++; dig = true; }
  if (i < s.size() && s[i] == '.') { i++; while (i < s.size() && isdigit((unsigned char)s[i])) { i++; dig = true; } }
  if (!dig) return NAN;
  if (i < s.size() && (s[i] == 'e' || s[i] == 'E')) {
    i++; if (i < s.size() && (s[i] == '+' || s[i] == '-')) i++;
    bool ed = false; while (i < s.size() && isdigit((unsigned char)s[i])) { i++; ed = true; }
    if (!ed) return NAN;
  }
  if (i != s.size()) return NAN;
  return std::strtod(s.c_str(), nullptr);
}

double Json::toNumber() const {
  switch (t_) {
    case T::Undef: return NAN;
    case T::Null: return 0;
    case T::Bool: return b_ ? 1 : 0;
    case T::Num: return d_;
    case T::Str: return strToNumber(s_);
    case T::Arr: return strToNumber(toString());
    case T::Obj: return NAN;
  }
  return NAN;
}
int32_t Json::toInt32() const {
  double d = toNumber();
  if (std::isnan(d) || std::isinf(d)) return 0;
  double t = std::trunc(d), m = std::fmod(t, 4294967296.0);
  if (m < 0) m += 4294967296.0;
  return int32_t(uint32_t(m));
}
bool Json::truthy() const {
  switch (t_) {
    case T::Undef: case T::Null: return false;
    case T::Bool: return b_;
    case T::Num: return d_ != 0 && !std::isnan(d_);
    case T::Str: return !s_.empty();
    default: return true;
  }
}
std::string Json::toString() const {
  switch (t_) {
    case T::Undef: return "undefined";
    case T::Null: return "null";
    case T::Bool: return b_ ? "true" : "false";
    case T::Num: return jsNumberToString(d_);
    case T::Str: return s_;
    case T::Arr: {
      std::string o;
      for (size_t i = 0; i < a_.size(); i++) { if (i) o += ','; if (!a_[i].isNullish()) o += a_[i].toString(); }
      return o;
    }
    case T::Obj: return "[object Object]";
  }
  return "";
}

bool Json::operator==(const Json& o) const {
  if (t_ != o.t_) return false;
  switch (t_) {
    case T::Undef: case T::Null: return true;
    case T::Bool: return b_ == o.b_;
    case T::Num: return d_ == o.d_;
    case T::Str: return s_ == o.s_;
    case T::Arr: return a_ == o.a_;
    case T::Obj: return k_ == o.k_ && a_ == o.a_;
  }
  return false;
}

// ---------------------------------------------------------------- JSON.stringify
static void dumpStr(const std::string& s, std::string& out) {
  out += '"';
  for (unsigned char c : s) {
    switch (c) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\b': out += "\\b"; break;
      case '\f': out += "\\f"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (c < 0x20) { char b[8]; std::snprintf(b, sizeof b, "\\u%04x", c); out += b; }
        else out += char(c);
    }
  }
  out += '"';
}
void Json::dumpTo(std::string& out) const {
  switch (t_) {
    case T::Undef: case T::Null: out += "null"; break;
    case T::Bool: out += b_ ? "true" : "false"; break;
    case T::Num: out += std::isfinite(d_) ? jsNumberToString(d_) : "null"; break;
    case T::Str: dumpStr(s_, out); break;
    case T::Arr:
      out += '[';
      for (size_t i = 0; i < a_.size(); i++) { if (i) out += ','; a_[i].dumpTo(out); }   // (undefined in an array -> null)
      out += ']';
      break;
    case T::Obj: {
      out += '{'; bool first = true;
      for (size_t i = 0; i < k_.size(); i++) {
        if (a_[i].isUndef()) continue;   // JSON.stringify leaves undefined members out
        if (!first) out += ','; first = false;
        dumpStr(k_[i], out); out += ':'; a_[i].dumpTo(out);
      }
      out += '}';
      break;
    }
  }
}
std::string Json::dump() const {
  if (t_ == T::Undef) return "undefined";   // (JSON.stringify(undefined) is undefined, not a string)
  std::string o; dumpTo(o); return o;
}

// ---------------------------------------------------------------- JSON.parse
namespace {
struct Parser {
  const std::string& s; size_t i = 0; bool bad = false;
  void ws() { while (i < s.size() && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r')) i++; }
  bool lit(const char* w) { size_t n = std::strlen(w); if (s.compare(i, n, w) == 0) { i += n; return true; } return false; }
  static void utf8(uint32_t cp, std::string& o) {
    if (cp < 0x80) o += char(cp);
    else if (cp < 0x800) { o += char(0xC0 | (cp >> 6)); o += char(0x80 | (cp & 0x3F)); }
    else if (cp < 0x10000) { o += char(0xE0 | (cp >> 12)); o += char(0x80 | ((cp >> 6) & 0x3F)); o += char(0x80 | (cp & 0x3F)); }
    else { o += char(0xF0 | (cp >> 18)); o += char(0x80 | ((cp >> 12) & 0x3F)); o += char(0x80 | ((cp >> 6) & 0x3F)); o += char(0x80 | (cp & 0x3F)); }
  }
  bool hex4(uint32_t& v) {
    if (i + 4 > s.size()) return false;
    v = 0;
    for (int k = 0; k < 4; k++) {
      char c = s[i++]; v <<= 4;
      if (c >= '0' && c <= '9') v |= uint32_t(c - '0'); else if (c >= 'a' && c <= 'f') v |= uint32_t(c - 'a' + 10);
      else if (c >= 'A' && c <= 'F') v |= uint32_t(c - 'A' + 10); else return false;
    }
    return true;
  }
  std::string str() {
    std::string o; i++;   // opening quote
    while (i < s.size()) {
      char c = s[i++];
      if (c == '"') return o;
      if ((unsigned char)c < 0x20) { bad = true; return o; }
      if (c != '\\') { o += c; continue; }
      if (i >= s.size()) break;
      char e = s[i++];
      switch (e) {
        case '"': o += '"'; break; case '\\': o += '\\'; break; case '/': o += '/'; break;
        case 'b': o += '\b'; break; case 'f': o += '\f'; break; case 'n': o += '\n'; break;
        case 'r': o += '\r'; break; case 't': o += '\t'; break;
        case 'u': {
          uint32_t cp; if (!hex4(cp)) { bad = true; return o; }
          if (cp >= 0xD800 && cp < 0xDC00 && i + 6 <= s.size() && s[i] == '\\' && s[i + 1] == 'u') {
            size_t save = i; i += 2; uint32_t lo;
            if (hex4(lo) && lo >= 0xDC00 && lo < 0xE000) cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00); else i = save;
          }
          utf8(cp, o); break;
        }
        default: bad = true; return o;
      }
    }
    bad = true; return o;
  }
  Json value() {
    ws(); if (i >= s.size()) { bad = true; return Json(); }
    char c = s[i];
    if (c == '{') {
      i++; Json o = Json::object(); ws();
      if (i < s.size() && s[i] == '}') { i++; return o; }
      for (;;) {
        ws(); if (i >= s.size() || s[i] != '"') { bad = true; return o; }
        std::string k = str(); ws();
        if (i >= s.size() || s[i] != ':') { bad = true; return o; }
        i++; o.set(k, value()); if (bad) return o; ws();
        if (i < s.size() && s[i] == ',') { i++; continue; }
        if (i < s.size() && s[i] == '}') { i++; return o; }
        bad = true; return o;
      }
    }
    if (c == '[') {
      i++; Json a = Json::array(); ws();
      if (i < s.size() && s[i] == ']') { i++; return a; }
      for (;;) {
        a.push(value()); if (bad) return a; ws();
        if (i < s.size() && s[i] == ',') { i++; continue; }
        if (i < s.size() && s[i] == ']') { i++; return a; }
        bad = true; return a;
      }
    }
    if (c == '"') return Json(str());
    if (lit("true")) return Json(true);
    if (lit("false")) return Json(false);
    if (lit("null")) return Json(nullptr);
    size_t a = i;
    if (i < s.size() && s[i] == '-') i++;
    if (i < s.size() && s[i] == '0') i++;
    else if (i < s.size() && s[i] >= '1' && s[i] <= '9') while (i < s.size() && isdigit((unsigned char)s[i])) i++;
    else { bad = true; return Json(); }
    if (i < s.size() && s[i] == '.') { i++; if (i >= s.size() || !isdigit((unsigned char)s[i])) { bad = true; return Json(); } while (i < s.size() && isdigit((unsigned char)s[i])) i++; }
    if (i < s.size() && (s[i] == 'e' || s[i] == 'E')) {
      i++; if (i < s.size() && (s[i] == '+' || s[i] == '-')) i++;
      if (i >= s.size() || !isdigit((unsigned char)s[i])) { bad = true; return Json(); }
      while (i < s.size() && isdigit((unsigned char)s[i])) i++;
    }
    return Json(std::strtod(s.substr(a, i - a).c_str(), nullptr));
  }
};
}  // namespace

Json Json::parse(const std::string& text, bool* ok) {
  Parser p{text}; Json v = p.value(); p.ws();
  if (p.i != text.size()) p.bad = true;
  if (ok) *ok = !p.bad;
  return p.bad ? Json() : v;
}

// ---------------------------------------------------------------- JavaScript strings + comparisons
std::u16string toUtf16(const std::string& s) {
  std::u16string out; size_t i = 0;
  while (i < s.size()) {
    unsigned char c = (unsigned char)s[i]; uint32_t cp; int n;
    if (c < 0x80) { cp = c; n = 1; } else if ((c >> 5) == 6) { cp = c & 0x1f; n = 2; } else if ((c >> 4) == 14) { cp = c & 0x0f; n = 3; } else { cp = c & 0x07; n = 4; }
    for (int k = 1; k < n && i + k < s.size(); k++) cp = (cp << 6) | ((unsigned char)s[i + k] & 0x3f);
    i += n;
    if (cp >= 0x10000) { cp -= 0x10000; out.push_back(char16_t(0xD800 + (cp >> 10))); out.push_back(char16_t(0xDC00 + (cp & 0x3ff))); }
    else out.push_back(char16_t(cp));
  }
  return out;
}
bool jsLength(const Json& v, double& len) {
  if (v.isStr()) { len = double(toUtf16(v.s()).size()); return true; }
  if (v.isArr()) { len = double(v.size()); return true; }
  return false;
}
bool jsLess(const Json& a, const Json& b) {
  if (a.isStr() && b.isStr()) return toUtf16(a.s()) < toUtf16(b.s());
  double x = a.toNumber(), y = b.toNumber();
  return x < y;   // NaN compares false
}

std::string jsSlice(const std::string& s, size_t n) {
  const std::u16string u = toUtf16(s);
  if (u.size() <= n) return s;
  std::string o;
  for (size_t i = 0; i < n; i++) {
    uint32_t c = u[i];
    if (c >= 0xD800 && c < 0xDC00 && i + 1 < n && u[i + 1] >= 0xDC00 && u[i + 1] < 0xE000) { c = 0x10000 + ((c - 0xD800) << 10) + (u[i + 1] - 0xDC00); i++; }
    if (c < 0x80) o += char(c);
    else if (c < 0x800) { o += char(0xC0 | (c >> 6)); o += char(0x80 | (c & 63)); }
    else if (c < 0x10000) { o += char(0xE0 | (c >> 12)); o += char(0x80 | ((c >> 6) & 63)); o += char(0x80 | (c & 63)); }
    else { o += char(0xF0 | (c >> 18)); o += char(0x80 | ((c >> 12) & 63)); o += char(0x80 | ((c >> 6) & 63)); o += char(0x80 | (c & 63)); }
  }
  return o;
}

}  // namespace pickle
