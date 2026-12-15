// The cosmetic effects of the browser game (src/render/fx.js v2.10-v2.25 + src/render/aura.js) on the particle engine
// (DinkParticles.h): ball trails (a camera-facing ribbon + particles shed at the ball), point-win effects, walkout
// effects, auras (a ground ring + particles kept under a height limit), plus the shared pieces they use - bursts,
// soft glowing rings, confetti and lightning bolts, and the rank effects (src/render/rankfx.js: DinkRankFX.cpp). Positions are game coordinates (metres, y up) relative to an
// offset: the match court (0) or the lobby's stage athlete, far above it.
#pragma once
#include "CoreMinimal.h"
#include "DinkParticles.h"

class AActor;
class USceneComponent;
class UStaticMeshComponent;
class UInstancedStaticMeshComponent;
class UMaterialInstanceDynamic;
class UMaterialInterface;
class UTexture;

class FDinkCosFX
{
public:
	void Build(AActor* Owner, USceneComponent* Parent);
	void SetOffset(const FVector& UEOffset);   // where game (0, 0, 0) is (UE units)

	// fx.js fxTrailStep: Ball / Speed = the ball now; Style = the last hitter's look.ballTrail ('' = the standard trail)
	void TrailStep(double Dt, const FVector3d& Ball, double Speed, const FString& Style, bool bRally, bool bForce = false);
	void TrailReset() { Trail.Reset(); }
	void WinFx(double X, double Z, const FString& Style, bool bSmall = false);              // cosWinFxAt
	void Walk(double Dt, const FString& Style, double X, double Z, const FLinearColor& Shirt);   // cosWalkEmit
	void AuraAt(int32 Slot, const FString& Style, double X, double Z, double H, double Dt, bool bLow);   // auraEmitAt
	void AuraHide(int32 Slot);
	static bool HasAura(const FString& Style);

	// rankfx.js PlayerRankFX: smoke wisps (thin ribbons that rise and curl, left behind as a trail when the paddle moves),
	// puffs, sparkles and glints on a rank-finish paddle (Finish = look.paddleFinish: gold .. champion) and on the Pickle
	// King crown. Slots as for auras. Pad = the drawn paddle (centre, across / tip / normal axes, half sizes A / B: dims x
	// 0.97); Crown = its centre, point tips and radius. Either may be null. Not called = nothing drawn (off / Low quality).
	struct FRankPad { FVector3d P, Xa, Tip, N; double A = 0, B = 0; };
	struct FRankCrown { FVector3d C; TArray<FVector3d> Tips; double R = 0.08; };
	void RankAt(int32 Slot, const FString& Finish, const FRankPad* Pad, const FRankCrown* Crown, double Dt);
	void RankHide(int32 Slot);
	static bool HasRankFx(const FString& Finish, const FString& Headwear);

	void Burst(const FVector3d& P, const FLinearColor& Col, int32 N, double Speed, double Up);   // vfxBurst
	void Ring(const FVector3d& P, const FLinearColor& Col, double Size, bool bFlat, double Life);   // vfxRing
	void Confetti(double X, double Z, const TArray<FLinearColor>& Cols, double FromY, int32 N, double Spread);   // cosConfetti
	void Bolt(double X, double Z, const FLinearColor& Col);                                     // cosBolt
	void BoltMesh(const TArray<FVector3d>& Pts, double R, const FLinearColor& Col);             // cosBoltMesh
	static TArray<FVector3d> BoltPath(const FVector3d& A, const FVector3d& B, double Rough, double Step);   // cosBoltPath

	void Update(double Dt);
	void Draw(const FVector& CamPos, const FRotator& CamRot);
	void Clear();                       // fxClearAll: every particle, ring, bolt, delayed part and the trail
	void Components(TArray<UPrimitiveComponent*>& Out) const;
	double Shake = 0;                   // a camera shake asked for (Shockwave / Lightning), taken by the match
	FDinkPFX P;

private:
	FVector Off = FVector::ZeroVector;
	FVector L(const FVector3d& G) const { return FVector(-G.Z * 100.0, G.X * 100.0, G.Y * 100.0) + Off; }
	double Clock = 0;
	// trail
	TArray<FVector3d> Trail; double TrailAcc = 0; FVector CamAt = FVector::ZeroVector;
	// rings (fx.js VFX.rings)
	struct FRing { UStaticMeshComponent* C = nullptr; UMaterialInstanceDynamic* M = nullptr; double Life = 0, Max = 0.3, Size = 1; bool bFlat = false; FVector3d At; };
	TArray<FRing> Rings;
	// bolts: tubes as instanced cylinders (M_GlowInst)
	struct FBolt { TArray<FVector3d> Pts; double R; FLinearColor Col; double Life = 0.45; };
	TArray<FBolt> Bolts; UInstancedStaticMeshComponent* BoltC = nullptr;
	// fxLater: a delayed part of an effect, dropped by Clear
	struct FLater { double At; int32 Gen; TFunction<void()> Fn; };
	TArray<FLater> Laters; int32 Gen = 0;
	void Later(double Sec, TFunction<void()> Fn) { Laters.Add({Clock + Sec, Gen, MoveTemp(Fn)}); }
	// walkouts
	double WalkAcc = 0;
	// auras (one per slot: players 0-3, the stage 4)
	struct FAura { double Acc = 0, T = 0, Hz = 0, Arc = 0; FString Style; UStaticMeshComponent* C = nullptr; UMaterialInstanceDynamic* M = nullptr; bool bAlphaMat = false; };
	FAura Auras[5];
	// rank effects (DinkRankFX.cpp): a wisp = a chain of smoke points released one after another (SmokeWisp)
	struct FWisp
	{
		static constexpr int32 M = 46;
		FVector3d P[M], V[M]; double Age[M];
		int32 Head = 0; double Acc = 0, Seed = 0, Life = 0.85, Width = 0.006, Buoy = 0.55, Turb = 1, Follow = 0.6, Opacity = 1;
		FLinearColor Col; FVector3d Prev; bool bPrev = false;
		void Reset() { for (double& A : Age) A = 9; bPrev = false; Acc = 0; }
		void Init(const FLinearColor& C, double InLife, double InWidth, double InBuoy, double InTurb, double InFollow, double Op)
		{
			Col = C; Life = InLife; Width = InWidth; Buoy = InBuoy; Turb = InTurb; Follow = InFollow; Opacity = Op;
			Seed = FMath::FRand() * 10; Head = 0; Reset();
		}
	};
	struct FGlint { double Ph = 0, U = 0, V = 0; };
	struct FRankSet { TArray<FWisp> Wisps; TArray<FGlint> Glints; double AccPuff = 0, AccSpark = 0; };
	struct FRankSlot { FString Finish; bool bCrown = false; double T = 0, Phase = 0; FRankSet Pad, Crown; };
	FRankSlot Ranks[5];
	void WispStep(FWisp& W, double Dt, double T, const FVector3d& E, const FVector3d& Out);
	void RankParts(FRankSet& S, double Dt, double Puffs, double Sparks, double PuffSize, double SparkSize, const TArray<FLinearColor>& Cols,
		TFunctionRef<void(FVector3d&, FVector3d&)> SmokeAt, TFunctionRef<void(FVector3d&, FVector3d&)> SparkAt);
	void GlintStep(FRankSet& S, double Dt, const FLinearColor& Col, TFunctionRef<FVector3d(double, double)> Place);
	UMaterialInterface* RingAdd = nullptr; UMaterialInterface* RingAlpha = nullptr; UTexture* AuraTex = nullptr;
	AActor* Owner = nullptr; USceneComponent* Parent = nullptr;
	UStaticMeshComponent* Plane(UMaterialInterface* M, UMaterialInstanceDynamic*& MID);
	void AuraSpawn(FPSpawn O, double H, double Cap = -1);
	void AuraHaze(FAura& St, double X, double Z, double H, double Dt, const FLinearColor& Col, double A);
};
