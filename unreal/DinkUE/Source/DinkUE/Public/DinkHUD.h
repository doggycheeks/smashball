// The menus and the match HUD, drawn with the Canvas in the browser game's lobby style (DinkUI.h): the top bar (logo,
// tabs, coins, profile card), the lobby (cards, your athlete on the stage, PLAY), Play, Quick match, Settings, the
// tabs not built yet, the results card, and in a match the scoreboard, callouts and the charge / serve bar.
// Every button registers where it was drawn; DinkMatch asks ButtonAt on a click.
#pragma once
#include "CoreMinimal.h"
#include "GameFramework/HUD.h"
#include "DinkHUD.generated.h"

class ADinkMatch;

UCLASS()
class ADinkHUD : public AHUD
{
	GENERATED_BODY()
public:
	virtual void DrawHUD() override;
	int32 ButtonAt(const FVector2D& P) const;   // the DinkAct under a screen point (DinkAct::None if no button)
private:
	TWeakObjectPtr<ADinkMatch> MatchActor;
	struct FButton { FBox2D R; int32 Act; };
	TArray<FButton> Buttons;
	FVector2D Mouse = FVector2D(-1, -1);
	float K = 1, SW = 0, SH = 0, Time = 0;
	bool Button(float X, float Y, float W, float H, int32 Act);   // registers it; true if the mouse is over it
	void TopBar(ADinkMatch* M);
	void Home(ADinkMatch* M);
	void PlayScreen(ADinkMatch* M);
	void Quick(ADinkMatch* M);
	void Settings(ADinkMatch* M);
	void NewsOverlay(ADinkMatch* M);   // What's new (index.html #whatsNew): the Unreal app's update log, newest first
	void FpsMeter(ADinkMatch* M);      // Settings -> Show FPS (perf.js #fpsMeter): bottom right, every screen
	void Customize(class ADinkMatch* M);
	void Modes(class ADinkMatch* M);
	void CareerScreen(class ADinkMatch* M);
	void PracticeScreen(class ADinkMatch* M);
	void StatsScreen(class ADinkMatch* M);
	void MultiScreen(class ADinkMatch* M);
	void LocalScreen(class ADinkMatch* M);   // index.html #sLocal: local 2 players
	void ShopScreen(class ADinkMatch* M);    // src/ui/shop.js #sShop: today's deals, the catalogue, Buy -> Confirm -> Equip
	int32 ViewSlot = 0;   // whose half this HUD draws (0 = you / P1, 1 = P2 in split-screen local 2 players)
	void RankedScreen(class ADinkMatch* M);
	void Stage(class ADinkMatch* M);
	void Soon(ADinkMatch* M);
	void Results(ADinkMatch* M);
	void InMatch(ADinkMatch* M);
	void IntroCard(ADinkMatch* M);   // index.html #intro: the walkout intro's player card
	void TutPanel(ADinkMatch* M);
	void ReplayHud(ADinkMatch* M);   // replay.js: the REPLAY tag + the bar (how the point ended, speed, progress)   // the tutorial / practice panel (index.html #tutPanel)
	float Chip(float X, float Y, const FString& Label, int32 Act, bool bOn, float Px);   // a small button; returns its width
	float PageHead(const FString& Title, int32 BackAct, float YOff = 0);   // Back chip + page title + its underline; returns the y below
	// a page taller than the window (Customize, Shop) scrolls like the website's: wheel / trackpad. ScrollPage = how far
	// (reset when the page or its tab changes), ScrollEnd = where the content ended (the limit + the "more below" hint)
	float ScrollPage(ADinkMatch* M, int32 Key);
	void ScrollEnd(ADinkMatch* M, float Bottom, float X, float W);
	int32 ScrollFor = -1;
	// a segmented picker; returns its height. Locked: items drawn with a padlock (try-on only), Try: the item being tried on,
	// Compact: smaller buttons (Customize tabs with many rows)
	float Seg(float X, float Y, const TArray<FString>& Items, int32 On, int32 Act0, float MaxW = 1e9f, const TArray<bool>* Locked = nullptr, int32 Try = -1, bool bCompact = false);
	void Section(const FString& Label, float X, float Y);
	void BigButton(float X, float Y, float W, float H, const FString& Label, int32 Act, float Px);
};
