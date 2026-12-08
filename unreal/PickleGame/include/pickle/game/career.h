// PickleGame: src/ui/career.js (the logic, not the screen) - the five tours, progress, rewards, the match setup.
// Progress lives in S.career: done = ['tour:match', ...] won, trophies = tour ids won.
#pragma once
#include <string>
#include <vector>

#include "pickle/game/json.h"

namespace pickle {

struct CareerMatch {
  const char* round; const char* opp; const char* diff;
  int bestOf = 0;                         // 0 = one game
  const char* format = "";                // '' = singles, 'doubles'
  std::vector<std::string> opps = {};     // doubles: the two opponents' names (opp is the team's name)
};
struct CareerReward { const char* label; const char* key; const char* color; };   // key: paddle | cloth | both
struct Tour {
  const char* id; const char* name; const char* venue; const char* blurb;
  const char* partner;                    // doubles tours: your computer partner ('' = none)
  CareerReward reward;
  std::vector<CareerMatch> matches;
};
extern const std::vector<Tour> TOURS;
extern const std::vector<std::string> CAREER_SHIRTS;

bool careerWon(const Json& career, int t, int i);
bool tourDone(const Json& career, int t);
bool tourOpen(const Json& career, int t);
int tourNext(const Json& career, int t);                      // first match not won yet, -1 = all won
std::vector<std::string> careerColors(const Json& career, const std::string& key);   // reward colours unlocked for 'paddle' / 'cloth'
// The match setup (the options startMatch gets). shirt / shorts: the player's (for the partner's look).
Json careerOpts(int t, int i, const std::string& shirt, const std::string& shorts);
// A career match ended. c = the match's {t, i} (null = not a career match -> returns null). Records the win and the
// trophy in career; returns {next: [t, i] | null, msg}. The caller saves.
Json careerMatchEnd(Json& career, const Json& c, bool won);

}  // namespace pickle
