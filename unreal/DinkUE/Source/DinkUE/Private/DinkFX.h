// Match effects and sound for the Unreal game:
// - sound: every game event goes through PickleGame's audioOnEvent (src/audio.js's choices: which hit / bounce / net /
//   crowd sound, gain, pitch, where), footsteps + sneaker squeaks (Footsteps), the match music and the map's ambience
//   loop, at the browser's default bus volumes; spatial sounds play at their place in the world. The ambience only
//   plays in a match (like the browser, whose menu has no map), and the crowd never uses the browser's synthetic voices
//   (owner: they sounded like creepy not-quite-talking): the stadium bed is amb_crowd (unreal/tools/make_ue_audio.py)
//   and cheers / aww are the applause;
// - the players' cosmetic effects (DinkCosFX.h: the last hitter's ball trail, point-win effects for the winning team's
//   players who wear one - like the browser, nobody else gets confetti -, auras), hit sparks, bounce dust + the ball's
//   squash (fx.js fxBounce) and the landing marker
//   (main.js: the next bounce of the ball in flight). No Niagara assets: sparks are pooled spheres (M_Glow), the
//   cosmetic particles instanced quads (DinkParticles.h).
#pragma once
#include "CoreMinimal.h"
#include "pickle/game/audio.h"
#include "pickle/sim.h"
#include "DinkCosFX.h"

class AActor;
class USceneComponent;
class UStaticMeshComponent;
class UMaterialInstanceDynamic;
class UAudioComponent;
class USoundWave;
class USoundAttenuation;

class FDinkFX
{
public:
	void Build(AActor* Owner, USceneComponent* Parent);
	void SetMap(const FString& MapId);                 // the ambience loop + bounce surfaces
	void SetTeamColor(int Side, const FLinearColor& C) { TeamCol[Side & 1] = C; }
	void OnEvent(const pickle::Event& E);              // before Sim.events is cleared
	void StartMusic();
	void Cue(const FString& Name) { pickle::SoundCue C; C.name = TCHAR_TO_UTF8(*Name); Play(C); }   // a plain sound effect ('point_win')
	void SetVolume(float V);                           // the player's sound setting (1 on, 0.5 quiet, 0 off)
	// every frame: Ball = the drawn ball position (game metres)
	void Update(float Dt, const pickle::V3& Ball, bool bInGame);
	// the players' effect looks (by player index): ball trail, point-win effect, aura (Low quality = aura rings only)
	void SetLooks(const TArray<FString>& Trails, const TArray<FString>& WinFxs, const TArray<FString>& AuraIds);
	void SetLowQuality(bool bLow) { bLowQ = bLow; }
	// after the camera moved: particles face it (the match camera, or the lobby stage's capture)
	void DrawFX(const FVector& CamPos, const FRotator& CamRot) { Cos.Draw(CamPos, CamRot); }
	double TakeShake() { const double S = Cos.Shake; Cos.Shake = 0; return S; }
	// fx.js fxBounce: the ball's squash when it hits the court (its scale, x the ball's own scale; UE Z = up)
	FVector BallSquash() const { const double K = FMath::Max(0.0, Squash) / 0.075; return FVector(1 + 0.2 * K, 1 + 0.2 * K, 1 - 0.3 * K); }
	FDinkCosFX Cos;                                    // the cosmetic effects (DinkCosFX.h)

private:
	struct FPart { UStaticMeshComponent* C = nullptr; UMaterialInstanceDynamic* M = nullptr; FVector P, V, Spin; FRotator R; double Life = 0, Max = 1, Size = 1; FLinearColor Col; };
	AActor* Owner = nullptr;
	FString Map = TEXT("stadium");
	pickle::Footsteps Feet;
	TMap<FString, USoundWave*> Sounds;
	USoundAttenuation* Atten = nullptr;
	UAudioComponent* Music = nullptr;
	UAudioComponent* Amb = nullptr;
	FString MusicCur = TEXT("music_main");
	FString AmbName;            // this map's ambience loop (played only in a match)
	bool bAmbOn = false;
	float Vol = 1;
	FLinearColor TeamCol[2] = {FLinearColor::White, FLinearColor::White};
	// trail (DinkCosFX: the last hitter's look.ballTrail) + auras
	FVector LastBall = FVector::ZeroVector; bool bHaveBall = false;
	FString TrailStyle; TArray<FString> TrailOf, WinOf, AuraOf; double AuraH[4] = {1.9, 1.9, 1.9, 1.9}; bool bLowQ = false;
	// sparks (additive)
	TArray<FPart> Sparks; int NextSpark = 0;
	bool bGame = false;   // (point-win effects only in a match: the stage shares the effects)
	double Squash = 0;   // fx.js FX.squash: seconds of squash left (0.075 at most)
	void Bounce(double X, double Z, double Impact);   // fx.js fxBounce: squash + dust puffs
	// landing marker
	UStaticMeshComponent* Land = nullptr; UMaterialInstanceDynamic* LandM = nullptr; double LandT = 0; int LandFrame = 0;

	USoundWave* Sound(const FString& Name);
	void Play(const pickle::SoundCue& C);
	UStaticMeshComponent* Shape(USceneComponent* Parent, const TCHAR* Mesh, class UMaterialInterface* Mat, UMaterialInstanceDynamic*& MID);
	void Burst(const FVector& At, int N, double Speed, const FLinearColor& Col);
};
