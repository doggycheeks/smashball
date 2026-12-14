#include "DinkNet.h"

#include "IWebSocket.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "WebSocketsModule.h"

FString FDinkNet::ServerUrl()
{
	FString S;
	if (FParse::Value(FCommandLine::Get(), TEXT("dinkserver="), S)) return S;
	return TEXT("wss://pickleball-3d-server.onrender.com");
}

FString FDinkNet::NewCode()
{
	static const TCHAR* ABC = TEXT("ABCDEFGHJKLMNPQRSTUVWXYZ23456789");   // CODE_ABC: no O/0 or I/1 mix-ups
	FString C; for (int32 I = 0; I < 6; I++) C.AppendChar(ABC[FMath::RandRange(0, 31)]);
	return C;
}

FString FDinkNet::CleanCode(const FString& In)
{
	FString C; for (TCHAR Ch : In.ToUpper()) if ((Ch >= 'A' && Ch <= 'Z') || (Ch >= '0' && Ch <= '9')) C.AppendChar(Ch);
	return C;
}

void FDinkNet::Connect(const FString& RoomKey)
{
	Close();
	FModuleManager::LoadModuleChecked<FWebSocketsModule>(TEXT("WebSockets"));
	// (v = the game version the browser sends; the server only uses it for its logs)
	const FString Url = ServerUrl() + TEXT("/room?k=") + RoomKey + TEXT("&v=unreal");
	Ws = FWebSocketsModule::Get().CreateWebSocket(Url, FString());
	bOpen = false; bClosed = false; Problem.Empty(); LastMsg = FPlatformTime::Seconds();
	TWeakPtr<IWebSocket> Weak = Ws;
	Ws->OnMessage().AddLambda([this, Weak](const FString& M)
	{
		if (Weak.Pin() != Ws) return;
		FScopeLock L(&Lock); Inbox.Add(M);
	});
	Ws->OnConnectionError().AddLambda([this, Weak](const FString& Err)
	{
		if (Weak.Pin() != Ws) return;
		FScopeLock L(&Lock); bClosed = true; Problem = TEXT("Can't reach the match server (") + Err + TEXT(")");
	});
	Ws->OnClosed().AddLambda([this, Weak](int32 Code, const FString& Why, bool)
	{
		if (Weak.Pin() != Ws) return;
		FScopeLock L(&Lock); bClosed = true; Problem = FString::Printf(TEXT("%d %s"), Code, *Why);
	});
	Ws->Connect();
}

void FDinkNet::Close()
{
	if (Ws) { TSharedPtr<IWebSocket> W = Ws; Ws.Reset(); W->OnMessage().Clear(); W->OnClosed().Clear(); W->OnConnectionError().Clear(); if (W->IsConnected()) W->Close(); }
	bOpen = false;
	FScopeLock L(&Lock); Inbox.Reset();
}

bool FDinkNet::IsConnected() const { return Ws.IsValid() && Ws->IsConnected(); }

void FDinkNet::Send(const FString& Json) { if (Ws && Ws->IsConnected()) Ws->Send(Json); }

bool FDinkNet::Poll(TArray<FString>& Out)
{
	TArray<FString> In; bool bGone;
	{ FScopeLock L(&Lock); In = MoveTemp(Inbox); Inbox.Reset(); bGone = bClosed; }
	for (FString& M : In)
	{
		LastMsg = FPlatformTime::Seconds();
		if (M.StartsWith(TEXT("{\"_srv\"")))
		{
			if (M.Contains(TEXT("\"open\""))) bOpen = true;
			else if (M.Contains(TEXT("\"left\""))) { bOpen = false; Problem = TEXT("left"); }
			continue;   // wait / hello notes
		}
		Out.Add(MoveTemp(M));
	}
	return Ws.IsValid() && !bGone;
}
