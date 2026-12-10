// DINK! Pickleball (Unreal) - Milestone 1. The game mode: no pawn (the match actor owns the camera), spawns the match.
#pragma once
#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "DinkGameMode.generated.h"

UCLASS()
class ADinkGameMode : public AGameModeBase
{
	GENERATED_BODY()
public:
	ADinkGameMode();
	virtual void StartPlay() override;
};
