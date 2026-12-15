// The real athlete in Unreal: the imported athlete.glb (Tools/import_athlete.py) posed every frame by the C++ port of
// the browser game's AthleteRig (Rig/AthleteRig.*, checked against the JavaScript by Tools/rigtest), with the look's
// outfit, colours and paddle. The body is a UPoseableMeshComponent; the clothes / hair / shoes follow it
// (SetLeaderPoseComponent). Not done yet (Unreal ROADMAP "later"): body-type morphs, hats flattening the hair,
// cosmetics.glb pieces, the bottoms / shoes from bottoms.glb / shoes.glb, paddle patterns and finishes.
#pragma once
#include "CoreMinimal.h"
#include <memory>
#include "pickle/swing.h"
#include "Rig/AthleteRig.h"
#include "DinkLook.h"
#include "pickle/game/json.h"

struct FDinkJsonRef { const pickle::Json& J; };
class UActorComponent;

class AActor;
class USceneComponent;
class UPoseableMeshComponent;
class USkeletalMeshComponent;
class UStaticMeshComponent;
class UMaterialInterface;


class FDinkAthlete
{
public:
	// false (and a log line) if the rig file or the athlete assets are missing: the caller keeps its stand-in
	bool Build(AActor* Owner, USceneComponent* Parent, const FDinkLook& Look);
	// main.js poseAthlete: the rig at time T (between ticks), then the drawn paddle from the hand
	void Pose(const pickle::Athlete& A, double T, const pickle::V3& Ball, double Dt, const rig::Ctx& Ctx);
	void React(const FString& Kind) { if (Rig) Rig->react(TCHAR_TO_UTF8(*Kind)); }
	void SplitStep() { if (Rig) Rig->splitStep(); }
	bool IsValid() const { return Rig.IsValid() && Body != nullptr; }
	void Destroy();   // removes every component it made
	void Parts(TArray<class UPrimitiveComponent*>& Out) const;   // its drawn components (the lobby's stage capture)
	void SetShown(bool bShow);
	// the lobby stage's showcase paddle: shown at P (game metres) facing the camera (-z) turned by Yaw, or hidden
	void ShowPaddle(bool bOn, const FVector3d& P, double Yaw);

private:
	TUniquePtr<rig::AthleteRig> Rig;
	UPoseableMeshComponent* Body = nullptr;
	TArray<USkeletalMeshComponent*> Wear;
	TArray<UActorComponent*> Made;   // everything Build created (Destroy)
	USceneComponent* Paddle = nullptr;
	USceneComponent* Show = nullptr;   // the showcase paddle (hidden unless ShowPaddle)
	bool bShowOn = false;
	USceneComponent* MakePaddle(AActor* Owner, USceneComponent* Parent, const FDinkLook& Look);
	TArray<int32> RigOf;           // per Unreal bone: the rig node, or -1
	TArray<FMatrix> RefCS;         // the Unreal reference pose, component space
	TArray<FTransform> CS;         // scratch
	double Height = 1;
};
