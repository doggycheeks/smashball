#include "pickle/game/career.h"

#include <cctype>

#include "pickle/game/settings.h"

namespace pickle {

const std::vector<Tour> TOURS = {
  {"park", "Sunnyside Open", "park", "Your first tournament: a sunny park, friendly locals.", "",
    {"Pickle-green paddle", "paddle", "#7bc043"},
    {{"Round of 8", "Dink Dawson", "easy"}, {"Semifinal", "Paula Pepper", "easy"}, {"Final", "Kitchen Kev", "medium"}}},
  {"rooftop", "Downtown Sunset Series", "rooftop", "City lights and faster players.", "",
    {"Sunset orange shirt", "cloth", "#ff7a3d"},
    {{"Round of 8", "Rhea Rally", "medium"}, {"Semifinal", "Marco Lobbs", "medium"}, {"Final", "Spin Doctor", "hard", 3}}},
  {"beach", "Beach Bash Doubles", "beach", "Doubles by the sea: you and a partner, two against two.", "Sandy Shores",
    {"Ocean teal paddle", "paddle", "#14b8c4"},
    {{"Round of 8", "The Tide Twins", "medium", 0, "doubles", {"Coral", "Reef"}},
     {"Semifinal", "Sun & Sand", "hard", 0, "doubles", {"Sunny", "Dune"}},
     {"Final", "The Wave Riders", "hard", 0, "doubles", {"Kai", "Nalu"}}}},
  {"gym", "Indoor Masters", "gym", "No wind, no excuses. Every final is best of three.", "",
    {"Chrome paddle", "paddle", "#c0c7d1"},
    {{"Quarterfinal", "Iron Ivy", "hard"}, {"Semifinal", "Volley Vance", "hard"}, {"Final", "The Professor", "legend", 3}}},
  // id 'stadium' kept: progress keys are 'stadium:N' (the tour moved to Wimbledon in v2.16.1)
  {"stadium", "Championship Finals", "wimbledon", "Centre Court on the grass at Wimbledon. Only legends here.", "",
    {"Champion gold paddle + shirt", "both", "#d4af37"},
    {{"Quarterfinal", "Ace Alvarez", "hard"}, {"Semifinal", "Erne Machine", "legend"}, {"Final", "The Pickle King", "legend", 3}}}};

const std::vector<std::string> CAREER_SHIRTS = {"#1f2937", "#7f1d1d", "#065f46", "#4c1d95", "#0c4a6e", "#713f12", "#831843"};

static std::string key(int t, int i) { return std::string(TOURS[t].id) + ":" + std::to_string(i); }
static std::string lower(std::string s) { for (auto& c : s) c = char(std::tolower((unsigned char)c)); return s; }

bool careerWon(const Json& career, int t, int i) { return career["done"].includes(Json(key(t, i))); }
bool tourDone(const Json& career, int t) {
  for (size_t i = 0; i < TOURS[t].matches.size(); i++) if (!careerWon(career, t, int(i))) return false;
  return true;
}
bool tourOpen(const Json& career, int t) { return t == 0 || tourDone(career, t - 1); }
int tourNext(const Json& career, int t) {
  for (size_t i = 0; i < TOURS[t].matches.size(); i++) if (!careerWon(career, t, int(i))) return int(i);
  return -1;
}
std::vector<std::string> careerColors(const Json& career, const std::string& k) {
  std::vector<std::string> out;
  for (auto& T : TOURS)
    if (career["trophies"].includes(Json(T.id)) && (k == T.reward.key || std::string(T.reward.key) == "both")) out.push_back(T.reward.color);
  return out;
}

Json careerOpts(int t, int i, const std::string& shirt, const std::string& shorts) {
  const Tour& T = TOURS[t]; const CareerMatch& m = T.matches[i];
  std::string oppShirt = CAREER_SHIRTS[(t * 3 + i) % CAREER_SHIRTS.size()];
  bool doubles = std::string(m.format) == "doubles";
  std::vector<std::string> opps = doubles ? m.opps : std::vector<std::string>{m.opp};
  Json names = Json::array(), looks = Json::array();
  for (auto& n : opps) { names.push(n); looks.push(aiLookFor(n, oppShirt, "#111827")); }
  bool partner = T.partner[0] != 0;
  return Json::obj({{"career", Json::obj({{"t", t}, {"i", i}})}, {"kind", "career"}, {"format", doubles ? "doubles" : "singles"}, {"diff", m.diff},
    {"map", T.venue}, {"bestOf", m.bestOf ? m.bestOf : 1}, {"oppNames", names}, {"teamName", m.opp},
    {"partnerName", partner ? Json(T.partner) : Json::null()}, {"oppLooks", looks},
    {"partnerLook", partner ? aiLookFor(T.partner, shirt, shorts) : Json::null()}});
}

Json careerMatchEnd(Json& career, const Json& c, bool won) {
  if (!c.truthy()) return Json::null();
  int t = c["t"].toInt32(), i = c["i"].toInt32();
  const Tour& T = TOURS[t]; std::string k = key(t, i);
  Json out = Json::obj({{"next", Json::null()}, {"msg", ""}});
  if (won) {
    if (!career["done"].includes(Json(k))) career["done"].push(k);
    if (tourDone(career, t) && !career["trophies"].includes(Json(T.id))) {
      career["trophies"].push(T.id);
      bool more = t + 1 < int(TOURS.size());
      out.set("msg", std::string("\U0001F3C6 ") + T.name + " champion! Reward unlocked: " + T.reward.label +
                       (more ? std::string(" · Next tour: ") + TOURS[t + 1].name : std::string(" · You won the whole tour ladder!")));
    } else {
      int nx = tourNext(career, t);
      out.set("msg", std::string(T.matches[i].round) + " won" +
                       (nx >= 0 ? std::string(" · next: ") + T.matches[nx].round + " vs " + T.matches[nx].opp : std::string()));
    }
    int nx = tourNext(career, t);
    if (nx >= 0) out.set("next", Json::array({t, nx}));
    else if (t + 1 < int(TOURS.size())) out.set("next", Json::array({t + 1, 0}));
  } else {
    out.set("msg", "Knocked out in the " + lower(T.matches[i].round) + " · try again: the bracket waits for you");
  }
  return out;
}

}  // namespace pickle
