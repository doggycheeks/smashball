// Score, messages, the charge / serve bar, the title and result screens (Canvas drawing, no UI assets).
// Text is drawn with the engine's Roboto through Slate's font cache at the real pixel size (crisp at any window size;
// the old scaled bitmap fonts were blurry). The menu sits on a solid panel on the left so the court stays visible on
// the right, and its buttons can be clicked (ButtonAt) as well as used with their keys.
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
	float Text(const FString& S, float X, float Y, float Px, FLinearColor Col, int32 Align = 0, bool bBold = false, bool bShadow = true);
	FVector2D Measure(const FString& S, float Px, bool bBold) const;
	void Box(float X, float Y, float W, float H, FLinearColor Col);
	bool Button(float X, float Y, float W, float H, int32 Act);   // registers it; true if the mouse is over it
	void DrawMenu(ADinkMatch* M, float SW, float SH, float K);
};
