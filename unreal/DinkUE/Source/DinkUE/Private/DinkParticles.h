// The browser game's particle engine (src/render/particles.js PSystem / PFX) in Unreal: camera-facing quads textured
// from the same painted atlas (unreal/tools/make_fx_textures.py -> /Game/Dink/FX/pfx_atlas), each with its own colour
// and size over its life, spin, flutter, twinkle, gravity, drag and - for sparks - stretching along its velocity on
// screen. Two pools like the browser's: additive light (M_Particle) and alpha-blended matter (M_ParticleAlpha), each
// one instanced static mesh (the engine's 1 m plane), simulated on the CPU in game coordinates (metres, y up).
// Emitters (rockets, fountains) and "quads" (drawn for one frame only: the trail ribbons) live here too.
#pragma once
#include "CoreMinimal.h"

class AActor;
class USceneComponent;
class UInstancedStaticMeshComponent;
class UPrimitiveComponent;

// the atlas cells (particles.js PT) + Band: no texture, a soft band across the quad (the ribbons)
namespace PT { enum : int32 { Glow, Spark, Star, Confetti, Smoke, Flame, Ring, Ember, Heart, Coin, Bubble, Petal, Band }; }

// PFX.spawn's options (game coordinates; colours linear, like the browser's working space)
struct FPSpawn
{
	double X = 0, Y = 0, Z = 0, VX = 0, VY = 0, VZ = 0, Life = 1;
	int32 Tex = PT::Glow;
	double Size = -1, Size1 = -1, W = -1, H = -1, Grow = -1;   // (-1 = not given)
	double Rot = -1e9;                                         // (< -1e8 = random)
	double Spin = 0, Grav = 0, Drag = 0, Stretch = 0, Flutter = 0, Twinkle = 0;
	FLinearColor C0 = FLinearColor::White, C1 = FLinearColor::Transparent; bool bC1 = false;
	bool bAlpha = false;                                       // the alpha-blended pool (else additive)
	FPSpawn& At(double InX, double InY, double InZ) { X = InX; Y = InY; Z = InZ; return *this; }
	FPSpawn& Vel(double InX, double InY, double InZ) { VX = InX; VY = InY; VZ = InZ; return *this; }
	FPSpawn& Cols(const FLinearColor& A, const FLinearColor& B) { C0 = A; C1 = B; bC1 = true; return *this; }
};

// PFX.emit: moves with its velocity (and gravity), calls Tick every frame, Done when its life is over
struct FPEmitter
{
	double X = 0, Y = 0, Z = 0, VX = 0, VY = 0, VZ = 0, Grav = 0, Life = 1, Age = 0, N = 0;
	TFunction<void(FPEmitter&, double)> Tick;
	TFunction<void(FPEmitter&)> Done;
};

class FDinkPFX
{
public:
	void Build(AActor* Owner, USceneComponent* Parent);
	void Spawn(const FPSpawn& O);
	void Emit(FPEmitter E);
	// a quad for this frame only, in UE units: centre, its full length along A and full width along B (B runs across the
	// atlas cell's v), colour + alpha
	void Quad(bool bAlpha, const FVector& C, const FVector& A, const FVector& B, const FLinearColor& Col, int32 Tex = PT::Band);
	void Update(double Dt);                                     // simulate (PFX.update)
	void Draw(const FVector& CamPos, const FRotator& CamRot);   // face this camera, write the instances, drop the quads
	void Clear();
	void SetOffset(const FVector& O) { Off = O; }               // UE position of game (0, 0, 0) (the lobby stage)
	void Components(TArray<UPrimitiveComponent*>& Out) const;   // (the lobby's stage capture shows them)
	double T = 0;                                               // PFX.t: its clock (twinkle, rainbow hues)
	int32 Live() const { return Pools[0].P.Num() + Pools[1].P.Num(); }

private:
	struct FPart
	{
		FVector3d P, V; double Life, Age, W0, H0, W1, H1, Rot, Rv, Grav, Drag, Str, Flut, Tw; int32 Tex; FLinearColor C0, C1;
	};
	struct FQuad { FVector C, A, B; FLinearColor Col; int32 Tex; };
	struct FPool
	{
		int32 Max = 0; TArray<FPart> P; TArray<FQuad> Q; UInstancedStaticMeshComponent* C = nullptr;
		TArray<FTransform> X; TArray<float> D;
	};
	FPool Pools[2];   // 0 additive, 1 alpha
	TArray<FPEmitter> Emitters;
	FVector Off = FVector::ZeroVector;
	void Flush(FPool& Pool);
};

// colour helpers (particles.js pcol / phot): a "#rrggbb" (sRGB) -> linear with alpha; mixed toward white by K
FLinearColor Pcol(const TCHAR* Hex, double A = 1);
FLinearColor Pcol(const FLinearColor& Lin, double A);
FLinearColor Phot(const TCHAR* Hex, double K, double A = 1);
FLinearColor Phot(const FLinearColor& Lin, double K, double A = 1);
FLinearColor Lin(double R, double G, double B, double A = 1);
FLinearColor Hsl(double H, double S, double L, double A = 1);   // three's Color.setHSL (sRGB hsl -> linear)
inline double PRnd(double A, double B) { return A + FMath::FRand() * (B - A); }
FVector3d PDir();   // a random unit direction
