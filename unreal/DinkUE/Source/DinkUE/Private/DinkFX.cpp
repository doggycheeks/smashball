#include "DinkFX.h"

#include "Components/AudioComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Sound/SoundAttenuation.h"
#include "Sound/SoundWave.h"

#include "pickle/game/matchflow.h"
#include "pickle/physics.h"

using namespace pickle;

namespace
{
FVector U(const V3& P) { return FVector(-P.z * 100.0, P.x * 100.0, P.y * 100.0); }
FVector UV(double X, double Y, double Z) { return U(V3{X, Y, Z}); }
double Rnd() { return FMath::FRand(); }
FLinearColor Hex(const TCHAR* H) { return FLinearColor::FromSRGBColor(FColor::FromHex(H)); }
// the browser's default volumes (settings.js: volMaster 0.8, volSfx 0.9, volAmb 0.7, volMusic 0.5; music x0.7 in a match)
constexpr float MASTER = 0.8f, SFX = 0.9f, AMB = 0.9f * 0.7f;
float MusicVol(bool bInGame) { return 0.5f * (bInGame ? 0.7f : 1.f) * 0.9f; }
float AmbGain(const FString& Name) { return Name == TEXT("amb_crowd") ? 0.55f : 1.f; }   // the bed is louder than the browser's murmur
constexpr double FX_G = 9.8;
}

void FDinkFX::Build(AActor* InOwner, USceneComponent* Parent)
{
	Owner = InOwner;
	Atten = NewObject<USoundAttenuation>(GetTransientPackage());
	Atten->AddToRoot();
	Atten->Attenuation.bAttenuate = true;
	Atten->Attenuation.bSpatialize = true;
	Atten->Attenuation.AttenuationShapeExtents = FVector(1500, 0, 0);   // full volume across the court, fading over 50 m
	Atten->Attenuation.FalloffDistance = 5000;

	UMaterialInterface* Glow = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_Glow.M_Glow"));
	UMaterialInterface* Ring = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_Ring.M_Ring"));
	UMaterialInterface* Lit = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	if (!Glow || !Ring) UE_LOG(LogTemp, Warning, TEXT("DINK fx: M_Glow / M_Ring missing (run Tools/import_audio_fx.py)"));
	if (Glow)
	{
		for (int I = 0; I < TRAIL_N; I++)
		{
			UMaterialInstanceDynamic* M = nullptr;
			TrailC.Add(Shape(Parent, TEXT("/Engine/BasicShapes/Cylinder.Cylinder"), Glow, M));
			M->SetVectorParameterValue(TEXT("Color"), FLinearColor(1.f, 0.95f, 0.7f));
			TrailM.Add(M);
		}
		Sparks.SetNum(48);
		for (FPart& P : Sparks) P.C = Shape(Parent, TEXT("/Engine/BasicShapes/Sphere.Sphere"), Glow, P.M);
	}
	if (Lit)
	{
		Confetti.SetNum(90);
		for (FPart& P : Confetti) P.C = Shape(Parent, TEXT("/Engine/BasicShapes/Cube.Cube"), Lit, P.M);
	}
	if (Ring) Land = Shape(Parent, TEXT("/Engine/BasicShapes/Plane.Plane"), Ring, LandM);
	if (LandM) LandM->SetVectorParameterValue(TEXT("Color"), Hex(TEXT("#ff9a3d")));
}

UStaticMeshComponent* FDinkFX::Shape(USceneComponent* Parent, const TCHAR* Mesh, UMaterialInterface* Mat, UMaterialInstanceDynamic*& MID)
{
	UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(Owner);
	C->SetStaticMesh(LoadObject<UStaticMesh>(nullptr, Mesh));
	C->SetMobility(EComponentMobility::Movable);
	C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	C->SetCastShadow(false);
	C->SetVisibility(false);
	C->RegisterComponent();
	C->AttachToComponent(Parent, FAttachmentTransformRules::KeepWorldTransform);
	Owner->AddInstanceComponent(C);
	MID = UMaterialInstanceDynamic::Create(Mat, Owner);
	C->SetMaterial(0, MID);
	return C;
}

USoundWave* FDinkFX::Sound(const FString& Name)
{
	if (USoundWave** S = Sounds.Find(Name)) return *S;
	USoundWave* S = LoadObject<USoundWave>(nullptr, *FString::Printf(TEXT("/Game/Dink/Audio/%s.%s"), *Name, *Name));
	if (S) S->AddToRoot();
	else UE_LOG(LogTemp, Warning, TEXT("DINK sound missing: %s"), *Name);
	Sounds.Add(Name, S);
	return S;
}

void FDinkFX::Play(const SoundCue& C)
{
	if (Vol <= 0 || !Owner) return;
	// the crowd's reactions are applause only: crowd_cheer / crowd_aww are made of synthetic voices
	FString Name = UTF8_TO_TCHAR(C.name.c_str());
	double Gain = C.gain;
	if (Name == TEXT("crowd_cheer")) { Name = TEXT("crowd_clap"); Gain *= 1.3; }
	else if (Name == TEXT("crowd_aww")) { Name = TEXT("crowd_clap"); Gain *= 0.4; }
	USoundWave* S = Sound(Name);
	if (!S) return;
	const float V = float(Gain) * MASTER * (C.bus == "amb" ? AMB : SFX) * Vol;
	if (C.spatial) UGameplayStatics::PlaySoundAtLocation(Owner, S, U(C.pos), V, float(C.rate), 0.f, Atten);
	else UGameplayStatics::PlaySound2D(Owner, S, V, float(C.rate));
}

void FDinkFX::SetMap(const FString& MapId)
{
	Map = MapId == TEXT("grey") ? FString(TEXT("stadium")) : MapId;
	const FString Want = Map == TEXT("stadium") || Map == TEXT("wimbledon") ? FString(TEXT("amb_crowd"))
		: FString(UTF8_TO_TCHAR(ambienceName(TCHAR_TO_UTF8(*Map)).c_str()));
	if (Want == AmbName) return;
	AmbName = Want;
	if (Amb) { Amb->FadeOut(0.6f, 0.f); Amb = nullptr; }
	bAmbOn = false;   // Update starts the new loop when a match is on
}

void FDinkFX::SetVolume(float V)
{
	Vol = FMath::Clamp(V, 0.f, 1.f);
	if (Music) Music->SetVolumeMultiplier(MASTER * MusicVol(MusicCur == TEXT("music_drive")) * Vol);
	if (Amb) Amb->SetVolumeMultiplier(MASTER * AMB * AmbGain(AmbName) * Vol);
}

void FDinkFX::StartMusic()
{
	if (Music) return;
	if (USoundWave* S = Sound(TEXT("music_main"))) Music = UGameplayStatics::SpawnSound2D(Owner, S, MASTER * MusicVol(false) * Vol, 1.f, 0.f, nullptr, false, false);
}

void FDinkFX::OnEvent(const Event& E)
{
	AudioCtx Ctx; Ctx.map = TCHAR_TO_UTF8(*Map); Ctx.mode = "single"; Ctx.localSide = 0;
	for (const SoundCue& C : audioOnEvent(eventJson(E), Ctx, Rnd)) Play(C);

	if (E.type == "hit" && Sim.lastContact)
	{
		const double Pw = Sim.lastContact->shot.power;
		Burst(U(Sim.lastContact->p), 8 + int(Pw * 16), 2.2 + Pw * 3.2, Pw > 0.8 ? FLinearColor(1.f, 0.75f, 0.35f) : FLinearColor(1.f, 0.95f, 0.8f));
	}
	else if (E.type == "rallyEnd")
	{
		const int W = E.num("winner", 0);
		for (const Athlete& A : Sim.players) if (A.side == W) { ConfettiAt(UV(A.pos.x, 1.9, A.pos.z), W); break; }
	}
}

void FDinkFX::Burst(const FVector& At, int N, double Speed, const FLinearColor& Col)
{
	if (Sparks.IsEmpty()) return;
	for (int K = 0; K < N; K++)
	{
		FPart& P = Sparks[NextSpark]; NextSpark = (NextSpark + 1) % Sparks.Num();
		const FVector Dir = FMath::VRand();
		P.P = At; P.V = (Dir * Speed * (0.5 + Rnd() * 0.7) + FVector(0, 0, 1.2)) * 100.0;   // cm/s
		P.Max = P.Life = 0.22 + Rnd() * 0.2; P.Size = 0.022 + Rnd() * 0.016; P.Col = Col;
		P.M->SetVectorParameterValue(TEXT("Color"), Col);
		P.C->SetVisibility(true);
	}
}

void FDinkFX::ConfettiAt(const FVector& At, int Side)
{
	if (Confetti.IsEmpty()) return;
	const FLinearColor Cols[4] = {TeamCol[Side & 1], FLinearColor::White, Hex(TEXT("#ffd23a")), TeamCol[Side & 1] * 0.6f};
	for (int K = 0; K < 60; K++)
	{
		FPart& P = Confetti[NextConf]; NextConf = (NextConf + 1) % Confetti.Num();
		const double A = Rnd() * 2 * PI, H = 0.6 + Rnd() * 2.2;
		P.P = At; P.V = FVector(FMath::Cos(A) * H, FMath::Sin(A) * H, 3.5 + Rnd() * 3.5) * 100.0;
		P.Spin = FVector(Rnd() - 0.5, Rnd() - 0.5, Rnd() - 0.5) * 1400.0; P.R = FRotator(Rnd() * 360, Rnd() * 360, Rnd() * 360);
		P.Max = P.Life = 1.8 + Rnd() * 0.8; P.Size = 1;
		P.M->SetVectorParameterValue(TEXT("Color"), Cols[K % 4]);
		P.C->SetWorldScale3D(FVector(0.05, 0.03, 0.004));
		P.C->SetVisibility(true);
	}
}

void FDinkFX::Update(float Dt, const V3& BallG, bool bInGame)
{
	if (!Owner) return;
	// music: the menu track on the title screen, the match track in a match (musicWanted 'auto'), crossfaded
	{
		const FString Want = UTF8_TO_TCHAR(musicWanted("auto", bInGame).c_str());
		if (Music && Want != MusicCur)
			if (USoundWave* S = Sound(Want))
			{
				Music->FadeOut(1.0f, 0.f);
				Music = UGameplayStatics::SpawnSound2D(Owner, S, MASTER * MusicVol(bInGame) * Vol, 1.f, 0.f, nullptr, false, false);
				if (Music) Music->FadeIn(1.0f, 1.f);   // the fade level multiplies the spawn volume
				MusicCur = Want;
			}
	}
	// the map's ambience: in a match only (the title screen has just the music)
	if (bInGame != bAmbOn)
	{
		bAmbOn = bInGame;
		if (Amb) { Amb->FadeOut(0.8f, 0.f); Amb = nullptr; }
		if (bInGame && !AmbName.IsEmpty())
			if (USoundWave* S = Sound(AmbName))
			{
				Amb = UGameplayStatics::SpawnSound2D(Owner, S, MASTER * AMB * AmbGain(AmbName) * Vol, 1.f, 0.f, nullptr, false, false);
				if (Amb) Amb->FadeIn(1.2f, 1.f);
			}
	}
	// footsteps + squeaks
	{
		AudioCtx Ctx; Ctx.map = TCHAR_TO_UTF8(*Map); Ctx.mode = "single";
		for (const SoundCue& C : Feet.step(Dt, std::vector<bool>(Sim.players.size(), true), Ctx, Rnd)) Play(C);
	}

	// trail (fx.js fxTrailStep: a point every 1/60 s of time, the head follows the ball every frame)
	const FVector BallU = U(BallG);
	const double Speed = bHaveBall && Dt > 0 ? (BallU - LastBall).Size() / 100.0 / Dt : 0;
	if (!bHaveBall || (BallU - LastBall).Size() > 300) Trail.Reset();   // a new serve: no streak across the court
	LastBall = BallU; bHaveBall = true;
	if (Trail.IsEmpty()) { Trail.Add(BallU); TrailAcc = 0; }
	else
	{
		TrailAcc += FMath::Max(0.f, Dt);
		int N = int(TrailAcc / (1.0 / 60));
		if (N > 0)
		{
			TrailAcc -= N / 60.0; N = FMath::Min(N, TRAIL_N);
			const FVector From = Trail[0];
			for (int K = 1; K <= N; K++) Trail.Insert(FMath::Lerp(From, BallU, double(K) / N), 0);
		}
		else Trail[0] = BallU;
		if (Trail.Num() > TRAIL_N + 1) Trail.SetNum(TRAIL_N + 1);
	}
	const bool bRally = Match.state == MState::Rally;
	const double Show = FMath::Clamp((Speed - 7) / 8, 0.0, 1.0) * (bRally ? 1 : 0.4);
	for (int I = 0; I < TrailC.Num(); I++)
	{
		const bool bOn = Show > 0.01 && I + 1 < Trail.Num() && (Trail[I] - Trail[I + 1]).Size() > 0.5;
		TrailC[I]->SetVisibility(bOn);
		if (!bOn) continue;
		const double K = 1 - double(I) / TRAIL_N, Dia = BALL_R * 2 * 0.9 * K;
		const FVector A = Trail[I], B = Trail[I + 1], D = A - B;
		TrailC[I]->SetWorldLocationAndRotation((A + B) * 0.5, FRotationMatrix::MakeFromZ(D.GetSafeNormal()).Rotator());
		TrailC[I]->SetWorldScale3D(FVector(Dia, Dia, D.Size() / 100.0));
		TrailM[I]->SetScalarParameterValue(TEXT("Glow"), float(Show * 0.55 * FMath::Pow(K, 1.5) * 0.35));
	}

	// sparks
	for (FPart& P : Sparks)
	{
		if (P.Life <= 0) continue;
		P.Life -= Dt;
		if (P.Life <= 0) { P.C->SetVisibility(false); continue; }
		P.V.Z -= FX_G * 100 * Dt * 0.6; P.V *= FMath::Exp(-3.0 * Dt); P.P += P.V * Dt;
		const double K = P.Life / P.Max;
		P.C->SetWorldLocation(P.P);
		P.C->SetWorldScale3D(FVector(P.Size * (0.4 + 0.6 * K)));
		P.M->SetScalarParameterValue(TEXT("Glow"), float(6 * K));
	}
	// confetti: falls with air drag, flutters, spins
	for (FPart& P : Confetti)
	{
		if (P.Life <= 0) continue;
		P.Life -= Dt;
		if (P.Life <= 0 || P.P.Z < 0) { P.Life = 0; P.C->SetVisibility(false); continue; }
		P.V.Z -= FX_G * 100 * Dt; P.V *= FMath::Exp(-2.2 * Dt);
		P.V.X += FMath::Sin(P.Life * 9 + P.Spin.X) * 60 * Dt;
		P.P += P.V * Dt; P.R += FRotator(P.Spin.X, P.Spin.Y, P.Spin.Z) * Dt;
		P.C->SetWorldLocationAndRotation(P.P, P.R);
		const double S = FMath::Min(1.0, P.Life / 0.4);
		P.C->SetWorldScale3D(FVector(0.05, 0.03, 0.004) * S);
	}

	// landing marker (main.js: the first bounce of the ball in flight, re-predicted every few frames)
	if (Land)
	{
		const Ball& B = Sim.ball;
		const bool bFlying = (Match.state == MState::Rally || Match.state == MState::Serving) && B.active && !B.rolling &&
			Match.bounces == 0 && Match.lastHitter >= 0 && vlen(B.v) > 1.5;
		if (bFlying && (++LandFrame % 3 == 0 || !Land->IsVisible()))
		{
			const Path Pr = predictPath(B, 3, 1.0 / 120, 1);
			if (!Pr.bounces.empty() && !Pr.net) { Land->SetWorldLocation(UV(Pr.bounces[0].x, 0.018, Pr.bounces[0].z)); LandT = Sim.t + Pr.bounces[0].t; Land->SetVisibility(true); }
			else Land->SetVisibility(false);
		}
		else if (!bFlying) Land->SetVisibility(false);
		if (Land->IsVisible())
		{
			const double Left = FMath::Max(0.0, LandT - Sim.t), Sc = 0.7 + FMath::Min(1.0, Left / 1.2) * 0.9;
			const double Pulse = 1 + 0.06 * FMath::Sin(FPlatformTime::Seconds() / 0.09);
			Land->SetWorldScale3D(FVector(0.66 * Sc * Pulse, 0.66 * Sc * Pulse, 1));
			LandM->SetScalarParameterValue(TEXT("Opacity"), float(0.55 + 0.4 * (1 - FMath::Min(1.0, Left / 1.2))));
		}
	}
}
