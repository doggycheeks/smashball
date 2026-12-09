#include "DinkGameMode.h"
#include "DinkHUD.h"
#include "DinkMatch.h"
#include "DinkPlayerController.h"
#include "Engine/World.h"

ADinkGameMode::ADinkGameMode()
{
	DefaultPawnClass = nullptr;
	HUDClass = ADinkHUD::StaticClass();
	PlayerControllerClass = ADinkPlayerController::StaticClass();
}

void ADinkGameMode::StartPlay()
{
	Super::StartPlay();
	FActorSpawnParameters P; P.Name = TEXT("DinkMatch");
	ADinkMatch* M = GetWorld()->SpawnActor<ADinkMatch>(ADinkMatch::StaticClass(), FTransform::Identity, P);
	if (APlayerController* PC = GetWorld()->GetFirstPlayerController()) PC->SetViewTarget(M);
}
