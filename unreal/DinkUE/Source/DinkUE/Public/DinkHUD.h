// Score, messages, the charge / serve bar, the title and result screens (Canvas drawing, no UI assets).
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
private:
	TWeakObjectPtr<ADinkMatch> MatchActor;
	void Text(const FString& S, float X, float Y, float Scale, FLinearColor Col, bool Center = false, bool Big = false);
	void Box(float X, float Y, float W, float H, FLinearColor Col);
};
