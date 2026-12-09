// PickleGame: the online match protocol (src/net.js + main.js guestFrame / guestSwing). The messages are the browser
// game's own JSON, so an Unreal build can play with (and be watched by) browser players through the same match
// server: the host sends snapshots ('st', 15-60 Hz) and filtered events ('ev'), a guest sends its position / aim ('in')
// and swings ('sw', stamped with the host time it was looking at), signature arms and emotes.
// The transport (WebSocket to the match server, WebRTC, Supabase broadcasts) is the Unreal side's job.
#pragma once
#include <deque>
#include <optional>
#include <string>
#include <vector>

#include "pickle/game/json.h"
#include "pickle/sim.h"

namespace pickle {

double r3(double v);                          // Math.round(v * 1000) / 1000
Json swingToNet(const std::optional<Swing>& sw);
std::optional<Swing> swingFromNet(const Json& o);
Json diveToNet(const std::optional<Dive>& dv);
std::optional<Dive> diveFromNet(const Json& o);

// ---- host
// the state message (also what spectators get, and what a replay records). slowmo = the host's time scale (FX.slowmo: the finale's slow motion; 1 = none)
Json snapshotObj(double slowmo = 1);
// the events other machines need (hit info cut down). events: the browser-shaped events of the frame (eventJson on
// each tick's Sim.events, right after the tick: a hit's info is the contact at that moment)
Json evFilter(const std::vector<Json>& events);
// a guest's message to the host: 'in' (move / aim / position / lag), 'arm', 'emote', 'sw' (a swing, replayed from its
// stamp by PickleCore's remoteSwing). idx = that guest's player. waiting: a player is still loading (no swings).
void hostInput(const Json& m, int idx, bool waiting = false);

// ---- guest
struct NetLink {
  std::string via = "p2p";            // p2p | relay (Supabase) | server (the match server)
  double rtt = 0.1;                   // s, smoothed from pings
  double hostT = 0, hostRecv = 0;     // the last snapshot's host time / when it arrived (ms, this machine's clock)
  double ts = 1, jit = 0;             // the host's time scale (slow motion); how unevenly snapshots arrive (s)
  std::optional<double> clock; double clockAt = 0;   // the steady host clock (netHostNow)
  std::deque<Json> snaps;             // the last 60 snapshots
  int gen = 0;                        // the host's Sim.gen this guest last adopted (a new serve = re-placed)
  std::optional<int> myIdx;           // this guest's player (1v1: 1)
};
double netInterp(const NetLink& N);   // how far behind the host the guest draws (s)
int netEvery(const NetLink& N);       // 120 Hz ticks between state messages
void guestSnapshot(NetLink& N, const Json& m, double nowMs);
double hostNow(NetLink& N, double nowMs);
// the swing message for a press (guestSwing): stamped with the host time on screen
Json guestSwingMsg(NetLink& N, double nowMs, const Mods& mods);

// one drawn frame of a guest / spectator (guestFrame): everybody else from the snapshots (Hermite ball, interpolated
// players, the newest match state), this guest's own player predicted at 120 Hz from its inputs. Returns the 'in'
// messages to send (empty for a spectator) and the time to draw at. acc / tickCount: the guest's tick accumulator.
struct GuestFrame { bool drawn = false; double rt = 0; std::vector<Json> send; double tickStart = 0, span = 0; };
GuestFrame guestFrame(NetLink& N, double nowMs, double dt, bool watching, double& acc, long& tickCount);

}  // namespace pickle
