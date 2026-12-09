// Shows the mouse (you aim with it) and keeps it free; the match actor reads the keys from this controller.
#pragma once
#include "CoreMinimal.h"
#include "GameFramework/PlayerController.h"
#include "DinkPlayerController.generated.h"

UCLASS()
class ADinkPlayerController : public APlayerController
{
	GENERATED_BODY()
public:
	ADinkPlayerController();
	virtual void BeginPlay() override;
};
