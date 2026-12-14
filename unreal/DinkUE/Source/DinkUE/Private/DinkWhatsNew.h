// The Unreal app's own update log (like the browser game's src/ui/whatsnew.js WHATS_NEW, which stays the website's):
// shown once when a player first opens a new version (seenVersion in DinkSettings.txt), and any time from the version
// label at the bottom of the lobby or the home screen's What's new card. Newest first; keep each line short and written
// for players. When you ship an Unreal update: bump ProjectVersion in Config/DefaultGame.ini and VersionInfo in
// Config/DefaultEngine.ini (the Mac app's version; package.sh checks they match) and add an entry at the top.
#pragma once
#include "CoreMinimal.h"

struct FDinkNews { const TCHAR* Ver; const TCHAR* Title; TArray<const TCHAR*> Lines; };

inline const TArray<FDinkNews>& DinkNews()
{
	static const TArray<FDinkNews> N = {
		{TEXT("0.9.0"), TEXT("The Unreal preview"), {
			TEXT("DINK! Pickleball in Unreal Engine 5: the same rules, ball physics and computer players as the website."),
			TEXT("All six venues and the real athletes, with Customize, the Shop, coins and daily deals."),
			TEXT("Quick match, Career, Practice, the tutorial, game modes, 2 players on one computer and online matches with a friend's code."),
			TEXT("Graphics: High, Medium and Low (Settings), with an automatic resolution that keeps matches smooth."),
			TEXT("New FPS meter (Settings -> Show FPS)."),
			TEXT("Softer shading where the stands, walls, seats and props meet the ground, like the website's maps."),
			TEXT("Wimbledon's lawn shows its mowing stripes and worn patches.")}},
	};
	return N;
}

// is version a newer than b ("0.9.1" vs "0.9.0")
inline bool DinkVersionNewer(const FString& A, const FString& B)
{
	TArray<FString> PA, PB; A.ParseIntoArray(PA, TEXT(".")); B.ParseIntoArray(PB, TEXT("."));
	for (int32 I = 0; I < 3; I++)
	{
		const int32 X = PA.IsValidIndex(I) ? FCString::Atoi(*PA[I]) : 0, Y = PB.IsValidIndex(I) ? FCString::Atoi(*PB[I]) : 0;
		if (X != Y) return X > Y;
	}
	return false;
}
