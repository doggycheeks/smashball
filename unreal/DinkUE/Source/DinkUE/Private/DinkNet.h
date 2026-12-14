// The online link (src/net.js netServerTry): one WebSocket to the browser game's match server (server/relay.py), room
// 'c' + a friend code. The server passes every message to the other player in the room - a browser or this app - so
// both speak the browser game's JSON messages (PickleGame netproto). {"_srv": "open" | "wait" | "left"} come from the
// server itself.
#pragma once
#include "CoreMinimal.h"

class IWebSocket;

class FDinkNet
{
public:
	static FString ServerUrl();                     // GAME_SERVER (src/net.js); -dinkserver=ws://... overrides it (tests)
	static FString NewCode();                       // netNewCode: 6 of CODE_ABC
	static FString CleanCode(const FString& C);     // netCleanCode

	void Connect(const FString& RoomKey);           // (re)joins the room
	void Close();
	void Send(const FString& Json);
	bool Poll(TArray<FString>& Out);                // the messages that arrived (game thread); false once the socket is gone
	bool IsOpen() const { return bOpen; }           // both players are in the room
	bool IsConnected() const;
	FString Problem;                                // why the socket closed (code + reason), '' while fine
	double LastMsg = 0;                             // FPlatformTime::Seconds() of the last message

private:
	TSharedPtr<IWebSocket> Ws;
	FCriticalSection Lock;
	TArray<FString> Inbox;
	bool bOpen = false, bClosed = false;
};
