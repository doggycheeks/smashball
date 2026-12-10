#include "DinkCrowd.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/Actor.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "DinkColor.h"

#include "pickle/constants.h"

namespace
{
const uint32 CROWD_SKIN[8] = {0xf1c8a8, 0xe0ac8a, 0xc68b62, 0xa0673f, 0x7a4a2a, 0x5a3520, 0xf6d6bd, 0xd29a76};
const uint32 CROWD_HAIR[8] = {0x16110d, 0x2b1d14, 0x4a3020, 0x6e4a2c, 0xc9a25e, 0x8c3b1f, 0x8f8a86, 0x1d1a18};
const uint32 CROWD_PANTS[8] = {0x2f4a6b, 0x1c1c22, 0xb9a27a, 0x6b6f76, 0x1f2a44, 0x3d5a80, 0xd9d4c7, 0x2a2f38};
const uint32 PALETTE_DEF[10] = {0xe63946, 0xf4c542, 0x2a9d8f, 0x1d4ed8, 0xffffff, 0x111827, 0xf97316, 0x7c3aed, 0x22c55e, 0xec4899};
constexpr double CROWD_NEAR = 10;

uint32 Hash(int I, int K)   // maps.js buildCrowd's hash (Math.imul = 32-bit multiply)
{
	uint32 H = uint32(I + 1) * 0x9e3779b1u ^ uint32(K + 1) * 0x85ebca77u;
	H ^= H >> 15; H *= 0x2c1b3c6du; H ^= H >> 12; H *= 0x297a2d39u; H ^= H >> 15;
	return H;
}

// a fan's transform: three (x, y, z) seat pose -> the glTF mesh (Unreal (x, z, y) x 100 of it) in the Unreal world
FTransform SeatTransform(double X, double Y, double Z, double Yaw, double SX, double S)
{
	const FMatrix MeshToGltf(FPlane(0.01, 0, 0, 0), FPlane(0, 0, 0.01, 0), FPlane(0, 0.01, 0, 0), FPlane(0, 0, 0, 1));
	const double C = FMath::Cos(Yaw), Sn = FMath::Sin(Yaw);
	const FMatrix Pose(FPlane(C * SX, 0, -Sn * SX, 0), FPlane(0, S, 0, 0), FPlane(Sn * S, 0, C * S, 0), FPlane(X, Y, Z, 1));   // scale, turn about y, move
	const FMatrix GameToWorld(FPlane(0, 100, 0, 0), FPlane(0, 0, 100, 0), FPlane(-100, 0, 0, 0), FPlane(0, 0, 0, 1));
	return FTransform(MeshToGltf * Pose * GameToWorld);
}
}

void FDinkCrowd::Clear()
{
	for (UInstancedStaticMeshComponent* C : Parts) if (C) C->DestroyComponent();
	Parts.Reset();
}

void FDinkCrowd::Build(AActor* Owner, USceneComponent* Parent, const FString& MapId)
{
	using namespace DinkColor;
	Clear();
	FString Text;
	if (!FFileHelper::LoadFileToString(Text, *(FPaths::ProjectContentDir() / TEXT("DinkRaw/crowd_") + MapId + TEXT(".txt")))) return;
	UMaterialInterface* Mat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_Crowd.M_Crowd"));
	if (!Mat) { UE_LOG(LogTemp, Warning, TEXT("DINK crowd: M_Crowd missing (run Tools/import_audio_fx.py)")); return; }

	TArray<FString> Lines; Text.ParseIntoArrayLines(Lines);
	if (Lines.IsEmpty()) return;
	TArray<uint32> Pal;
	{
		TArray<FString> W; Lines[0].ParseIntoArrayWS(W);
		for (int32 I = 2; I < W.Num(); I++) Pal.Add(uint32(FCString::Atoi64(*W[I])));
		if (Pal.IsEmpty()) for (uint32 C : PALETTE_DEF) Pal.Add(C);
	}
	const TCHAR* Styles[4] = {TEXT("short"), TEXT("long"), TEXT("cap"), TEXT("bun")};
	for (int32 K = 0; K < 8; K++)
	{
		const FString Name = FString(TEXT("CrowdFan_")) + Styles[K % 4] + (K >= 4 ? TEXT("Lo") : TEXT(""));
		UStaticMesh* M = LoadObject<UStaticMesh>(nullptr, *(TEXT("/Game/Dink/Props/Crowd/crowd/StaticMeshes/") + Name + TEXT(".") + Name));
		UInstancedStaticMeshComponent* C = NewObject<UInstancedStaticMeshComponent>(Owner);
		C->SetStaticMesh(M);
		C->SetMaterial(0, Mat);
		C->SetMobility(EComponentMobility::Movable);
		C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		C->SetCastShadow(false);
		C->NumCustomDataFloats = 17;
		C->RegisterComponent();
		C->AttachToComponent(Parent, FAttachmentTransformRules::KeepWorldTransform);
		Owner->AddInstanceComponent(C);
		Parts.Add(C);
	}
	int32 N = 0;
	for (int32 L = 1; L < Lines.Num(); L++)
	{
		TArray<FString> W; Lines[L].ParseIntoArrayWS(W);
		if (W.Num() < 3) continue;
		const int32 I = L - 1;
		const double X = FCString::Atod(*W[0]), Y = FCString::Atod(*W[1]), Z = FCString::Atod(*W[2]);
		const bool bFar = FMath::Sqrt(FMath::Square(FMath::Max(0.0, FMath::Abs(X) - pickle::HW)) + FMath::Square(FMath::Max(0.0, FMath::Abs(Y) - pickle::HL))) > CROWD_NEAR;
		UInstancedStaticMeshComponent* C = Parts[Hash(I, 7) % 4 + (bFar ? 4 : 0)];
		const double Sx = X, Sy = Z - 0.03, Sz = -Y;   // Blender (x, y, z) -> three (x, z, -y)
		const double S = 0.94 + (Hash(I, 3) % 100) / 100.0 * 0.12;
		const int32 Idx = C->AddInstance(SeatTransform(Sx, Sy, Sz, FMath::Atan2(-Sx, -Sz), S * (0.95 + (Hash(I, 5) % 100) / 100.0 * 0.12), S), true);
		const FLinearColor Shirt = OffsetL(FromInt(Pal[Hash(I, 0) % Pal.Num()]), float((I % 13) - 6) / 60.f);
		const FLinearColor Skin = FromInt(CROWD_SKIN[Hash(I, 1) % 8]), Hair = FromInt(CROWD_HAIR[Hash(I, 2) % 8]);
		const FLinearColor Pants = FromInt(CROWD_PANTS[Hash(I, 4) % 8]), Acc = FromInt(Pal[Hash(I, 8) % Pal.Num()]);
		const float Bare = Hash(I, 6) % 10 < 3 ? 1.f : 0.f;
		const float Shoe = FMath::Frac(FMath::Frac(float(I) * 0.6180339f) * 3.1f) >= 0.6f ? 0.22f : 0.82f;   // aPhase-based white / dark shoes
		const TArray<float> D = {Shirt.R, Shirt.G, Shirt.B, Skin.R, Skin.G, Skin.B, Hair.R, Hair.G, Hair.B, Pants.R, Pants.G, Pants.B, Bare, Acc.R, Acc.G, Acc.B, Shoe};
		C->SetCustomData(Idx, D, false);
		N++;
	}
	for (UInstancedStaticMeshComponent* C : Parts) C->MarkRenderStateDirty();
	UE_LOG(LogTemp, Display, TEXT("DINK crowd %s: %d fans"), *MapId, N);
}
