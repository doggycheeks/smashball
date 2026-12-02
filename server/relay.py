#!/usr/bin/env python3
"""Pickleball 3D match relay (runs on Render as a free web service, see render.yaml).

The game is host-authoritative: one player's browser runs the match, the other sends its inputs. This server only
carries the messages between the two players of a match - it doesn't simulate anything and keeps no data.

  ws(s)://<host>/room?k=<room key>&v=<game version>
      Both players of a pairing connect with the same key (quick match: the two lobby ids; friend game: 'c' + code).
      When the second one arrives both get {"_srv":"open"}; from then on every message is passed to the other one.
      When one leaves, the other gets {"_srv":"left"}. A room holds two players at most.
  ws(s)://<host>/lobby?k=<code>[&host=1]                                                        (v2.2, 2v2 lobbies)
      Up to 4 players. The one with host=1 creates the lobby (a code already hosted -> closed 4005; joining a code
      nobody hosts -> closed 4006). Each player gets {"_srv":"hello","id":n}; the host gets {"_srv":"join","id":n} /
      {"_srv":"leave","id":n}; if the host leaves everyone gets {"_srv":"left"}. A star: what a guest sends goes to
      the host only, prefixed "<id>|"; what the host sends goes to every guest unchanged.
      (v2.8) A code starting with 'w' is a spectate room: the player in the match hosts it, up to 12 spectators join.
  GET /health  ->  ok   (Render's health check; the game also calls it to wake a sleeping free instance early)

Run locally:  pip install -r server/requirements.txt && python3 server/relay.py   (PORT env var, default 8787)
"""
import asyncio, http, json, os, re, time
from urllib.parse import urlparse, parse_qs
from websockets.asyncio.server import serve, broadcast

ROOMS = {}                 # key -> set of connections
MAX_ROOMS = 3000           # (a free instance is small: refuse new rooms past this)
MAX_MSG = 64 * 1024        # bytes per message (game messages are < 2 KB)
RATE = 240                 # messages per second per player (the game sends ~35)
WAIT_ALONE = 90            # seconds a player may wait alone in a room
KEY_RE = re.compile(r'^[A-Za-z0-9_-]{4,120}$')
OPEN, LEFT, WAIT = json.dumps({'_srv': 'open'}), json.dumps({'_srv': 'left'}), json.dumps({'_srv': 'wait'})
STARTED = time.time()


def health(connection, request):
    path = urlparse(request.path).path
    if path in ('/health', '/'):
        resp = connection.respond(http.HTTPStatus.OK, 'ok\n')
        resp.headers['Access-Control-Allow-Origin'] = '*'
        resp.headers['Cache-Control'] = 'no-store'
        return resp
    if path not in ('/room', '/lobby'):
        return connection.respond(http.HTTPStatus.NOT_FOUND, 'not found\n')
    return None   # -> the WebSocket handshake


LOBBIES = {}               # code -> {'host': ws, 'guests': {id: ws}, 'next': n}
LOBBY_MAX = 4
WATCH_MAX = 13            # (v2.8) a 'w...' code is a spectate room: the player + up to 12 spectators


async def lobby(ws, q):
    code = (q.get('k') or [''])[0]
    if not KEY_RE.match(code):
        await ws.close(4001, 'bad code'); return
    host = (q.get('host') or [''])[0] == '1'
    L = LOBBIES.get(code)
    if host:
        if L is not None:
            await ws.close(4005, 'code taken'); return
        if len(LOBBIES) >= MAX_ROOMS:
            await ws.close(4003, 'server busy'); return
        L = LOBBIES[code] = {'host': ws, 'guests': {}, 'next': 1}
        me = 0
    else:
        if L is None:
            await ws.close(4006, 'no lobby'); return
        if 1 + len(L['guests']) >= (WATCH_MAX if code.startswith('w') else LOBBY_MAX):
            await ws.close(4002, 'lobby full'); return
        me = L['next']; L['next'] += 1
        L['guests'][me] = ws
    try:
        await ws.send(json.dumps({'_srv': 'hello', 'id': me}))
        if me:
            broadcast([L['host']], json.dumps({'_srv': 'join', 'id': me}))
        t0, n = time.monotonic(), 0
        async for msg in ws:
            now = time.monotonic()
            if now - t0 >= 1:
                t0, n = now, 0
            n += 1
            if n > RATE * 2:
                continue
            if me == 0:
                broadcast(list(L['guests'].values()), msg)            # host -> everyone
            else:
                broadcast([L['host']], '%d|%s' % (me, msg if isinstance(msg, str) else msg.decode('utf-8', 'replace')))
    finally:
        if me == 0:
            broadcast(list(L['guests'].values()), LEFT)
            if LOBBIES.get(code) is L:
                del LOBBIES[code]
            for g in list(L['guests'].values()):
                await g.close(4007, 'host left')
        else:
            L['guests'].pop(me, None)
            if LOBBIES.get(code) is L:
                broadcast([L['host']], json.dumps({'_srv': 'leave', 'id': me}))


async def handler(ws):
    path = urlparse(ws.request.path)
    if path.path == '/lobby':
        return await lobby(ws, parse_qs(path.query))
    return await room(ws)


async def room(ws):
    q = parse_qs(urlparse(ws.request.path).query)
    key = (q.get('k') or [''])[0]
    if not KEY_RE.match(key):
        await ws.close(4001, 'bad room key'); return
    members = ROOMS.get(key)
    if members is None:
        if len(ROOMS) >= MAX_ROOMS:
            await ws.close(4003, 'server busy'); return
        members = ROOMS[key] = set()
    if len(members) >= 2:
        await ws.close(4002, 'room full'); return
    members.add(ws)
    try:
        if len(members) == 2:
            broadcast(members, OPEN)
        else:
            await ws.send(WAIT)
        t0, n, joined = time.monotonic(), 0, time.monotonic()
        async def alone_timeout():
            await asyncio.sleep(WAIT_ALONE)
            if len(members) < 2:
                await ws.close(4004, 'nobody joined')
        waiter = asyncio.create_task(alone_timeout()) if len(members) < 2 else None
        async for msg in ws:
            now = time.monotonic()
            if now - t0 >= 1:
                t0, n = now, 0
            n += 1
            if n > RATE:
                continue                      # flood: drop (the game never sends this fast)
            others = [c for c in members if c is not ws]
            if others:
                broadcast(others, msg)        # (no await: a slow receiver never stalls the sender)
        if waiter:
            waiter.cancel()
    finally:
        members.discard(ws)
        if members:
            broadcast(members, LEFT)
        elif ROOMS.get(key) is members:
            del ROOMS[key]


async def main():
    port = int(os.environ.get('PORT', '8787'))
    async with serve(handler, '0.0.0.0', port, process_request=health, max_size=MAX_MSG, ping_interval=20, ping_timeout=20,
                     compression=None) as server:
        print('relay listening on', port, flush=True)
        await server.serve_forever()


if __name__ == '__main__':
    asyncio.run(main())
