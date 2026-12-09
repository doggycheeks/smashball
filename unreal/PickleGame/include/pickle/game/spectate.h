// PickleGame: port of src/spectate.js (friends, presence, spectating) and src/specwalk.js (spectators on foot).
//
// Friends: every account is everybody's friend. Every open game joins the Supabase Realtime presence channel
// 'pb3d-online' and says what it is doing ({id, anon, n, v, st, q, d, wk, av, ab, t}); `Friends` turns the channel's
// presence state into who is online, the online counts, the friends list and a friend's profile card.
//
// Spectating: a signed-in player in a match hosts a 'w...' watch room on the match server (`Spectating::watch*`),
// streams 'wstart' / snapshots / events to whoever joins, and a spectator (`Spectating::spec*`) plays them back like an
// online guest. Spectators walk round the court in first person (`walk*`); everybody sees the others' bodies (the
// registry `people` + `bodies`, kept in step over the watch room and the match's own link).
//
// The Unreal side owns the sockets, timers and the screen: it passes what arrives in and acts on `SpecOut` (texts to
// send, sockets to open / close, timers to start, the match to start, the loading screen, toasts...). Sockets are
// numbered (`gen`): a message or close from an older socket is ignored, like the browser's `Watch.ws !== ws` checks.
// Engine-free C++17.
//
// Deviations: the browser makes its random ids with Math.random().toString(36) (digits depend on the JS engine's
// number printing); here they are drawn one base-36 character per random number (`specRandId`), same lengths. The
// friends list sorts names with the browser's locale collation (ICU): exact for ASCII names (punctuation first);
// emoji and the Latin-1 / Latin Extended-A letters follow ICU's rules (emoji among the symbols, an accent only
// breaks ties, ß = ss...); other scripts sort after the Latin letters by code point.
#pragma once
#include <functional>
#include <map>
#include <optional>
#include <set>
#include <string>
#include <vector>
#include "pickle/game/json.h"
#include "pickle/physics.h"

namespace pickle {

constexpr double WATCH_HZ = 20;
constexpr double SPEC_EYE = 1.66, SPEC_WALK = 2.2, SPEC_RUN = 4.0, SPEC_SEND = 1.0 / 7, SPEC_STALE = 3.5, SPEC_PAD = 0.38;

std::string specRandId(int n, const std::function<double()>& random);   // n characters of 0-9a-z
int localeCompareLower(const std::string& a, const std::string& b);    // String(a).toLowerCase().localeCompare(String(b).toLowerCase())
double jsFixed2(double x);                                               // +x.toFixed(2)
std::string encodeURIComponent(const std::string& s);

// ---------------------------------------------------------------- presence
struct Presence { std::string st, d; Json q, wk; };   // (q / wk: null = none)
struct PresenceCtx {          // myPresence()'s inputs
  bool inMatch = false;       // app === 'game' || app === 'loading'
  std::string mode;           // Game.mode
  std::string specWho;        // Spec.who ('' = none)
  std::string matchDesc;      // matchDesc()
  Json watchKey;              // Watch.key (null = none)
  std::string queue;          // Friends.queue ('' = none)
  bool lobbyOn = false, lobbyAuto = false;
};
Presence myPresence(const PresenceCtx& c);
struct MatchDescCtx { std::string mode, kind; Json cfg; int players = 2; bool lobby = false; std::string peerName; };   // Game / Sim.cfg / Net.peerName
std::string matchDesc(const MatchDescCtx& c);
// what friendsTrack() puts in presence (anon: signed out; id = the account id or Friends.anonId; cloudName: '' = none)
Json presencePayload(bool anon, const std::string& id, const std::string& cloudName, const Json& S, const std::string& version, const Presence& p, double nowMs);

struct OnlineSummary { int n = 0, playing = 0, watching = 0; std::vector<std::pair<std::string, int>> q; };
struct FriendStatus { std::string cls, text; };
struct CanWatch { bool ok = false; std::string why; };
FriendStatus friendStatus(const Json& f);
CanWatch canWatch(const Json& f, const std::string& version);
std::string friendRank(const Json& f, bool two = false);

struct FriendsView { bool refreshShown = false; std::string note, list; };   // renderFriends (#frNote / #frList HTML)

struct Friends {
  std::string anonId;          // 'anon-' + 10 characters (friendsAnonId)
  bool chOn = false;           // joined the presence channel
  std::string key;             // the presence key (account id or anonId)
  Json online = Json::object();   // id -> the meta kept for it
  Json list;                   // the friends list (undefined / null = not loaded yet)
  bool loading = false;
  std::string err, msg, queue;   // (queue: '' | casual | ranked | ranked2)

  void sync(const Json& presenceState);   // friendsSync: presenceState() = key -> [meta, ...]
  Json allOnline() const;                 // everyone else online
  Json onlineList() const;                // ...with an account
  OnlineSummary summary(const Presence& mine) const;
  std::string onlineText(bool longText, const Presence& mine) const;
  void loaded(const Json& rows, const std::string& myId);   // friendsLoad's query result (profiles rows)
  void loadFailed(const std::string& message) { err = "Could not load your friends: " + message; loading = false; }
  Json all() const;                       // friendsAll: the accounts + anyone online not listed yet, sorted
  FriendsView view(bool online, bool signedIn, const std::string& version, const Presence& mine) const;
  // the profile card (#frCardBody); rankIcon(id, size) draws the badge (src/ui/rankicons.js)
  std::string cardHtml(const Json& f, const std::string& version, const std::function<std::string(const std::string&, int)>& rankIcon) const;
};
std::string friendsAnonId(const std::function<double()>& random);

// ---------------------------------------------------------------- spectating
struct SpecCtx {               // the game around it (the caller keeps it current; applies SpecOut's netWatch / netClear / quit)
  std::string app = "menu";    // 'menu' | 'loading' | 'game'
  std::string mode;            // Game.mode
  std::string netRole;         // Net.role ('' = none)
  bool netMulti = false;       // Net.multi (a lobby)
  bool paused = false, replay = false;   // Game.paused, Replay.on
  bool signedIn = true;        // Cloud.user
  std::string cloudName;       // cloudName() ('' = none)
  Json S;                      // the settings (lookOf(S) for the spectator's body)
  double now = 0;              // performance.now() (ms)
};
struct WatchMatch { Json cfg, looks, names, pnames; int idx = 0; };   // watchSendStart: Sim.cfg, players' lookOf(look), Game.names / pnames, localSides()[0]

struct SpecOut {
  std::vector<std::string> watchSend;    // texts for the watch room socket (the watched player's)
  std::vector<std::string> specSend;     // texts for the spectator's socket
  std::vector<Json> net;                 // netSend('ctrl', m) to the match's other players
  int track = 0;                         // friendsTrack() calls
  std::optional<std::string> openWatch, openSpec;   // open a socket (URL); its gen = watchGen / specGen after the call
  int closeWatch = 0, closeSpec = 0;     // close that socket (gen)
  bool watchRetry = false;               // start the 15 s retry timer -> watchRetry()
  bool giveUp = false;                   // start the 20 s timer -> specGiveUp(specGen)
  std::vector<std::pair<std::string, std::string>> toasts;   // showMsg(title, sub, 'info')
  std::vector<Json> start;               // startMatch('watch', {cfg:w.cfg, watch:w}); call specLoaded() when it's done
  std::vector<Json> snaps, events;       // netGuestSnapshot(m); Sim.events.push(e)
  bool netWatch = false;                 // Net = {role:'watch', via:'server', snaps:[], hostT:0, hostRecv:0, clock:null, jit:0, rtt:0.12, ts:1}
  bool netClose = false;                 // netClose() (spectate() while Net.role is set)
  bool netClear = false;                 // Net.role = null, snaps = [], via = null
  bool closeCard = false, friendsMsgClear = false;   // #frCard off; Friends.msg = ''
  std::vector<Json> loading;             // in order: ['show', text] = showLoading(true, text) | [p, text] = setLoading | ['hide'] = showLoading(false)
  bool quit = false;                     // quitToMenu(true) (then reset(true), like the browser's)
  std::optional<std::string> ended;      // Friends.msg = ended; showScreen('sFriends')
  std::optional<std::string> hint;       // hudHint(html, 3)
  bool pointerLock = false, pointerUnlock = false;
};

struct SpecPerson { Json sid; double x = 0, z = 0, yaw = 0; std::string n = "Spectator"; Json look = Json::null(); std::string src; double t = 0; };
struct SpecBody { Json sid; double x = 0, z = 0, yaw = 0, vx = 0, vz = 0; std::string name; Json look; };   // (vx / vz: in the rig's own frame)
struct FpCam { double x, y, z, pitch, yaw, fov; };
struct SpecBorder { double x, z; };
SpecBorder specBorderDims();                                  // {HW + 2.1, HL + 4.6} (the live court)
std::vector<std::pair<double, double>> specBorderPosts();    // the rope's posts, ~2.4 m apart round the rectangle

struct Spectating {
  using Rand = std::function<double()>;
  // ---- the watched player (Watch)
  int watchGen = 0; bool watchOn = false, watchOpen = false;   // a socket exists / it is open (readyState 1)
  Json key = Json::null();                // the room code, once the server said hello
  std::string pendingKey;                 // the code being opened
  std::vector<Json> viewers;              // (a Set)
  std::map<long long, std::string> names; // viewer id -> name
  std::map<long long, Json> sids;         // viewer id -> its spectator id (Watch.sids)
  int matchId = 0; double lastSnap = 0; bool retryArmed = false;

  void watchHostStart(const SpecCtx& c, const WatchMatch& m, const Rand& random, SpecOut& o);   // startMatch
  void watchOpenRoom(const SpecCtx& c, const Rand& random, SpecOut& o);
  void watchSocketOpen(int gen) { if (gen == watchGen && watchOn) watchOpen = true; }
  void watchRecv(int gen, const std::string& raw, const SpecCtx& c, const WatchMatch& m, SpecOut& o);
  void watchClosed(int gen, const SpecCtx& c, SpecOut& o);
  void watchRetry(const SpecCtx& c, const Rand& random, SpecOut& o);   // the 15 s timer
  void watchHostStop(SpecOut& o);
  void watchSend(const Json& msg, SpecOut& o) const;
  std::pair<bool, std::string> watchBadge(const SpecCtx& c) const;   // #watchers: shown, text
  void watchSendStart(const SpecCtx& c, const WatchMatch& m, SpecOut& o);
  // every frame: a snapshot every 1 / WATCH_HZ s while somebody watches (snapshot() = netSnapshotObj(), ts = watchSnapTs)
  void watchTick(const SpecCtx& c, const std::function<Json()>& snapshot, double ts, SpecOut& o);
  void watchEvents(const std::vector<Json>& events, SpecOut& o) const;
  static double watchSnapTs(const std::string& mode, double netTs, bool paused, double slowmo, double focus);

  // ---- the spectator (Spec)
  int specGen = 0; bool specOn = false, specOpen = false;
  Json specKey = Json::null(); Json who = Json::null(); Json specMatchId = Json::null(); Json pending; bool loadingMatch = false, giveUpLive = false;

  void spectate(const Json& f, const std::string& version, SpecCtx& c, SpecOut& o);   // (c.netRole follows: the caller applies o)
  void specSocketOpen(int gen) { if (gen == specGen && specOn) specOpen = true; }
  void specRecv(int gen, const std::string& text, SpecCtx& c, const Rand& random, SpecOut& o);
  void specClosed(int gen, int code, SpecCtx& c, SpecOut& o);
  void specGiveUp(int gen, SpecCtx& c, SpecOut& o);   // the 20 s timer of socket gen
  void specLoaded(SpecOut& o);   // startMatch('watch') finished
  void spectateStop(SpecCtx& c, SpecOut& o);
  void spectateEnded(const std::string& msg, SpecCtx& c, SpecOut& o);   // (quitting sets c.app = 'menu')

  // ---- on foot (SPW)
  bool on = false, fp = true, dragging = false;
  std::string sid;               // this spectator's id ('s' + 8)
  double x = 0, z = 0, yaw = 0, pitch = -0.12, vx = 0, vz = 0, lastSend = 0, lastPub = 0, lastLooks = 0;
  bool border = false;           // the rope is shown
  std::vector<SpecPerson> people;   // (a Map: insertion order)
  std::vector<SpecBody> bodies;
  std::map<std::string, std::pair<std::string, Json>> looks;   // sid -> {n, look} (kept across rematches)

  const std::string& specSid(const Rand& random);
  void walkStart(const std::vector<Box>& boxes, const Rand& random);
  void walkStop();   // (the caller frees the pointer lock)
  void collide(const std::vector<Box>& boxes);
  void walkStep(double dt, const std::set<std::string>& keys, const SpecCtx& c, const std::vector<Box>& boxes);
  std::optional<FpCam> walkCamera(double dt, const std::set<std::string>& keys, const SpecCtx& c, const std::vector<Box>& boxes);
  void mouseDown(const SpecCtx& c, bool locked, SpecOut& o);
  void mouseUp() { dragging = false; }
  void mouseMove(double dx, double dy, bool locked, const SpecCtx& c);
  void keyV(bool repeat, bool locked, const SpecCtx& c, SpecOut& o);

  SpecPerson* person(const Json& sid, const Json& o, const std::string& src, double now);
  Json list(const std::string& only = "") const;
  void applyList(const Json& l, const std::string& src, double now);
  void fromViewer(long long from, const Json& m, const SpecCtx& c, SpecOut& o);
  void viewerLeft(const Json& from);
  void sendLooks(const SpecCtx& c, SpecOut& o) const;
  void net(const Json& m, const SpecCtx& c, SpecOut& o);   // 'specs' / 'speclook' from the match's other players
  void fromHost(const Json& m, double now);                // 'wspec' / 'wlook' on the spectator's socket
  void tick(double dt, const SpecCtx& c, SpecOut& o);       // every frame in a match
  void bodiesStep(double dt);
  void reset(bool all);
};

}  // namespace pickle
