#include "DinkParticles.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/Actor.h"
#include "Materials/MaterialInterface.h"

namespace
{
FVector U(const FVector3d& P) { return FVector(-P.Z * 100.0, P.X * 100.0, P.Y * 100.0); }   // game (x, y, z) m -> UE cm
FVector UDir(const FVector3d& V) { return FVector(-V.Z, V.X, V.Y); }
constexpr int32 NData = 5;   // per instance: atlas cell, r, g, b, a
}

FLinearColor Pcol(const TCHAR* Hex, double A) { FLinearColor C = FLinearColor::FromSRGBColor(FColor::FromHex(Hex)); C.A = float(A); return C; }
FLinearColor Pcol(const FLinearColor& L, double A) { FLinearColor C = L; C.A = float(A); return C; }
FLinearColor Phot(const TCHAR* Hex, double K, double A) { return Phot(Pcol(Hex, 1), K, A); }
FLinearColor Phot(const FLinearColor& L, double K, double A)
{
	FLinearColor C = L + (FLinearColor::White - L) * float(K); C.A = float(A); return C;
}
FLinearColor Lin(double R, double G, double B, double A) { return FLinearColor(float(R), float(G), float(B), float(A)); }
FLinearColor Hsl(double H, double S, double L, double A)
{
	// three.js Color.setHSL: the hsl is in sRGB, the colour is stored linear
	H = H - FMath::FloorToDouble(H);
	auto Hue = [](double P, double Q, double T) { if (T < 0) T += 1; if (T > 1) T -= 1; if (T < 1.0 / 6) return P + (Q - P) * 6 * T;
		if (T < 0.5) return Q; if (T < 2.0 / 3) return P + (Q - P) * 6 * (2.0 / 3 - T); return P; };
	double R = L, G = L, B = L;
	if (S > 0) { const double Q = L <= 0.5 ? L * (1 + S) : L + S - L * S, P = 2 * L - Q; R = Hue(P, Q, H + 1.0 / 3); G = Hue(P, Q, H); B = Hue(P, Q, H - 1.0 / 3); }
	FLinearColor C = FLinearColor::FromSRGBColor(FLinearColor(float(R), float(G), float(B)).ToFColor(false)); C.A = float(A); return C;
}
FVector3d PDir()
{
	const double Th = FMath::FRand() * 6.2832, Z = FMath::FRand() * 2 - 1, R = FMath::Sqrt(FMath::Max(0.0, 1 - Z * Z));
	return FVector3d(R * FMath::Cos(Th), Z, R * FMath::Sin(Th));
}

void FDinkPFX::Build(AActor* Owner, USceneComponent* Parent)
{
	UStaticMesh* Plane = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Plane.Plane"));
	const TCHAR* Mats[2] = {TEXT("/Game/Dink/Materials/M_Particle.M_Particle"), TEXT("/Game/Dink/Materials/M_ParticleAlpha.M_ParticleAlpha")};
	for (int32 K = 0; K < 2; K++)
	{
		FPool& Pool = Pools[K];
		Pool.Max = K == 0 ? 4000 : 2000;   // (the browser's pool sizes)
		UMaterialInterface* M = LoadObject<UMaterialInterface>(nullptr, Mats[K]);
		if (!M || !Plane) { UE_LOG(LogTemp, Warning, TEXT("DINK particles: %s missing (run Tools/import_audio_fx.py)"), Mats[K]); continue; }
		UInstancedStaticMeshComponent* C = NewObject<UInstancedStaticMeshComponent>(Owner);
		C->SetStaticMesh(Plane);
		C->SetMaterial(0, M);
		C->NumCustomDataFloats = NData;
		C->SetMobility(EComponentMobility::Movable);
		C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		C->SetCastShadow(false);
		C->SetTranslucentSortPriority(K == 0 ? 3 : 2);   // (renderOrder: light over matter)
		C->RegisterComponent();
		C->AttachToComponent(Parent, FAttachmentTransformRules::KeepWorldTransform);
		Owner->AddInstanceComponent(C);
		Pool.C = C;
	}
}

void FDinkPFX::Spawn(const FPSpawn& O)
{
	FPool& Pool = Pools[O.bAlpha ? 1 : 0];
	if (!Pool.C || Pool.P.Num() >= Pool.Max) return;
	FPart& P = Pool.P.AddDefaulted_GetRef();
	P.P = FVector3d(O.X, O.Y, O.Z); P.V = FVector3d(O.VX, O.VY, O.VZ);
	P.Life = O.Life > 0 ? O.Life : 1; P.Age = 0;
	const double W0 = O.W >= 0 ? O.W : O.Size >= 0 ? O.Size : 0.1, H0 = O.H >= 0 ? O.H : W0;
	const double K1 = O.Size1 >= 0 ? O.Size1 / (O.Size >= 0 ? O.Size : W0) : O.Grow >= 0 ? O.Grow : 1;
	P.W0 = W0; P.H0 = H0; P.W1 = W0 * K1; P.H1 = H0 * K1;
	P.C0 = O.C0; P.C1 = O.bC1 ? O.C1 : FLinearColor(O.C0.R, O.C0.G, O.C0.B, 0.f);
	P.Rot = O.Rot > -1e8 ? O.Rot : FMath::FRand() * 6.28; P.Rv = O.Spin; P.Grav = O.Grav; P.Drag = O.Drag;
	P.Tex = O.Tex; P.Str = O.Stretch; P.Flut = O.Flutter; P.Tw = O.Twinkle;
}

void FDinkPFX::Emit(FPEmitter E) { E.Age = 0; Emitters.Add(MoveTemp(E)); }

void FDinkPFX::Quad(bool bAlpha, const FVector& C, const FVector& A, const FVector& B, const FLinearColor& Col, int32 Tex)
{
	FPool& Pool = Pools[bAlpha ? 1 : 0];
	if (Pool.C && Col.A > 0.002f) Pool.Q.Add({C, A, B, Col, Tex});
}

void FDinkPFX::Update(double Dt)
{
	T += Dt;
	for (int32 I = Emitters.Num() - 1; I >= 0; I--)
	{
		FPEmitter& E = Emitters[I];
		E.Age += Dt; E.VY -= E.Grav * Dt; E.X += E.VX * Dt; E.Y += E.VY * Dt; E.Z += E.VZ * Dt;
		if (E.Tick) E.Tick(E, Dt);
		if (Emitters.IsValidIndex(I) && Emitters[I].Age >= Emitters[I].Life)
		{
			FPEmitter Ended = MoveTemp(Emitters[I]);
			Emitters.RemoveAtSwap(I);
			if (Ended.Done) Ended.Done(Ended);
		}
	}
	for (FPool& Pool : Pools)
		for (int32 I = Pool.P.Num() - 1; I >= 0; I--)
		{
			FPart& P = Pool.P[I];
			if ((P.Age += Dt) >= P.Life) { Pool.P.RemoveAtSwap(I); continue; }
			const double Dr = FMath::Exp(-P.Drag * Dt), F = P.Flut;
			P.V.X *= Dr; P.V.Y = P.V.Y * Dr - P.Grav * Dt; P.V.Z *= Dr;
			if (F != 0) { P.V.X += FMath::Sin(T * 7 + I) * F * Dt; P.V.Z += FMath::Cos(T * 6 + I * 1.7) * F * Dt; }
			P.P += P.V * Dt;
			if (P.P.Y < 0.01 && P.Grav > 0) { P.P.Y = 0.01; P.V.Y *= -0.25; P.V.X *= 0.6; P.V.Z *= 0.6; }
			P.Rot += P.Rv * Dt;
		}
}

void FDinkPFX::Draw(const FVector& CamPos, const FRotator& CamRot)
{
	const FRotationMatrix CM(CamRot);
	const FVector R = CM.GetUnitAxis(EAxis::Y), Up = CM.GetUnitAxis(EAxis::Z);
	for (FPool& Pool : Pools)
	{
		if (!Pool.C) continue;
		Pool.X.Reset(); Pool.D.Reset();
		auto Put = [&Pool](const FVector& C, const FVector& A, const FVector& B, const FLinearColor& Col, int32 Tex)
		{
			// the plane is 100 units across: its X axis = A / 100 spans A; the normal is A x B (two-sided material)
			const FVector N = FVector::CrossProduct(A, B).GetSafeNormal();
			Pool.X.Add(FTransform(FMatrix(A / 100.0, B / 100.0, N, C)));
			Pool.D.Append({float(Tex), Col.R, Col.G, Col.B, Col.A});
		};
		for (int32 I = 0; I < Pool.P.Num(); I++)
		{
			const FPart& P = Pool.P[I];
			const double Uu = P.Age / P.Life, Fin = FMath::Min(1.0, P.Age / 0.04);   // (a 40 ms fade-in: no popping)
			const double Tw = P.Tw != 0 ? 0.55 + 0.45 * FMath::Sin(T * P.Tw + I * 2.3) : 1;
			FLinearColor Col = P.C0 + (P.C1 - P.C0) * float(Uu); Col.A *= float(Fin * Tw);
			const double W = (P.W0 + (P.W1 - P.W0) * Uu) * 100, H = (P.H0 + (P.H1 - P.H0) * Uu) * 100;   // cm
			FVector A, B;
			if (P.Str > 0)
			{   // a streak: along the velocity as seen on screen, longer the faster it moves
				const FVector V = UDir(P.V);
				const double Dx = FVector::DotProduct(V, R), Dy = FVector::DotProduct(V, Up), L = FMath::Sqrt(Dx * Dx + Dy * Dy);
				const double Cx = L > 1e-4 ? Dx / L : 1, Cy = L > 1e-4 ? Dy / L : 0;
				A = (R * Cx + Up * Cy) * (W + L * P.Str * 100); B = (Up * Cx - R * Cy) * H;
			}
			else
			{
				const double C = FMath::Cos(P.Rot), S = FMath::Sin(P.Rot);
				A = (R * C + Up * S) * W; B = (Up * C - R * S) * H;
			}
			Put(U(P.P) + Off, A, B, Col, P.Tex);
		}
		for (const FQuad& Q : Pool.Q) Put(Q.C, Q.A, Q.B, Q.Col, Q.Tex);
		Pool.Q.Reset();
		Flush(Pool);
	}
}

void FDinkPFX::Flush(FPool& Pool)
{
	UInstancedStaticMeshComponent* C = Pool.C;
	const int32 N = Pool.X.Num(), Have = C->GetInstanceCount();
	if (N == 0 && Have == 0) return;
	if (N > Have)
	{
		TArray<FTransform> Extra; Extra.Init(FTransform(FQuat::Identity, FVector(0, 0, -1e5), FVector(1e-4)), N - Have);
		C->AddInstances(Extra, false, true, false);
	}
	// unused instances (the pool shrank) stay, hidden: tiny and far below the court
	for (int32 I = N; I < C->GetInstanceCount(); I++)
	{
		Pool.X.Add(FTransform(FQuat::Identity, FVector(0, 0, -1e5), FVector(1e-4)));
		Pool.D.Append({0.f, 0.f, 0.f, 0.f, 0.f});
	}
	// (only as many as the component really holds: the very first frame it can still be empty)
	const int32 Cnt = FMath::Min(Pool.X.Num(), C->PerInstanceSMData.Num());
	if (Cnt <= 0) return;
	C->BatchUpdateInstancesTransforms(0, TArrayView<const FTransform>(Pool.X.GetData(), Cnt), true, false, true);
	C->SetCustomData(0, Cnt - 1, TArrayView<const float>(Pool.D.GetData(), Cnt * 5), false);   // (start, last instance inclusive)
	C->MarkRenderStateDirty();
}

void FDinkPFX::Clear()
{
	for (FPool& Pool : Pools) { Pool.P.Reset(); Pool.Q.Reset(); }
	Emitters.Reset();
}

void FDinkPFX::Components(TArray<UPrimitiveComponent*>& Out) const
{
	for (const FPool& Pool : Pools) if (Pool.C) Out.Add(Pool.C);
}
