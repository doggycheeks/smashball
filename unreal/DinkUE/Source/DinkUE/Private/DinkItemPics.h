// Item pictures (src/ui/itempics.js, v2.25): every item in the Shop shows a real picture of it - the item on your own
// athlete (hair, headwear, glasses, necklaces, earrings, watches, clothing designs, shoes, shoe finishes), the paddle face,
// the ball, or a frozen frame of the effect (ball trail, point-win, walkout, aura) - instead of a word.
// - A picture studio off to the side of the lobby stage (STUDIO, far above the court): its own athlete, ball, two lights,
//   a separate effects pool (FDinkCosFX) and a scene capture that films only those, square, at the website's framing
//   (itempics.js picSetup: a bone-aimed camera per kind, fov 30).
// - Get() returns a picture's material for the HUD at once from the cache, or null (draw a placeholder) and queues it.
//   Pump() (every lobby frame) captures the job it set up last frame, then sets up the next one: one picture a frame,
//   nothing waits on the GPU. Jobs whose tiles left the screen (not asked for 0.5 s) are dropped.
// - Pictures are cached by item + look (an LRU of PIC_LRU render targets, 256 px with mips).
#pragma once
#include "CoreMinimal.h"
#include "UObject/GCObject.h"
#include "DinkLook.h"
#include "DinkCosFX.h"

class AActor;
class USceneComponent;
class USceneCaptureComponent2D;
class UStaticMeshComponent;
class UPointLightComponent;
class UTextureRenderTarget2D;
class UMaterialInstanceDynamic;
class UMaterialInterface;
class FDinkAthlete;

class FDinkItemPics : public FGCObject
{
public:
	FDinkItemPics();
	~FDinkItemPics();
	void Build(AActor* Owner, USceneComponent* Parent);
	// the picture of item Id ("kind:value", packs.js PACK_ITEMS) on Look, or null while it's being made
	UMaterialInterface* Get(const FString& Id, const FDinkLook& Look, double Now);
	void Pump(double Now);
	int32 Cached() const { return Cache.Num(); }

	virtual void AddReferencedObjects(FReferenceCollector& Collector) override;
	virtual FString GetReferencerName() const override { return TEXT("FDinkItemPics"); }

private:
	struct FJob { FString Pk, Id; FDinkLook Look; double Asked = 0; };
	struct FPic { TObjectPtr<UTextureRenderTarget2D> RT; TObjectPtr<UMaterialInstanceDynamic> M; uint64 Used = 0; };
	AActor* Owner = nullptr;
	USceneComponent* Parent = nullptr;
	TObjectPtr<USceneCaptureComponent2D> Cap;
	TObjectPtr<UStaticMeshComponent> Ball;
	TObjectPtr<UPointLightComponent> Key, Rim;
	TObjectPtr<UMaterialInterface> StageMat;
	TObjectPtr<UTextureRenderTarget2D> Spare;   // an evicted picture's target, reused
	TSharedPtr<FDinkAthlete> Ath;
	FString AthKey;                             // the look the studio athlete was built in
	FDinkCosFX Fx;
	TMap<FString, FPic> Cache;
	TMap<FString, FJob> Jobs;
	TArray<FString> Queue;                      // job keys, oldest first
	FString Pending;                            // set up a few frames ago: captured once its materials are ready
	int32 Wait = 0;                             // frames waited for it (at least 2, at most WAIT_MAX)
	int32 Settled = 0;                          // frames in a row it has been Ready
	TArray<TWeakObjectPtr<UPrimitiveComponent>> Shown;   // what the capture films (Ready checks their materials)
	bool Ready() const;
	FString BallLook;
	uint64 Clock = 0;
	bool bBuilt = false;

	static FString LookKey(const FDinkLook& L);
	bool Setup(const FJob& J);                  // stage the studio for one picture (false: nothing to draw)
	void Teardown();
	void Aim(const FVector3d& Tgt, FVector3d Dir, double Span);   // game metres, relative to the studio
	bool Bone(const char* Name, FVector3d& Out) const;            // relative to the studio
};
