// Match effects and sound for the Unreal game:
// - sound: every game event goes through PickleGame's audioOnEvent (src/audio.js's choices: which hit / bounce / net /
//   crowd sound, gain, pitch, where), footsteps + sneaker squeaks (Footsteps), the match music and the map's ambience
//   loop, at the browser's default bus volumes; spatial sounds play at their place in the world. The ambience only
//   plays in a match (like the browser, whose menu has no map), and the crowd never uses the browser's synthetic voices
//   (owner: they sounded like creepy not-quite-talking): the stadium bed is amb_crowd (unreal/tools/make_ue_audio.py)
//   and cheers / aww are the applause;
// - the ball trail (fx.js fxTrailStep: points every 1/60 s, shown above 7 m/s, fainter outside rallies), hit sparks,
//   point-win confetti in the winner's colours, the landing marker (main.js: the next bounce of the ball in flight).
// Particles are pooled basic shapes (M_Glow additive / lit confetti); no Niagara assets.
#pragma once
#include "CoreMinimal.h"
#include "pickle/game/audio.h"
#include "pickle/sim.h"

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
	// trail
	static constexpr int TRAIL_N = 22;
	TArray<FVector> Trail; double TrailAcc = 0; FVector LastBall = FVector::ZeroVector; bool bHaveBall = false;
	TArray<UStaticMeshComponent*> TrailC; TArray<UMaterialInstanceDynamic*> TrailM;
	// sparks (additive) + confetti (lit)
	TArray<FPart> Sparks, Confetti; int NextSpark = 0, NextConf = 0;
	// landing marker
	UStaticMeshComponent* Land = nullptr; UMaterialInstanceDynamic* LandM = nullptr; double LandT = 0; int LandFrame = 0;

	USoundWave* Sound(const FString& Name);
	void Play(const pickle::SoundCue& C);
	UStaticMeshComponent* Shape(USceneComponent* Parent, const TCHAR* Mesh, class UMaterialInterface* Mat, UMaterialInstanceDynamic*& MID);
	void Burst(const FVector& At, int N, double Speed, const FLinearColor& Col);
	void ConfettiAt(const FVector& At, int Side);
};
