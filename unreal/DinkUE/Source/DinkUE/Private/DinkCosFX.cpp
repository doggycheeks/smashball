#include "DinkCosFX.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/Texture.h"
#include "GameFramework/Actor.h"
#include "Materials/MaterialInstanceDynamic.h"

#include "pickle/game/aura.h"
#include "pickle/physics.h"

namespace
{
FPSpawn Sp(double X, double Y, double Z, double Life, int32 Tex) { FPSpawn S; S.X = X; S.Y = Y; S.Z = Z; S.Life = Life; S.Tex = Tex; return S; }
constexpr int32 TRAIL_N = 22;
double Rnd() { return FMath::FRand(); }
double Frac(double V) { return V - FMath::FloorToDouble(V); }
}

// ---------------------------------------------------------------- set-up
UStaticMeshComponent* FDinkCosFX::Plane(UMaterialInterface* M, UMaterialInstanceDynamic*& MID)
{
	UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(Owner);
	C->SetStaticMesh(LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Plane.Plane")));
	C->SetMobility(EComponentMobility::Movable);
	C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	C->SetCastShadow(false);
	C->SetVisibility(false);
	C->SetTranslucentSortPriority(2);
	C->RegisterComponent();
	C->AttachToComponent(Parent, FAttachmentTransformRules::KeepWorldTransform);
	Owner->AddInstanceComponent(C);
	MID = M ? UMaterialInstanceDynamic::Create(M, Owner) : nullptr;
	if (MID) C->SetMaterial(0, MID);
	return C;
}

void FDinkCosFX::Build(AActor* InOwner, USceneComponent* InParent)
{
	Owner = InOwner; Parent = InParent;
	P.Build(Owner, Parent);
	RingAdd = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_FxRing.M_FxRing"));
	RingAlpha = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_FxRingAlpha.M_FxRingAlpha"));
	AuraTex = LoadObject<UTexture>(nullptr, TEXT("/Game/Dink/FX/aura_ring.aura_ring"));
	if (!RingAdd) UE_LOG(LogTemp, Warning, TEXT("DINK fx: M_FxRing missing (run Tools/import_audio_fx.py)"));
	for (int32 I = 0; I < 14; I++) { FRing R; R.C = Plane(RingAdd, R.M); Rings.Add(R); }
	if (UMaterialInterface* G = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_GlowInst.M_GlowInst")))
	{
		BoltC = NewObject<UInstancedStaticMeshComponent>(Owner);
		BoltC->SetStaticMesh(LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cylinder.Cylinder")));
		BoltC->SetMaterial(0, G);
		BoltC->NumCustomDataFloats = 3;
		BoltC->SetMobility(EComponentMobility::Movable);
		BoltC->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		BoltC->SetCastShadow(false);
		BoltC->RegisterComponent();
		BoltC->AttachToComponent(Parent, FAttachmentTransformRules::KeepWorldTransform);
		Owner->AddInstanceComponent(BoltC);
	}
}

void FDinkCosFX::SetOffset(const FVector& O) { Off = O; P.SetOffset(O); }

void FDinkCosFX::Components(TArray<UPrimitiveComponent*>& Out) const
{
	P.Components(Out);
	for (const FRing& R : Rings) if (R.C) Out.Add(R.C);
	for (const FAura& A : Auras) if (A.C) Out.Add(A.C);
	if (BoltC) Out.Add(BoltC);
}

void FDinkCosFX::Clear()
{
	Gen++; Laters.Reset(); Bolts.Reset(); Trail.Reset(); P.Clear();
	for (FRing& R : Rings) { R.Life = 0; if (R.C) R.C->SetVisibility(false); }
	for (int32 I = 0; I < 5; I++) { AuraHide(I); RankHide(I); }
}

// ---------------------------------------------------------------- shared pieces
void FDinkCosFX::Burst(const FVector3d& At, const FLinearColor& Col, int32 N, double Speed, double Up)
{
	const FLinearColor Hot = Phot(Col, 0.6), C1 = Pcol(Col, 0);
	for (int32 I = 0; I < N; I++)
	{
		const FVector3d D = PDir(); const double V = Speed * PRnd(0.35, 1);
		FPSpawn S = Sp(At.X, At.Y, At.Z, PRnd(0.35, 0.8), PT::Spark);
		S.Vel(D.X * V, FMath::Abs(D.Y) * V * (Up > 0 ? Up : 0.8) + 0.5, D.Z * V); S.W = 0.05; S.H = 0.018; S.Stretch = 0.05;
		S.Cols(Hot, C1); S.Grav = 5.5; S.Drag = 1.3; P.Spawn(S);
	}
	for (int32 I = 0; I < (N + 3) / 4; I++)
	{
		const FVector3d D = PDir(); const double V = Speed * PRnd(0.15, 0.55);
		FPSpawn S = Sp(At.X, At.Y, At.Z, PRnd(0.4, 0.9), PT::Ember);
		S.Vel(D.X * V, D.Y * V + 0.4, D.Z * V); S.Size = 0.06; S.Size1 = 0.012; S.Cols(Hot, C1); S.Grav = 1.8; S.Drag = 1.5; P.Spawn(S);
	}
	FPSpawn S = Sp(At.X, At.Y, At.Z, 0.2, PT::Glow); S.Size = 0.3 + N * 0.008; S.Size1 = 0.08; S.Cols(Phot(Col, 0.4, 0.85), Pcol(Col, 0)); P.Spawn(S);
}

void FDinkCosFX::Ring(const FVector3d& At, const FLinearColor& Col, double Size, bool bFlat, double Life)
{
	if (Rings.IsEmpty()) return;
	FRing* R = &Rings[0];
	for (FRing& X : Rings) if (X.Life < R->Life) R = &X;   // (the one closest to done)
	R->Life = 1; R->Max = Life > 0 ? Life : 0.32; R->Size = Size; R->bFlat = bFlat;
	R->At = FVector3d(At.X, bFlat ? 0.02 : At.Y, At.Z);
	if (R->M) R->M->SetVectorParameterValue(TEXT("Color"), Col);
	if (R->C) R->C->SetVisibility(true);
}

void FDinkCosFX::Confetti(double X, double Z, const TArray<FLinearColor>& Cols, double FromY, int32 N, double Spread)
{
	if (N <= 0) N = 90;
	for (int32 I = 0; I < N; I++)
	{
		const FLinearColor C = Cols[I % Cols.Num()]; const double Th = Rnd() * PI * 2, V = (Spread > 0 ? Spread : 1) * PRnd(1, 3.2);
		FPSpawn S = FromY > 0 ? Sp(X + PRnd(-1.4, 1.4), FromY + PRnd(0, 1.2), Z + PRnd(-1.4, 1.4), 1, PT::Confetti)
			: Sp(X + PRnd(-0.2, 0.2), 1.2, Z + PRnd(-0.2, 0.2), 1, PT::Confetti);
		if (FromY > 0) S.Vel(PRnd(-0.3, 0.3), PRnd(-0.6, 0), PRnd(-0.3, 0.3)); else S.Vel(FMath::Cos(Th) * V, PRnd(3, 6.5), FMath::Sin(Th) * V);
		S.bAlpha = true; S.Life = PRnd(2.4, 3.4); S.W = 0.1; S.H = 0.1; S.Spin = PRnd(-14, 14); S.Grav = 2.4; S.Drag = 2.0; S.Flutter = 5;
		S.Cols(Pcol(C, 1), Pcol(C, 0)); P.Spawn(S);
	}
	for (int32 I = 0; I < N / 6; I++)
	{
		FPSpawn S = Sp(X + PRnd(-0.8, 0.8), (FromY > 0 ? FromY : 1.6) + PRnd(-0.3, 0.6), Z + PRnd(-0.8, 0.8), PRnd(0.8, 1.6), PT::Star);
		S.VY = -0.3; S.Size = PRnd(0.08, 0.14); S.Size1 = 0.02; S.Twinkle = 18; S.Cols(Lin(1, 1, 1), Lin(1, 0.9, 0.6, 0)); P.Spawn(S);
	}
}

TArray<FVector3d> FDinkCosFX::BoltPath(const FVector3d& A, const FVector3d& B, double Rough, double Step)
{
	TArray<FVector3d> Pts;
	const int32 N = FMath::Max(3, FMath::RoundToInt((B - A).Size() / Step));
	for (int32 K = 0; K <= N; K++)
	{
		const double U = double(K) / N, J = FMath::Sin(PI * U) * Rough; const bool bMid = K && K < N;
		Pts.Add(FVector3d(A.X + (B.X - A.X) * U + (bMid ? PRnd(-J, J) : 0), A.Y + (B.Y - A.Y) * U, A.Z + (B.Z - A.Z) * U + (bMid ? PRnd(-J, J) : 0)));
	}
	return Pts;
}

void FDinkCosFX::BoltMesh(const TArray<FVector3d>& Pts, double R, const FLinearColor& Col) { if (BoltC) Bolts.Add({Pts, R, Col, 0.45}); }

void FDinkCosFX::Bolt(double X, double Z, const FLinearColor& Col)
{
	const TArray<FVector3d> Main = BoltPath(FVector3d(X + PRnd(-0.5, 0.5), 7, Z + PRnd(-0.5, 0.5)), FVector3d(X, 0, Z), 0.55, 0.3);
	BoltMesh(Main, 0.016, Col);
	for (int32 B = 0; B < 3; B++)   // branches off the upper two thirds
	{
		const FVector3d Q = Main[FMath::Min(Main.Num() - 1, 2 + int32(Rnd() * (Main.Num() * 0.6)))];
		const double Ang = Rnd() * 6.28, Len = PRnd(0.8, 1.8);
		BoltMesh(BoltPath(Q, FVector3d(Q.X + FMath::Cos(Ang) * Len, Q.Y - Len * 1.1, Q.Z + FMath::Sin(Ang) * Len), 0.25, 0.25), 0.008, Col);
	}
	{ FPSpawn S = Sp(X, 0.3, Z, 0.3, PT::Glow); S.Size = 3.2; S.Size1 = 1.2; S.Cols(Lin(0.8, 0.75, 1, 0.9), Lin(0.5, 0.4, 1, 0)); P.Spawn(S); }
	for (int32 K = 0; K < 30; K++)
	{
		const FVector3d D = PDir(); const double V = PRnd(2, 6);
		FPSpawn S = Sp(X, 0.05, Z, PRnd(0.3, 0.7), PT::Spark); S.Vel(D.X * V, FMath::Abs(D.Y) * V, D.Z * V); S.W = 0.06; S.H = 0.02; S.Stretch = 0.05;
		S.Cols(Lin(0.95, 0.95, 1), Lin(0.55, 0.4, 1, 0)); S.Grav = 6; S.Drag = 1.2; P.Spawn(S);
	}
	for (int32 K = 0; K < 6; K++)
	{
		FPSpawn S = Sp(X + PRnd(-0.3, 0.3), 0.1, Z + PRnd(-0.3, 0.3), PRnd(1.2, 1.8), PT::Smoke); S.bAlpha = true;
		S.Vel(PRnd(-0.4, 0.4), PRnd(0.3, 0.8), PRnd(-0.4, 0.4)); S.Size = 0.4; S.Size1 = 1.4; S.Spin = PRnd(-0.5, 0.5);
		S.Cols(Pcol(TEXT("#4a4a5a"), 0.35), Pcol(TEXT("#4a4a5a"), 0)); P.Spawn(S);
	}
}

// ---------------------------------------------------------------- ball trails (fx.js TRAILS + fxTrailStep)
namespace
{
struct FTrailStyle { double Width = 2.1, Fade = 1.5, Jitter = 0; bool bAdditive = false; };
bool TrailStyleOf(const FString& S, FTrailStyle& O)
{
	O = FTrailStyle();
	if (S == TEXT("smoke")) O.Width = 1.3;
	else if (S == TEXT("comet")) { O.Width = 2.6; O.Fade = 0.8; O.bAdditive = true; }
	else if (S == TEXT("electric")) O.Jitter = 0.05;
	return S == TEXT("ice") || S == TEXT("fire") || S == TEXT("gold") || S == TEXT("rainbow") || S == TEXT("electric") || S == TEXT("smoke")
		|| S == TEXT("hearts") || S == TEXT("comet");
}
FLinearColor TrailCol(const FString& S, double U, double T)   // TRAILS[*].col (setRGB = linear, setHSL = sRGB)
{
	if (S == TEXT("ice")) return Lin(0.35 + 0.6 * (1 - U), 0.8 + 0.2 * (1 - U), 1);
	if (S == TEXT("fire")) return Lin(1, 0.62 - 0.55 * U, 0.08 * (1 - U));
	if (S == TEXT("gold")) return Lin(1, 0.72 + 0.12 * FMath::Sin(T * 20 + U * 20), 0.12);
	if (S == TEXT("rainbow")) return Hsl(Frac(U * 1.2 + T * 0.6), 0.9, 0.6);
	if (S == TEXT("electric")) return Lin(0.45 + 0.4 * Rnd(), 0.45 + 0.4 * Rnd(), 1);
	if (S == TEXT("smoke")) return Lin(0.55 + 0.25 * (1 - U), 0.55 + 0.25 * (1 - U), 0.58 + 0.25 * (1 - U));
	if (S == TEXT("hearts")) return Lin(1, 0.42 + 0.35 * (1 - U), 0.66 + 0.2 * (1 - U));
	if (S == TEXT("comet")) return Lin(0.7 + 0.3 * (1 - U) * (1 - U), 0.82 + 0.18 * (1 - U), 1);
	return Lin(1, 0.95, 0.7);
}
}

void FDinkCosFX::TrailStep(double Dt, const FVector3d& Ball, double Speed, const FString& Style, bool bRally, bool bForce)
{
	// a point every 1/60 s of game time (the head follows the ball every frame): the same length at any frame rate
	const double Step = 1.0 / 60;
	if (Trail.IsEmpty()) { Trail.Add(Ball); TrailAcc = 0; }
	else
	{
		TrailAcc += FMath::Max(0.0, Dt);
		int32 N = int32(TrailAcc / Step);
		if (N > 0)
		{
			TrailAcc -= N * Step; N = FMath::Min(N, TRAIL_N);
			const FVector3d From = Trail[0];
			for (int32 K = 1; K <= N; K++) Trail.Insert(FMath::Lerp(From, Ball, double(K) / N), 0);
		}
		else Trail[0] = Ball;
		if (Trail.Num() > TRAIL_N) Trail.SetNum(TRAIL_N);
	}
	FTrailStyle TS; const bool bTs = TrailStyleOf(Style, TS);
	const double Show = FMath::Clamp((Speed - (bTs ? 3 : 7)) / (bTs ? 5 : 8), 0.0, 1.0) * (bRally || bForce ? 1 : 0.4);
	if (Show > 0.002 && Trail.Num() > 1)
	{
		const double Tw = bTs ? TS.Width : 0.9, Fe = bTs ? TS.Fade : 1.5;
		const bool bAlpha = bTs && !TS.bAdditive;   // (a coloured trail washed out to white when added onto a bright court)
		TArray<FVector> Pts; Pts.Reserve(Trail.Num());
		for (int32 I = 0; I < Trail.Num(); I++)
		{
			FVector3d Q = Trail[I];
			if (TS.Jitter > 0 && I > 1) { Q.X += (Rnd() - 0.5) * TS.Jitter; Q.Y += (Rnd() - 0.5) * TS.Jitter; }
			Pts.Add(L(Q));
		}
		for (int32 I = 0; I + 1 < Pts.Num(); I++)
		{
			const FVector A = Pts[I] - Pts[I + 1];
			if (A.SizeSquared() < 1e-4) continue;
			const FVector C = (Pts[I] + Pts[I + 1]) * 0.5;
			const FVector Side = FVector::CrossProduct(A, (CamAt - C).GetSafeNormal()).GetSafeNormal();
			const double HW0 = pickle::BALL_R * Tw * (1 - double(I) / TRAIL_N), HW1 = pickle::BALL_R * Tw * (1 - double(I + 1) / TRAIL_N);
			const double U = (I + 0.5) / TRAIL_N, Al = Show * (bTs ? 0.85 : 0.55) * FMath::Pow(1 - U, Fe);
			FLinearColor Col = TrailCol(bTs ? Style : FString(), U, Clock); Col.A = float(Al);
			P.Quad(bAlpha, C, A, Side * (HW0 + HW1) * 100.0 * 1.25, Col);   // (x1.25: the band's soft edges)
		}
	}
	if (!bTs || Show <= 0.3) return;
	// particles shed at the ball (TRAILS[*].fx)
	const FVector3d B = Ball;
	if (Style == TEXT("ice"))
	{
		if (Rnd() < 0.6) { FPSpawn S = Sp(B.X + PRnd(-0.03, 0.03), B.Y + PRnd(-0.03, 0.03), B.Z + PRnd(-0.03, 0.03), PRnd(0.5, 0.9), PT::Star); S.VY = -0.25;
			S.Size = PRnd(0.05, 0.09); S.Size1 = 0.01; S.Spin = PRnd(-3, 3); S.Twinkle = 22; S.Cols(Pcol(TEXT("#e8f8ff")), Pcol(TEXT("#8fd8ff"), 0)); S.Drag = 1; P.Spawn(S); }
		if (Rnd() < 0.4) { FPSpawn S = Sp(B.X, B.Y, B.Z, 0.6, PT::Smoke); S.bAlpha = true; S.Size = 0.12; S.Size1 = 0.3; S.Cols(Pcol(TEXT("#dff4ff"), 0.25), Pcol(TEXT("#dff4ff"), 0)); P.Spawn(S); }
	}
	else if (Style == TEXT("fire"))
	{
		for (int32 K = 0; K < 2; K++) { FPSpawn S = Sp(B.X + PRnd(-0.03, 0.03), B.Y, B.Z + PRnd(-0.03, 0.03), PRnd(0.22, 0.4), PT::Flame); S.bAlpha = K == 0;
			S.VY = PRnd(0.4, 1.0); S.Rot = 0; S.W = 0.09; S.H = 0.15; S.Size1 = 0.03; S.Cols(K == 0 ? Lin(1, 0.55, 0.1, 0.95) : Lin(1, 0.8, 0.4, 0.7), Lin(0.85, 0.1, 0.01, 0)); P.Spawn(S); }
		if (Rnd() < 0.5) { const FVector3d D = PDir(); FPSpawn S = Sp(B.X, B.Y, B.Z, PRnd(0.4, 0.8), PT::Ember); S.Vel(D.X * 0.8, FMath::Abs(D.Y) * 1.5, D.Z * 0.8);
			S.Size = 0.035; S.Size1 = 0.008; S.Cols(Lin(1, 0.7, 0.2), Lin(1, 0.2, 0, 0)); S.Grav = -0.4; P.Spawn(S); }
		if (Rnd() < 0.3) { FPSpawn S = Sp(B.X, B.Y + 0.05, B.Z, 0.8, PT::Smoke); S.bAlpha = true; S.VY = 0.5; S.Size = 0.12; S.Size1 = 0.4;
			S.Cols(Pcol(TEXT("#3a3330"), 0.18), Pcol(TEXT("#3a3330"), 0)); P.Spawn(S); }
	}
	else if (Style == TEXT("gold"))
	{
		for (int32 K = 0; K < 2; K++) { FPSpawn S = Sp(B.X + PRnd(-0.05, 0.05), B.Y + PRnd(-0.05, 0.05), B.Z + PRnd(-0.05, 0.05), PRnd(0.5, 0.9), PT::Star);
			S.VY = PRnd(-0.3, 0.2); S.Size = PRnd(0.05, 0.1); S.Size1 = 0.01; S.Twinkle = 26; S.Spin = PRnd(-4, 4); S.Cols(Lin(1, 0.9, 0.5), Lin(1, 0.6, 0.1, 0)); S.Drag = 1.2; P.Spawn(S); }
	}
	else if (Style == TEXT("rainbow"))
	{
		const FLinearColor C = Hsl(Frac(P.T * 0.8), 0.95, 0.62);
		FPSpawn S = Sp(B.X, B.Y, B.Z, 0.55, PT::Glow); S.VY = PRnd(-0.2, 0.2); S.Size = 0.12; S.Size1 = 0.02; S.Cols(Pcol(C, 0.9), Pcol(C, 0)); P.Spawn(S);
	}
	else if (Style == TEXT("electric"))
	{
		for (int32 K = 0; K < 2; K++) { const FVector3d D = PDir(); const double V = PRnd(1.5, 3.5); FPSpawn S = Sp(B.X, B.Y, B.Z, PRnd(0.08, 0.16), PT::Spark);
			S.Vel(D.X * V, D.Y * V, D.Z * V); S.W = 0.05; S.H = 0.015; S.Stretch = 0.04; S.Cols(Lin(0.85, 0.85, 1), Lin(0.55, 0.4, 1, 0)); P.Spawn(S); }
		if (Rnd() < 0.5) { FPSpawn S = Sp(B.X, B.Y, B.Z, 0.12, PT::Glow); S.Size = 0.25; S.Size1 = 0.1; S.Cols(Lin(0.6, 0.5, 1, 0.6), Lin(0.6, 0.5, 1, 0)); P.Spawn(S); }
	}
	else if (Style == TEXT("smoke"))
	{
		if (Rnd() < 0.55) { FPSpawn S = Sp(B.X + PRnd(-0.03, 0.03), B.Y, B.Z + PRnd(-0.03, 0.03), PRnd(0.6, 0.9), PT::Smoke); S.bAlpha = true; S.VY = PRnd(0.05, 0.25);
			S.Size = PRnd(0.1, 0.14); S.Size1 = 0.32; S.Spin = PRnd(-1, 1); S.Cols(Pcol(TEXT("#9a9aa2"), 0.4), Pcol(TEXT("#b8b8c0"), 0)); S.Drag = 1.5; P.Spawn(S); }
	}
	else if (Style == TEXT("hearts"))
	{
		if (Rnd() < 0.45) { FPSpawn S = Sp(B.X + PRnd(-0.05, 0.05), B.Y, B.Z + PRnd(-0.05, 0.05), PRnd(0.7, 1.0), PT::Heart); S.bAlpha = true; S.VY = PRnd(0.2, 0.45);
			S.Size = PRnd(0.13, 0.19); S.Size1 = 0.06; S.Rot = PRnd(-0.35, 0.35); S.Spin = PRnd(-1, 1); S.Flutter = 1.2;
			S.Cols(Rnd() < 0.3 ? Lin(1, 0.85, 0.92) : Lin(1, 0.3, 0.55), Lin(1, 0.4, 0.6, 0)); S.Drag = 1; P.Spawn(S); }
	}
	else if (Style == TEXT("comet"))
	{
		{ FPSpawn S = Sp(B.X, B.Y, B.Z, 0.1, PT::Glow); S.Size = 0.38; S.Size1 = 0.2; S.Cols(Lin(0.85, 0.93, 1, 0.9), Lin(0.5, 0.7, 1, 0)); P.Spawn(S); }
		for (int32 K = 0; K < 2; K++) { const FVector3d D = PDir(); const double V = PRnd(0.6, 1.6); FPSpawn S = Sp(B.X, B.Y, B.Z, PRnd(0.25, 0.5), PT::Spark);
			S.Vel(D.X * V, D.Y * V, D.Z * V); S.W = 0.05; S.H = 0.014; S.Stretch = 0.05; S.Cols(Lin(0.8, 0.9, 1), Lin(0.3, 0.5, 1, 0)); S.Drag = 2; P.Spawn(S); }
	}
}

// ---------------------------------------------------------------- point-win effects (fx.js cosWinFxAt)
void FDinkCosFX::WinFx(double X, double Z, const FString& Style, bool bSmall)
{
	const FVector3d Base(X, 1.0, Z), Floor(X, 0, Z); const double K = bSmall ? 0.6 : 1;
	const int32 G = Gen;
	if (Style == TEXT("confetti"))   // two confetti cannons + a pop of light
	{
		const TArray<FLinearColor> Cols = {Pcol(TEXT("#ff4d6d")), Pcol(TEXT("#ffd23f")), Pcol(TEXT("#4fc3ff")), Pcol(TEXT("#5ee08a")), Pcol(TEXT("#b46cff")), Pcol(TEXT("#ffffff"))};
		for (const double S : {-1.0, 1.0}) Confetti(X + S * 0.5, Z, Cols, 0, 60, 1.1);
		Burst(Base, Pcol(TEXT("#ffd23f")), 26, 4, 1.4); Ring(Floor, Pcol(TEXT("#ffd23f")), 1.2 * K, true, 0.5);
	}
	else if (Style == TEXT("sparks"))   // a fountain of sparks for half a second
	{
		FPEmitter E; E.X = X; E.Y = 0.05; E.Z = Z; E.Life = 0.6;
		E.Tick = [this, K](FPEmitter& Em, double) { for (int32 I = 0; I < 6; I++) { const double A = Rnd() * 6.28, R = PRnd(0.3, 1.2), V = PRnd(4, 7) * K;
			FPSpawn S = Sp(Em.X, Em.Y, Em.Z, PRnd(0.6, 1.1), PT::Spark); S.Vel(FMath::Cos(A) * R, V, FMath::Sin(A) * R); S.W = 0.05; S.H = 0.016; S.Stretch = 0.05;
			S.Cols(Lin(1, 0.95, 0.7), Lin(1, 0.45, 0.05, 0)); S.Grav = 9; S.Drag = 0.6; P.Spawn(S); } };
		P.Emit(MoveTemp(E));
		Ring(Floor, Pcol(TEXT("#ffb238")), 1.6 * K, true, 0.6);
		FPSpawn S = Sp(X, 0.2, Z, 0.5, PT::Glow); S.Size = 1.4 * K; S.Size1 = 0.4; S.Cols(Lin(1, 0.7, 0.3, 0.8), Lin(1, 0.5, 0.1, 0)); P.Spawn(S);
	}
	else if (Style == TEXT("stars"))   // three bursts of spinning, twinkling stars
	{
		for (int32 Kk = 0; Kk < 3; Kk++)
			Later(Kk * 0.15, [this, X, Z, K, Kk, bSmall]() {
				const double Y = (1.3 + Kk * 0.3) * (bSmall ? 0.85 : 1);
				for (int32 I = 0; I < 22; I++) { const FVector3d D = PDir(); const double V = PRnd(1.5, 3.2) * K; FPSpawn S = Sp(X, Y, Z, PRnd(0.7, 1.2), PT::Star);
					S.Vel(D.X * V, D.Y * V, D.Z * V); S.Size = PRnd(0.12, 0.2) * K; S.Size1 = 0.02; S.Spin = PRnd(-6, 6); S.Twinkle = 16; S.Drag = 2.2; S.Grav = 0.6;
					S.Cols(Kk % 2 ? Lin(1, 1, 1) : Lin(1, 0.9, 0.45), Lin(1, 0.85, 0.3, 0)); P.Spawn(S); }
				Ring(FVector3d(X, Y, Z), Pcol(TEXT("#ffe27a")), 1.0 * K, false, 0.4); });
	}
	else if (Style == TEXT("fireworks"))   // rockets with spark trails that burst into shells, then crackle
	{
		for (int32 Kk = 0; Kk < 4; Kk++)
			Later(Kk * 0.26, [this, X, Z, K, bSmall]() {
				static const TCHAR* Cols[5] = {TEXT("#ff4d6d"), TEXT("#4fc3ff"), TEXT("#ffd23f"), TEXT("#5ee08a"), TEXT("#b46cff")};
				const double Spr = bSmall ? 1.4 : 2.4, H = bSmall ? PRnd(1.7, 2.2) : PRnd(3.4, 4.8), Gr = 9, VY = FMath::Sqrt(2 * Gr * H);
				const FLinearColor C = Pcol(Cols[FMath::Min(4, int32(Rnd() * 5))]);
				FPEmitter E; E.X = X + PRnd(-Spr, Spr) * 0.5; E.Y = 0.3; E.Z = Z + PRnd(-Spr, Spr) * 0.2 - (bSmall ? 0.5 : 0); E.VX = PRnd(-0.4, 0.4); E.VY = VY; E.Grav = Gr; E.Life = VY / Gr;
				E.Tick = [this](FPEmitter& Em, double) { FPSpawn S = Sp(Em.X, Em.Y, Em.Z, PRnd(0.3, 0.5), PT::Ember); S.Vel(PRnd(-0.2, 0.2), PRnd(-0.6, 0), PRnd(-0.2, 0.2));
					S.Size = 0.05; S.Size1 = 0.01; S.Cols(Lin(1, 0.85, 0.5), Lin(1, 0.4, 0.1, 0)); P.Spawn(S); };
				E.Done = [this, C, K, bSmall](FPEmitter& Em) {
					const FLinearColor Hot = Phot(C, 0.55), C1 = Pcol(C, 0); const double V0 = bSmall ? 3.2 : 5.5;
					for (int32 I = 0; I < 90; I++) { const FVector3d D = PDir(); const double V = V0 * PRnd(0.85, 1.05); FPSpawn S = Sp(Em.X, Em.Y, Em.Z, PRnd(1.0, 1.5), PT::Spark);
						S.Vel(D.X * V, D.Y * V, D.Z * V); S.W = 0.06; S.H = 0.02; S.Stretch = 0.06; S.Cols(Hot, C1); S.Grav = 2.2; S.Drag = 1.6; P.Spawn(S); }
					{ FPSpawn S = Sp(Em.X, Em.Y, Em.Z, 0.35, PT::Glow); S.Size = 2.4 * K; S.Size1 = 0.6; S.Cols(Phot(C, 0.5, 0.9), Pcol(C, 0)); P.Spawn(S); }
					const FVector3d At(Em.X, Em.Y, Em.Z);
					Later(0.55, [this, At, K]() { for (int32 I = 0; I < 26; I++) { const FVector3d D = PDir(); const double R = PRnd(0.5, 1.6) * K;
						FPSpawn S = Sp(At.X + D.X * R, At.Y + D.Y * R - 0.3, At.Z + D.Z * R, PRnd(0.25, 0.5), PT::Star); S.VY = -0.4; S.Size = PRnd(0.06, 0.11);
						S.Size1 = 0.01; S.Twinkle = 40; S.Cols(Lin(1, 1, 1), Lin(1, 0.9, 0.6, 0)); P.Spawn(S); } }); };
				P.Emit(MoveTemp(E)); });
	}
	else if (Style == TEXT("bubbles"))   // a froth of bubbles rising round you, popping as they go
	{
		FPEmitter E; E.X = X; E.Y = 0.1; E.Z = Z; E.Life = 0.8;
		E.Tick = [this, X, Z, K](FPEmitter& Em, double Dt) { for (Em.N += 150 * Dt; Em.N >= 1; Em.N--) { const double A = Rnd() * 6.28, R = PRnd(0.1, 0.8) * K;
			FPSpawn S = Sp(X + FMath::Cos(A) * R, PRnd(0.05, 0.5), Z + FMath::Sin(A) * R, PRnd(1.0, 1.8), PT::Bubble); S.bAlpha = true;
			S.Vel(PRnd(-0.2, 0.2), PRnd(0.5, 1.3) * K, PRnd(-0.2, 0.2)); S.Size = PRnd(0.1, 0.24) * K; S.Size1 = 0.2 * K; S.Spin = PRnd(-1, 1); S.Flutter = 1.4;
			S.Cols(Lin(0.85, 0.95, 1, 0.9), Lin(0.75, 0.9, 1, 0.5)); S.Drag = 0.4; P.Spawn(S); } };
		P.Emit(MoveTemp(E));
		for (const double Ms : {0.7, 1.0, 1.3, 1.6})
			Later(Ms, [this, X, Z, K]() { for (int32 I = 0; I < 6; I++) { const double A = Rnd() * 6.28, R = PRnd(0.2, 0.9) * K;
				FPSpawn S = Sp(X + FMath::Cos(A) * R, PRnd(0.8, 2.0) * K, Z + FMath::Sin(A) * R, 0.22, PT::Ring); S.Size = 0.08; S.Size1 = 0.3;
				S.Cols(Lin(0.9, 0.97, 1, 0.9), Lin(0.8, 0.95, 1, 0)); P.Spawn(S); } });
		Ring(Floor, Pcol(TEXT("#9fe3ff")), 1.3 * K, true, 0.5);
	}
	else if (Style == TEXT("coins"))   // a gold flash, then coins rain down spinning and bounce on the court
	{
		{ FPSpawn S = Sp(X, 1.0, Z, 0.45, PT::Glow); S.Size = 1.8 * K; S.Size1 = 0.5; S.Cols(Lin(1, 0.85, 0.35, 0.85), Lin(1, 0.7, 0.2, 0)); P.Spawn(S); }
		Ring(Floor, Pcol(TEXT("#ffd23f")), 1.6 * K, true, 0.5);
		FPEmitter E; E.X = X; E.Z = Z; E.Life = 0.9;
		E.Tick = [this, X, Z, K, bSmall](FPEmitter& Em, double Dt) { for (Em.N += 160 * Dt; Em.N >= 1; Em.N--) { const double A = Rnd() * 6.28, R = PRnd(0, 1.0) * K;
			FPSpawn S = Sp(X + FMath::Cos(A) * R, (bSmall ? 2.0 : 3.0) + PRnd(0, 0.6), Z + FMath::Sin(A) * R, PRnd(1.3, 1.8), PT::Coin); S.bAlpha = true; S.VY = PRnd(-1, 0);
			S.W = PRnd(0.15, 0.2) * (bSmall ? 0.9 : 1); S.H = PRnd(0.06, 0.2) * (bSmall ? 0.9 : 1); S.Spin = PRnd(-8, 8); S.Grav = 7;
			S.Cols(Lin(1, 0.8, 0.22), Lin(1, 0.75, 0.2, 0)); S.Drag = 0.3; P.Spawn(S); } };
		P.Emit(MoveTemp(E));
	}
	else if (Style == TEXT("shockwave"))   // two fast rings along the court, a skirt of dust, a small camera shake
	{
		Ring(Floor, Lin(1, 1, 1), 3.2 * K, true, 0.35);
		Later(0.12, [this, Floor, K]() { Ring(Floor, Pcol(TEXT("#9fd4ff")), 4.4 * K, true, 0.5); });
		for (int32 I = 0; I < 34; I++) { const double A = I / 34.0 * 6.28 + PRnd(-0.08, 0.08), V = PRnd(3, 5) * K;
			FPSpawn S = Sp(X + FMath::Cos(A) * 0.3, 0.08, Z + FMath::Sin(A) * 0.3, PRnd(0.6, 0.9), PT::Smoke); S.bAlpha = true; S.Vel(FMath::Cos(A) * V, PRnd(0.1, 0.5), FMath::Sin(A) * V);
			S.Size = 0.25; S.Size1 = 0.7; S.Spin = PRnd(-1, 1); S.Cols(Pcol(TEXT("#cfc6b4"), 0.45), Pcol(TEXT("#cfc6b4"), 0)); S.Drag = 3; P.Spawn(S); }
		FPSpawn S = Sp(X, 0.3, Z, 0.25, PT::Glow); S.Size = 1.4 * K; S.Size1 = 2.2 * K; S.Cols(Lin(0.8, 0.9, 1, 0.7), Lin(0.6, 0.8, 1, 0)); P.Spawn(S);
		if (!bSmall) Shake = FMath::Max(Shake, 0.06);
	}
	else if (Style == TEXT("lightning"))
	{
		Bolt(X + 0.3, Z, Pcol(TEXT("#9b8cff")));
		Later(0.13, [this, X, Z]() { Bolt(X - 0.4, Z + 0.2, Pcol(TEXT("#c4b8ff"))); });
		Ring(Floor, Pcol(TEXT("#9b8cff")), 2.4 * K, true, 0.55);
		if (!bSmall) Shake = FMath::Max(Shake, 0.04);
	}
	else if (Style == TEXT("royal"))   // a shower of gold: confetti, glinting stars, a golden ring and a column of light
	{
		Confetti(X, Z, {Pcol(TEXT("#ffd23f")), Pcol(TEXT("#ffe9a6")), Pcol(TEXT("#f4c542")), Pcol(TEXT("#ffffff")), Pcol(TEXT("#e2a821"))}, bSmall ? 3 : 4.5, 150, 1);
		Ring(Floor, Pcol(TEXT("#ffd23f")), 2.0 * K, true, 0.8);
		for (int32 I = 0; I < 60; I++) { FPSpawn S = Sp(X + PRnd(-0.35, 0.35), PRnd(0, 0.4), Z + PRnd(-0.35, 0.35), PRnd(0.9, 1.7), I % 3 ? PT::Glow : PT::Star);
			S.VY = PRnd(1, 3.2); S.Size = PRnd(0.12, 0.28); S.Size1 = 0.02; S.Twinkle = I % 3 ? 0 : 20; S.Cols(Lin(1, 0.85, 0.4, 0.9), Lin(1, 0.7, 0.2, 0)); S.Drag = 0.6; P.Spawn(S); }
		FPSpawn S = Sp(X, 0.9, Z, 0.9, PT::Glow); S.W = 1.2 * K; S.H = 3.2 * K; S.Size1 = 0.4; S.Rot = 0; S.Cols(Lin(1, 0.85, 0.45, 0.35), Lin(1, 0.75, 0.3, 0)); P.Spawn(S);
	}
}

// ---------------------------------------------------------------- walkouts (fx.js cosWalkEmit, 40 times a second)
void FDinkCosFX::Walk(double Dt, const FString& St, double X, double Z, const FLinearColor& Shirt)
{
	WalkAcc += Dt; if (WalkAcc < 1.0 / 40) return; WalkAcc = 0;
	auto RingAt = [X, Z](double Rad, double Y) { const double Th = Rnd() * PI * 2; return FVector3d(X + FMath::Cos(Th) * Rad, Y, Z + FMath::Sin(Th) * Rad); };
	auto At = [](const FVector3d& Q, double Life, int32 Tex) { return Sp(Q.X, Q.Y, Q.Z, Life, Tex); };
	if (St == TEXT("smoke"))   // thick billowing smoke rolling round the feet and rising
	{
		if (Rnd() < 0.7) { const FVector3d Q = RingAt(PRnd(0.35, 0.7), 0.05); FPSpawn S = At(Q, PRnd(1.4, 2.0), PT::Smoke); S.bAlpha = true;
			S.Vel((Q.X - X) * 0.5, PRnd(0.25, 0.55), (Q.Z - Z) * 0.5); S.Size = PRnd(0.25, 0.35); S.Size1 = PRnd(0.75, 1.05); S.Spin = PRnd(-0.6, 0.6); S.Drag = 0.6;
			S.Cols(Pcol(TEXT("#c4c8d2"), 0.26), Pcol(TEXT("#9a9ea8"), 0)); P.Spawn(S); }
	}
	else if (St == TEXT("sparkles"))   // twinkling stars drifting up round the body
	{
		for (int32 K = 0; K < 2; K++) { FPSpawn S = At(RingAt(PRnd(0.3, 0.6), PRnd(0.1, 1.8)), PRnd(0.8, 1.4), PT::Star); S.VY = PRnd(0.2, 0.6); S.Size = PRnd(0.08, 0.15);
			S.Size1 = 0.02; S.Spin = PRnd(-3, 3); S.Twinkle = PRnd(10, 20); S.Cols(Rnd() < 0.5 ? Lin(1, 0.92, 0.55) : Lin(1, 1, 1), Lin(1, 0.85, 0.4, 0)); P.Spawn(S); }
		if (Rnd() < 0.4) { FPSpawn S = At(RingAt(PRnd(0.2, 0.5), PRnd(0.2, 1.6)), 1.2, PT::Glow); S.VY = 0.3; S.Size = 0.12; S.Size1 = 0.02; S.Cols(Lin(1, 0.9, 0.6, 0.7), Lin(1, 0.8, 0.4, 0)); P.Spawn(S); }
	}
	else if (St == TEXT("flames"))   // a ring of fire round the feet: flame tongues, embers, a little smoke
	{
		for (int32 K = 0; K < 4; K++) { FPSpawn S = At(RingAt(PRnd(0.42, 0.58), 0.02), PRnd(0.45, 0.75), PT::Flame); S.bAlpha = true; S.VY = PRnd(0.9, 1.6); S.Rot = 0;
			S.W = PRnd(0.16, 0.24); S.H = PRnd(0.3, 0.42); S.Size1 = 0.04; S.Cols(Lin(1, 0.62, 0.12, 0.95), Lin(0.85, 0.1, 0.02, 0)); P.Spawn(S); }
		if (Rnd() < 0.5) { FPSpawn S = At(RingAt(PRnd(0.42, 0.58), 0.06), PRnd(0.3, 0.5), PT::Flame); S.VY = PRnd(0.6, 1.2); S.Rot = 0; S.W = 0.1; S.H = 0.18; S.Size1 = 0.02;
			S.Cols(Lin(1, 0.85, 0.45, 0.7), Lin(1, 0.4, 0.05, 0)); P.Spawn(S); }
		if (Rnd() < 0.5) { FPSpawn S = At(RingAt(0.5, 0.1), PRnd(0.8, 1.3), PT::Ember); S.Vel(PRnd(-0.3, 0.3), PRnd(1.2, 2.2), PRnd(-0.3, 0.3)); S.Size = 0.04; S.Size1 = 0.01;
			S.Cols(Lin(1, 0.7, 0.2), Lin(1, 0.2, 0, 0)); S.Flutter = 2; P.Spawn(S); }
		if (Rnd() < 0.15) { FPSpawn S = At(RingAt(0.5, 0.5), 1.4, PT::Smoke); S.bAlpha = true; S.VY = 0.6; S.Size = 0.3; S.Size1 = 1.0; S.Cols(Pcol(TEXT("#2a2420"), 0.25), Pcol(TEXT("#2a2420"), 0)); P.Spawn(S); }
	}
	else if (St == TEXT("aura"))   // a column of light in the top's colour: rising motes, soft glows, pulses at the feet
	{
		for (int32 K = 0; K < 3; K++) { FPSpawn S = At(RingAt(PRnd(0.25, 0.5), PRnd(0, 0.6)), PRnd(1.0, 1.6), PT::Glow); S.VY = PRnd(0.7, 1.4); S.Size = PRnd(0.08, 0.16); S.Size1 = 0.02;
			S.Cols(Phot(Shirt, 0.35, 0.95), Pcol(Shirt, 0)); P.Spawn(S); }
		if (Rnd() < 0.25) { FPSpawn S = At(RingAt(PRnd(0, 0.2), PRnd(0.2, 1.4)), 1.0, PT::Glow); S.VY = 0.2; S.Size = 0.9; S.Size1 = 1.2; S.Cols(Pcol(Shirt, 0.12), Pcol(Shirt, 0)); P.Spawn(S); }
		if (Rnd() < 0.06) Ring(FVector3d(X, 0, Z), Shirt, 1.3, true, 0.8);
	}
	else if (St == TEXT("storm"))   // a dark storm cloud swirling round, crackling sparks, now and then a strike
	{
		if (Rnd() < 0.6) { const FVector3d Q = RingAt(PRnd(0.4, 0.9), PRnd(0.05, 0.4)); FPSpawn S = At(Q, PRnd(1.2, 1.8), PT::Smoke); S.bAlpha = true;
			S.Vel(-(Q.Z - Z) * 1.2, PRnd(0.1, 0.3), (Q.X - X) * 1.2); S.Size = 0.4; S.Size1 = 1.0; S.Spin = PRnd(-1, 1); S.Cols(Pcol(TEXT("#6c6488"), 0.35), Pcol(TEXT("#4a4466"), 0)); P.Spawn(S); }
		if (Rnd() < 0.35) { FPSpawn S = At(RingAt(PRnd(0.3, 0.7), PRnd(0.2, 1.2)), 0.14, PT::Glow); S.Size = PRnd(0.3, 0.6); S.Size1 = 0.1; S.Cols(Lin(0.6, 0.55, 1, 0.5), Lin(0.5, 0.4, 1, 0)); P.Spawn(S); }
		if (Rnd() < 0.8) { const FVector3d D = PDir(); FPSpawn S = At(RingAt(0.5, PRnd(0.1, 0.5)), 0.15, PT::Spark); S.Vel(D.X * 2, FMath::Abs(D.Y) * 2, D.Z * 2); S.W = 0.05; S.H = 0.015;
			S.Stretch = 0.04; S.Cols(Lin(0.85, 0.85, 1), Lin(0.55, 0.4, 1, 0)); P.Spawn(S); }
		if (Rnd() < 0.05) Bolt(X + PRnd(-1, 1), Z + PRnd(-1, 1), Pcol(TEXT("#9b8cff")));
	}
	else if (St == TEXT("petals"))   // blossom petals swirling round you
	{
		for (int32 K = 0; K < 2; K++) { const FVector3d Q = RingAt(PRnd(0.35, 0.8), PRnd(0.2, 1.8)); const double V = PRnd(0.6, 1.1), W = Rnd();
			FPSpawn S = At(Q, PRnd(1.2, 1.8), PT::Petal); S.bAlpha = true; S.Vel(-(Q.Z - Z) * V, PRnd(-0.15, 0.25), (Q.X - X) * V); S.W = PRnd(0.07, 0.09); S.H = PRnd(0.11, 0.15);
			S.Size1 = 0.06; S.Spin = PRnd(-3, 3); S.Flutter = 2; S.Cols(W < 0.35 ? Lin(1, 0.93, 0.96) : W < 0.75 ? Lin(1, 0.66, 0.8) : Lin(0.98, 0.5, 0.7), Lin(1, 0.75, 0.85, 0)); S.Drag = 0.6; P.Spawn(S); }
	}
	else if (St == TEXT("ice"))   // a frost ring at your feet, ice crystals rising, a cold mist
	{
		for (int32 K = 0; K < 2; K++) { FPSpawn S = At(RingAt(PRnd(0.3, 0.6), PRnd(0, 0.4)), PRnd(0.8, 1.3), PT::Star); S.VY = PRnd(0.4, 1.0); S.Size = PRnd(0.08, 0.14); S.Size1 = 0.02;
			S.Spin = PRnd(-3, 3); S.Twinkle = 18; S.Cols(Phot(TEXT("#bfe8ff"), 0.4, 1), Pcol(TEXT("#7fc8ff"), 0)); S.Drag = 0.5; P.Spawn(S); }
		if (Rnd() < 0.35) { const FVector3d Q = RingAt(PRnd(0.3, 0.7), 0.05); FPSpawn S = At(Q, PRnd(1.2, 1.6), PT::Smoke); S.bAlpha = true; S.Vel((Q.X - X) * 0.3, 0.08, (Q.Z - Z) * 0.3);
			S.Size = 0.3; S.Size1 = 0.8; S.Cols(Pcol(TEXT("#e6f6ff"), 0.35), Pcol(TEXT("#e6f6ff"), 0)); S.Drag = 0.8; P.Spawn(S); }
		if (Rnd() < 0.06) Ring(FVector3d(X, 0, Z), Pcol(TEXT("#a8e0ff")), 1.4, true, 0.9);
	}
	else if (St == TEXT("pixel"))   // square pixels rising round you in your shirt colour
	{
		for (int32 K = 0; K < 3; K++) { const double S0 = PRnd(0.06, 0.095), R = Rnd(); FPSpawn S = At(RingAt(PRnd(0.25, 0.6), PRnd(0, 0.9)), PRnd(0.8, 1.2), PT::Confetti);
			S.bAlpha = true; S.VY = PRnd(0.6, 1.3); S.Rot = 0; S.W = S0; S.H = S0 * 1.9; S.Size1 = S0 * 0.4;
			S.Cols(R < 0.2 ? Lin(1, 1, 1) : R < 0.6 ? Pcol(Shirt, 1) : Phot(Shirt, 0.45, 1), Pcol(Shirt, 0)); P.Spawn(S); }
	}
}

// ---------------------------------------------------------------- auras (aura.js)
bool FDinkCosFX::HasAura(const FString& S)
{
	return S == TEXT("golddust") || S == TEXT("frost") || S == TEXT("shadow") || S == TEXT("electric") || S == TEXT("rainbow") || S == TEXT("ember");
}

// a spawn kept under H: its start height and upward speed are capped so y can't pass H within its life
void FDinkCosFX::AuraSpawn(FPSpawn O, double H, double Cap)
{
	const double Life = O.Life > 0 ? O.Life : 1, Up = FMath::Max(0.0, -O.Grav), Lim = Cap > 0 ? Cap : H;
	O.Y = FMath::Min(O.Y, Lim - 0.03);
	const double Top = O.Y + FMath::Max(0.0, O.VY) * Life + 0.5 * Up * Life * Life;
	if (Top > Lim) O.VY = FMath::Max(0.0, (Lim - O.Y - 0.5 * Up * Life * Life) / Life);
	P.Spawn(O);
}

void FDinkCosFX::AuraHaze(FAura& St, double X, double Z, double H, double Dt, const FLinearColor& Col, double A)
{
	St.Hz += 9 * Dt;
	for (; St.Hz >= 1; St.Hz--)
	{
		const double An = Rnd() * 6.2832, R = PRnd(0.2, 0.45);
		FPSpawn S = Sp(X + FMath::Cos(An) * R, PRnd(0.12, H * 0.5), Z + FMath::Sin(An) * R, PRnd(0.8, 1.1), PT::Smoke); S.bAlpha = true;
		S.VY = PRnd(0.08, 0.25); S.Rot = Rnd() * 6.28; S.Spin = PRnd(-0.6, 0.6); S.Size = PRnd(0.34, 0.46); S.Size1 = 0.56;
		S.Cols(Pcol(Col, A * 1.8), Pcol(Col, 0)); S.Drag = 0.5;
		AuraSpawn(S, H, H * 0.6);
	}
}

void FDinkCosFX::AuraHide(int32 Slot)
{
	if (Slot >= 0 && Slot < 5 && Auras[Slot].C) Auras[Slot].C->SetVisibility(false);
}

void FDinkCosFX::AuraAt(int32 Slot, const FString& Style, double X, double Z, double H, double Dt, bool bLow)
{
	if (Slot < 0 || Slot >= 5) return;
	FAura& St = Auras[Slot];
	if (!HasAura(Style)) { AuraHide(Slot); return; }
	St.T += Dt;
	// the ground ring (aura.js AURAS[*].ring)
	const bool bShadow = Style == TEXT("shadow");
	const FLinearColor RingCol = Style == TEXT("golddust") ? Pcol(TEXT("#ffcf4a")) : Style == TEXT("frost") ? Pcol(TEXT("#a8dcff")) : bShadow ? Pcol(TEXT("#140a1e"))
		: Style == TEXT("electric") ? Pcol(TEXT("#7fb4ff")) : Style == TEXT("ember") ? Pcol(TEXT("#ff7a2a")) : Hsl(Frac(St.T * 0.25), 1, 0.6);
	const double RingA = Style == TEXT("golddust") ? 0.32 : Style == TEXT("frost") ? 0.4 : bShadow ? 0.55 : Style == TEXT("electric") ? 0.36 : Style == TEXT("ember") ? 0.4 : 0.42;
	if (!St.C || St.bAlphaMat != bShadow)
	{
		if (St.C) St.C->DestroyComponent();
		St.C = Plane(bShadow ? RingAlpha : RingAdd, St.M); St.bAlphaMat = bShadow;
		if (St.M && AuraTex) St.M->SetTextureParameterValue(TEXT("Tex"), AuraTex);
	}
	St.Style = Style;
	const double Pulse = 1 + 0.06 * FMath::Sin(St.T * 3.1), Sz = pickle::AURA_R * 2.2 * Pulse;
	St.C->SetWorldLocationAndRotation(L(FVector3d(X, 0.012, Z)), FRotator(0, FMath::RadiansToDegrees(St.T * 0.6), 0));
	St.C->SetWorldScale3D(FVector(Sz, Sz, 1));
	if (St.M) { St.M->SetVectorParameterValue(TEXT("Color"), RingCol); St.M->SetScalarParameterValue(TEXT("Opacity"), float(RingA * (0.85 + 0.15 * FMath::Sin(St.T * 2.3)))); }
	St.C->SetVisibility(true);
	if (bLow) return;   // (Low quality: the ring only)

	auto Count = [&St, Dt](double Rate) { St.Acc += Rate * Dt; const int32 N = int32(St.Acc); St.Acc -= N; return FMath::Min(N, 6); };
	auto Around = [X, Z](double R0, double R1, double Y0, double Y1, double* OutA = nullptr) {
		const double A = Rnd() * 6.2832, R = PRnd(R0, R1); if (OutA) *OutA = A; return FVector3d(X + FMath::Cos(A) * R, PRnd(Y0, Y1), Z + FMath::Sin(A) * R); };
	if (Style == TEXT("golddust"))   // glittering motes drifting up
	{
		AuraHaze(St, X, Z, H, Dt, Pcol(TEXT("#ffd45a")), 0.16);
		for (int32 N = Count(20); N--;) { const FVector3d Q = Around(0.15, 0.5, 0.05, H * 0.85); FPSpawn S = Sp(Q.X, Q.Y, Q.Z, PRnd(0.6, 1.0), PT::Star);
			S.VY = PRnd(0.1, 0.35); S.Size = PRnd(0.09, 0.15); S.Size1 = 0.04; S.Twinkle = 14; S.Cols(Phot(TEXT("#ffd45a"), 0.45, 1), Pcol(TEXT("#ffb020"), 0)); S.Drag = 0.8; S.Spin = PRnd(-3, 3);
			AuraSpawn(S, H); }
	}
	else if (Style == TEXT("frost"))   // snowflakes swirling round the feet
	{
		AuraHaze(St, X, Z, H, Dt, Pcol(TEXT("#d2efff")), 0.2);
		for (int32 N = Count(18); N--;) { double A; const FVector3d Q = Around(0.35, 0.55, 0.04, FMath::Min(H, pickle::AURA_LOW) * 0.45, &A); const double V = PRnd(0.6, 1.0);
			FPSpawn S = Sp(Q.X, Q.Y, Q.Z, PRnd(0.7, 1.0), PT::Star); S.Vel(-FMath::Sin(A) * V, PRnd(0.15, 0.4) * (H > pickle::AURA_LOW + 0.1 ? 2 : 1), FMath::Cos(A) * V);
			S.Size = PRnd(0.09, 0.13); S.Size1 = 0.05; S.Spin = PRnd(-4, 4); S.Flutter = 1.5; S.Cols(Phot(TEXT("#cfeeff"), 0.4, 0.95), Pcol(TEXT("#8fd0ff"), 0)); S.Drag = 1.2;
			AuraSpawn(S, H); }
	}
	else if (bShadow)   // dark thin wisps
	{
		AuraHaze(St, X, Z, H, Dt, Pcol(TEXT("#1a0b26")), 0.22);
		for (int32 N = Count(15); N--;) { const FVector3d Q = Around(0.2, 0.45, 0.03, 0.25); FPSpawn S = Sp(Q.X, Q.Y, Q.Z, PRnd(0.7, 0.95), PT::Smoke); S.bAlpha = true;
			S.Vel(PRnd(-0.1, 0.1), PRnd(0.5, 0.9), PRnd(-0.1, 0.1)); S.W = PRnd(0.14, 0.2); S.H = PRnd(0.3, 0.44); S.Size1 = 0.36; S.Rot = 0;
			S.Cols(Lin(0.05, 0.02, 0.09, 0.62), Lin(0.02, 0, 0.04, 0)); S.Drag = 0.5; AuraSpawn(S, H); }
	}
	else if (Style == TEXT("electric"))   // small arcs crackling round the legs + sparks
	{
		AuraHaze(St, X, Z, H, Dt, Pcol(TEXT("#7fb0ff")), 0.16);
		St.Arc -= Dt;
		if (St.Arc <= 0)
		{
			St.Arc = PRnd(0.35, 0.6);
			const double A = Rnd() * 6.2832, R = PRnd(0.25, 0.4), Top = FMath::Min(H - 0.05, PRnd(0.35, 0.8) * (H > pickle::AURA_LOW + 0.1 ? H * 0.7 : H)), B = A + PRnd(0.6, 1.4);
			BoltMesh(BoltPath(FVector3d(X + FMath::Cos(A) * R, 0.03, Z + FMath::Sin(A) * R), FVector3d(X + FMath::Cos(B) * R * 0.7, Top, Z + FMath::Sin(B) * R * 0.7), 0.06, 0.07),
				0.006, Pcol(TEXT("#6fa8ff")));
		}
		for (int32 N = Count(10); N--;) { const FVector3d Q = Around(0.2, 0.45, 0.05, H * 0.6); FPSpawn S = Sp(Q.X, Q.Y, Q.Z, PRnd(0.18, 0.32), PT::Spark);
			S.Vel(PRnd(-1, 1), PRnd(0.2, 1.0), PRnd(-1, 1)); S.Size = PRnd(0.06, 0.09); S.Size1 = 0.02; S.Stretch = 0.04;
			S.Cols(Phot(TEXT("#9cc4ff"), 0.5, 1), Pcol(TEXT("#4a7cff"), 0)); S.Drag = 3; AuraSpawn(S, H); }
	}
	else if (Style == TEXT("rainbow"))   // a hue-cycling ring + a few glow motes
	{
		AuraHaze(St, X, Z, H, Dt, Hsl(Frac(St.T * 0.25 + 0.1), 1, 0.65), 0.16);
		for (int32 N = Count(10); N--;) { const FVector3d Q = Around(0.3, 0.55, 0.05, H * 0.5); const FLinearColor C = Hsl(Frac(St.T * 0.25 + Rnd() * 0.3), 1, 0.6);
			FPSpawn S = Sp(Q.X, Q.Y, Q.Z, PRnd(0.7, 1.0), PT::Glow); S.VY = PRnd(0.2, 0.5); S.Size = PRnd(0.12, 0.18); S.Size1 = 0.04; S.Cols(Pcol(C, 0.9), Pcol(C, 0)); S.Drag = 0.6;
			AuraSpawn(S, H); }
	}
	else if (Style == TEXT("ember"))   // sparks rising off a warm glow ring
	{
		AuraHaze(St, X, Z, H, Dt, Pcol(TEXT("#ff8a3a")), 0.18);
		for (int32 N = Count(30); N--;) { const FVector3d Q = Around(0.2, 0.5, 0.03, 0.2); FPSpawn S = Sp(Q.X, Q.Y, Q.Z, PRnd(0.6, 1.0), PT::Ember);
			S.Vel(PRnd(-0.15, 0.15), PRnd(0.7, 1.6), PRnd(-0.15, 0.15)); S.Size = PRnd(0.07, 0.11); S.Size1 = 0.025; S.Flutter = 1.2;
			S.Cols(Phot(TEXT("#ffa040"), 0.55, 1), Pcol(TEXT("#ff3a00"), 0)); S.Drag = 0.4; AuraSpawn(S, H); }
	}
}

// ---------------------------------------------------------------- per frame
void FDinkCosFX::Update(double Dt)
{
	Clock += Dt;
	for (int32 I = 0; I < Laters.Num();)
		if (Laters[I].At <= Clock) { FLater Lt = MoveTemp(Laters[I]); Laters.RemoveAt(I); if (Lt.Gen == Gen) Lt.Fn(); }
		else I++;
	P.Update(Dt);
	for (int32 I = Bolts.Num() - 1; I >= 0; I--) if ((Bolts[I].Life -= Dt) <= 0) Bolts.RemoveAtSwap(I);
	for (FRing& R : Rings)
	{
		if (R.Life <= 0) { if (R.C && R.C->IsVisible()) R.C->SetVisibility(false); continue; }
		R.Life -= Dt / R.Max;
		const double K = 1 - FMath::Max(0.0, R.Life), S = R.Size * (0.15 + 0.85 * (1 - (1 - K) * (1 - K))) * 2.2;
		R.C->SetWorldScale3D(FVector(S, S, 1));
		if (R.M) R.M->SetScalarParameterValue(TEXT("Opacity"), float(FMath::Max(0.0, R.Life) * 0.9));
	}
}

void FDinkCosFX::Draw(const FVector& CamPos, const FRotator& CamRot)
{
	CamAt = CamPos;
	for (FRing& R : Rings)
		if (R.Life > 0 && R.C)
			R.C->SetWorldLocationAndRotation(L(R.At), R.bFlat ? FRotator::ZeroRotator
				: FRotationMatrix::MakeFromZY(-CamRot.Vector(), FRotationMatrix(CamRot).GetUnitAxis(EAxis::Y)).Rotator());
	if (BoltC)
	{
		TArray<FTransform> X; TArray<float> D;
		for (const FBolt& B : Bolts)
		{
			const double O = FMath::Max(0.0, B.Life / 0.45);
			for (int32 Pass = 0; Pass < 2; Pass++)   // the coloured glow (3x thicker, half bright), then the white core
			{
				const double R = Pass == 0 ? B.R * 3 : B.R;
				const FLinearColor C = Pass == 0 ? B.Col * float(0.5 * O) : FLinearColor::White * float(0.9 * O);
				for (int32 I = 0; I + 1 < B.Pts.Num(); I++)
				{
					const FVector A = L(B.Pts[I]), E = L(B.Pts[I + 1]), Dir = E - A;
					if (Dir.SizeSquared() < 1) continue;
					X.Add(FTransform(FRotationMatrix::MakeFromZ(Dir.GetSafeNormal()).ToQuat(), (A + E) * 0.5, FVector(R * 2, R * 2, Dir.Size() / 100.0)));
					D.Append({C.R, C.G, C.B});
				}
			}
		}
		const int32 Have = BoltC->GetInstanceCount();
		if (X.Num() > Have) { TArray<FTransform> Extra; Extra.Init(FTransform(FQuat::Identity, FVector(0, 0, -1e5), FVector(1e-4)), X.Num() - Have); BoltC->AddInstances(Extra, false, true, false); }
		while (X.Num() < BoltC->GetInstanceCount()) { X.Add(FTransform(FQuat::Identity, FVector(0, 0, -1e5), FVector(1e-4))); D.Append({0.f, 0.f, 0.f}); }
		if (X.Num())
		{
			const int32 Cnt = FMath::Min(X.Num(), BoltC->PerInstanceSMData.Num());   // (start, last instance inclusive)
			if (Cnt > 0)
			{
				BoltC->BatchUpdateInstancesTransforms(0, TArrayView<const FTransform>(X.GetData(), Cnt), true, false, true);
				BoltC->SetCustomData(0, Cnt - 1, TArrayView<const float>(D.GetData(), Cnt * 3), false);
			}
			BoltC->MarkRenderStateDirty();
		}
	}
	P.Draw(CamPos, CamRot);
}
