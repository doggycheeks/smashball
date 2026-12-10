#include "DinkAthlete.h"

#include "Components/PoseableMeshComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/Actor.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"

namespace
{
const TCHAR* const ATH = TEXT("/Game/Dink/Chars/Athlete/athlete/SkeletalMeshes/");
const TCHAR* const PAD = TEXT("/Game/Dink/Props/Paddles/paddles/StaticMeshes/");

// three.js Color maths on linear values (the game's colours are sRGB hex, three works in linear sRGB)
FLinearColor Lin(const FString& Hex) { return FLinearColor::FromSRGBColor(FColor::FromHex(Hex)); }
FLinearColor LerpC(const FLinearColor& A, const FLinearColor& B, float T) { return A + (B - A) * T; }
void ToHSL(const FLinearColor& C, float& H, float& S, float& L)
{
	const float Mx = FMath::Max3(C.R, C.G, C.B), Mn = FMath::Min3(C.R, C.G, C.B);
	L = (Mn + Mx) / 2; H = S = 0;
	if (Mn == Mx) return;
	const float D = Mx - Mn;
	S = L <= 0.5f ? D / (Mx + Mn) : D / (2 - Mx - Mn);
	if (Mx == C.R) H = (C.G - C.B) / D + (C.G < C.B ? 6 : 0);
	else if (Mx == C.G) H = (C.B - C.R) / D + 2;
	else H = (C.R - C.G) / D + 4;
	H /= 6;
}
float Hue2(float P, float Q, float T)
{
	if (T < 0) T += 1; if (T > 1) T -= 1;
	if (T < 1.f / 6) return P + (Q - P) * 6 * T;
	if (T < 0.5f) return Q;
	if (T < 2.f / 3) return P + (Q - P) * 6 * (2.f / 3 - T);
	return P;
}
FLinearColor FromHSL(float H, float S, float L)
{
	H = H - FMath::FloorToFloat(H); S = FMath::Clamp(S, 0.f, 1.f); L = FMath::Clamp(L, 0.f, 1.f);
	if (S == 0) return FLinearColor(L, L, L);
	const float P = L <= 0.5f ? L * (1 + S) : L + S - L * S, Q = 2 * L - P;
	return FLinearColor(Hue2(Q, P, H + 1.f / 3), Hue2(Q, P, H), Hue2(Q, P, H - 1.f / 3));
}
FLinearColor TrimColor(const FString& Hex)   // models.js trimColor
{
	const FLinearColor C = Lin(Hex); float H, S, L; ToHSL(C, H, S, L);
	return L > 0.62f ? FromHSL(H, S + 0.05f, L - 0.42f) : LerpC(C, FLinearColor::White, 0.86f);
}

// rig (three) column-major matrix -> Unreal row-vector FMatrix
FMatrix ToF(const rig::M4& M) { FMatrix R; for (int I = 0; I < 4; I++) for (int J = 0; J < 4; J++) R.M[I][J] = M.e[I * 4 + J]; return R; }

// game metres (x right, y up, z toward you) -> Unreal world centimetres: (x, y, z) -> (-z, x, y) x 100
FMatrix GameToWorld()
{
	FMatrix G(FPlane(0, 100, 0, 0), FPlane(0, 0, 100, 0), FPlane(-100, 0, 0, 0), FPlane(0, 0, 0, 1));
	return G;
}

std::shared_ptr<rig::RigData> GRigData;
bool GRigTried = false;
// glTF scene (the rig's rest space) -> the imported meshes' space, measured once from the body's reference skeleton
bool GHaveMap = false;
FMatrix GMeshMap, GMeshMapInv, GStaticInv;   // GStaticInv: the same without translation, for the paddle parts
FQuat GWorldRot;

std::shared_ptr<rig::RigData> RigData()
{
	if (!GRigTried)
	{
		GRigTried = true;
		const FString Path = FPaths::ProjectContentDir() / TEXT("DinkRaw/athlete_rig.txt");
		FString Text;
		if (FFileHelper::LoadFileToString(Text, *Path))
		{
			GRigData = rig::RigData::parse(std::string(TCHAR_TO_UTF8(*Text)));
			if (GRigData && GRigData->nodes.empty()) GRigData.reset();
		}
		if (!GRigData) UE_LOG(LogTemp, Warning, TEXT("DINK athlete: no rig data at %s (run Tools/export_rig.py)"), *Path);
	}
	return GRigData;
}

void Tint(UMeshComponent* C, const TMap<FString, FLinearColor>& Colors, const TArray<FName>& Slots, UObject* Outer)
{
	for (int32 I = 0; I < Slots.Num(); I++)
	{
		FString Key = Slots[I].ToString(), Rest;
		Key.Split(TEXT("_"), &Key, &Rest);   // fabric materials are named e.g. Shirt_fleece (models.js setLook)
		if (Key.IsEmpty()) Key = Slots[I].ToString();
		const FLinearColor* Col = Colors.Find(Key);
		if (!Col) continue;
		UMaterialInstanceDynamic* MI = UMaterialInstanceDynamic::Create(C->GetMaterial(I), Outer);
		if (!MI) continue;
		MI->SetVectorParameterValue(TEXT("BaseColorFactor"), *Col);
		C->SetMaterial(I, MI);
	}
}
}

FDinkLook FDinkLook::Player()
{
	FDinkLook L;
	L.Shirt = TEXT("#2a9d8f"); L.Shorts = TEXT("#264653"); L.Skin = TEXT("#c68642"); L.Headwear = TEXT("hat"); L.HeadColor = TEXT("#ffffff");
	L.Hair = TEXT("short"); L.HairColor = TEXT("#3b2a1d"); L.Top = TEXT("tee"); L.Bottom = TEXT("shorts"); L.ShoeColor = TEXT("#f2f2f2");
	L.PaddleColor = TEXT("#e63946"); L.PaddleShape = TEXT("round"); L.GripColor = TEXT("#222222"); L.Height = 1;
	return L;
}

FDinkLook FDinkLook::Computer()
{
	FDinkLook L;
	L.Shirt = TEXT("#f97316"); L.Shorts = TEXT("#333333"); L.Skin = TEXT("#8d5524"); L.Headwear = TEXT("headband"); L.HeadColor = TEXT("#ffffff");
	L.Hair = TEXT("buzz"); L.HairColor = TEXT("#1a1410"); L.Top = TEXT("tee"); L.Bottom = TEXT("shorts"); L.ShoeColor = TEXT("#202020");
	L.PaddleColor = TEXT("#1d4ed8"); L.PaddleShape = TEXT("elongated"); L.GripColor = TEXT("#111111"); L.Height = 1.02;
	return L;
}

pickle::Look FDinkLook::Sim() const
{
	pickle::Look L; L.paddleShape = TCHAR_TO_UTF8(*PaddleShape); L.height = Height;
	return L;
}

bool FDinkAthlete::Build(AActor* Owner, USceneComponent* Parent, const FDinkLook& Look)
{
	std::shared_ptr<rig::RigData> Data = RigData();
	USkeletalMesh* BodyMesh = LoadObject<USkeletalMesh>(nullptr, *(FString(ATH) + TEXT("Body.Body")));
	if (!Data || !BodyMesh) { UE_LOG(LogTemp, Warning, TEXT("DINK athlete: assets missing (run Tools/import_athlete.py)")); return false; }
	Height = Look.Height;
	Rig = MakeUnique<rig::AthleteRig>(Data);
	Rig->height = Look.Height;

	// the reference skeleton in component space, and which rig node drives each bone ('.' in Blender's names -> '_')
	const FReferenceSkeleton& Ref = BodyMesh->GetRefSkeleton();
	const int32 N = Ref.GetNum();
	RefCS.SetNum(N); RigOf.SetNum(N); CS.SetNum(N);
	for (int32 I = 0; I < N; I++)
	{
		const int32 P = Ref.GetParentIndex(I);
		const FTransform Cs = P >= 0 ? Ref.GetRefBonePose()[I] * FTransform(RefCS[P]) : Ref.GetRefBonePose()[I];
		RefCS[I] = Cs.ToMatrixWithScale();
		RigOf[I] = -1;
		for (int K = 0; K < Rig->nodeCount(); K++)
			if (FString(UTF8_TO_TCHAR(Rig->nodeName(K).c_str())).Replace(TEXT("."), TEXT("_")) == Ref.GetBoneName(I).ToString()) { RigOf[I] = K; break; }
	}

	if (!GHaveMap)
	{
		// least squares: mesh = [rest 1] x X over the bones' positions (the import's axis swap + metres -> cm)
		double M[4][4] = {}, B[4][3] = {};
		int32 Cnt = 0;
		for (int32 I = 0; I < N; I++)
		{
			if (RigOf[I] < 0) continue;
			const rig::V P = rig::mpos(Rig->restWorld(RigOf[I]));
			const FVector Q = RefCS[I].GetOrigin();
			const double X[4] = {P.x, P.y, P.z, 1}, Y[3] = {Q.X, Q.Y, Q.Z};
			for (int R = 0; R < 4; R++) { for (int C = 0; C < 4; C++) M[R][C] += X[R] * X[C]; for (int C = 0; C < 3; C++) B[R][C] += X[R] * Y[C]; }
			Cnt++;
		}
		FMatrix MM; for (int R = 0; R < 4; R++) for (int C = 0; C < 4; C++) MM.M[R][C] = M[R][C];
		const FMatrix MI = MM.Inverse();
		FMatrix X = FMatrix::Identity;
		for (int R = 0; R < 4; R++) for (int C = 0; C < 3; C++) { double S = 0; for (int K = 0; K < 4; K++) S += MI.M[R][K] * B[K][C]; X.M[R][C] = S; }
		// the import only swaps axes and scales: snap the linear part to that (noise in the fit would shear the body)
		for (int R = 0; R < 3; R++) for (int C = 0; C < 3; C++) X.M[R][C] = FMath::Abs(X.M[R][C]) > 50 ? FMath::Sign(X.M[R][C]) * 100.0 : 0.0;
		double Worst = 0;
		for (int32 I = 0; I < N; I++)
			if (RigOf[I] >= 0) { const rig::V P = rig::mpos(Rig->restWorld(RigOf[I])); Worst = FMath::Max(Worst, (X.TransformPosition(FVector(P.x, P.y, P.z)) - RefCS[I].GetOrigin()).Size()); }
		UE_LOG(LogTemp, Display, TEXT("DINK athlete: %d bones matched, mesh map rows (%.0f %.0f %.0f) (%.0f %.0f %.0f) (%.0f %.0f %.0f) t (%.2f %.2f %.2f), worst bone %.3f cm"),
			Cnt, X.M[0][0], X.M[0][1], X.M[0][2], X.M[1][0], X.M[1][1], X.M[1][2], X.M[2][0], X.M[2][1], X.M[2][2], X.M[3][0], X.M[3][1], X.M[3][2], Worst);
		GMeshMap = X; GMeshMapInv = X.Inverse();
		FMatrix S = X; S.SetOrigin(FVector::ZeroVector); GStaticInv = S.Inverse();
		FMatrix Rot = GStaticInv * GameToWorld();   // mesh axes -> Unreal world axes (a proper rotation: two mirrors)
		Rot.RemoveScaling();
		GWorldRot = Rot.ToQuat();
		GHaveMap = true;
	}

	// colours by material name (models.js setLook)
	TMap<FString, FLinearColor> Colors;
	const FLinearColor Skin = Lin(Look.Skin);
	Colors.Add(TEXT("Skin"), Skin);
	Colors.Add(TEXT("Hair"), Lin(Look.HairColor));
	Colors.Add(TEXT("Shirt"), Lin(Look.Shirt));
	Colors.Add(TEXT("Shorts"), Lin(Look.Shorts));
	Colors.Add(TEXT("Shoes"), Lin(Look.ShoeColor));
	Colors.Add(TEXT("Headwear"), Lin(Look.HeadColor));
	Colors.Add(TEXT("Wristband"), Lin(Look.HeadColor));
	Colors.Add(TEXT("Socks"), Lin(TEXT("#f4f4f4")));
	Colors.Add(TEXT("ShoeSole"), Lin(TEXT("#fafafa")));
	Colors.Add(TEXT("ShoeAccent"), Lin(Look.Shirt));
	Colors.Add(TEXT("TrimTop"), TrimColor(Look.Shirt));
	Colors.Add(TEXT("TrimBottom"), TrimColor(Look.Shorts));
	Colors.Add(TEXT("Lips"), LerpC(Skin, Lin(TEXT("#9e3f3a")), 0.38f) * 0.92f);

	auto SlotsOf = [](USkeletalMesh* M) { TArray<FName> S; for (const FSkeletalMaterial& X : M->GetMaterials()) S.Add(X.MaterialSlotName); return S; };

	Body = NewObject<UPoseableMeshComponent>(Owner);
	Body->SetSkinnedAssetAndUpdate(BodyMesh);
	Body->SetMobility(EComponentMobility::Movable);
	Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Body->SetBoundsScale(2.f);   // lunges / dives reach past the bind-pose bounds
	Body->RegisterComponent();
	Body->AttachToComponent(Parent, FAttachmentTransformRules::KeepWorldTransform);
	Owner->AddInstanceComponent(Body);
	Tint(Body, Colors, SlotsOf(BodyMesh), Owner);

	// the outfit (models.js OUTFIT_MESHES; the chain and the other off-by-default extras stay off)
	TArray<FString> Parts = {TEXT("Socks")};
	auto Pick = [&](const FString& V, const TMap<FString, FString>& Map) { if (const FString* S = Map.Find(V)) if (!S->IsEmpty()) Parts.Add(*S); };
	Pick(Look.Top, {{TEXT("tee"), TEXT("Shirt_tee")}, {TEXT("polo"), TEXT("Polo")}, {TEXT("tank"), TEXT("Shirt_tank")}, {TEXT("dress"), TEXT("Dress")},
		{TEXT("long"), TEXT("Shirt_long")}, {TEXT("hoodie"), TEXT("Hoodie")}, {TEXT("sweater"), TEXT("Sweater")}, {TEXT("jersey"), TEXT("Jersey")}});
	Pick(Look.Bottom, {{TEXT("shorts"), TEXT("Shorts")}, {TEXT("skort"), TEXT("Skort")}, {TEXT("bball"), TEXT("Shorts_bball")},
		{TEXT("sweats"), TEXT("Sweatpants")}, {TEXT("joggers"), TEXT("Joggers")}});
	Pick(Look.Hair, {{TEXT("short"), TEXT("Hair_short")}, {TEXT("buzz"), TEXT("Hair_buzz")}, {TEXT("ponytail"), TEXT("Hair_ponytail")},
		{TEXT("bun"), TEXT("Hair_bun")}, {TEXT("long"), TEXT("Hair_long")}});
	Pick(Look.Headwear, {{TEXT("hat"), TEXT("Hat")}, {TEXT("headband"), TEXT("Headband")}, {TEXT("visor"), TEXT("Visor")},
		{TEXT("beanie"), TEXT("Beanie")}, {TEXT("bucket"), TEXT("Bucket")}, {TEXT("skimask"), TEXT("SkiMask")}});
	Parts.Add(TEXT("Shoes"));
	for (const FString& Name : Parts)
	{
		USkeletalMesh* M = LoadObject<USkeletalMesh>(nullptr, *(FString(ATH) + Name + TEXT(".") + Name));
		if (!M) { UE_LOG(LogTemp, Warning, TEXT("DINK athlete: no mesh %s"), *Name); continue; }
		USkeletalMeshComponent* C = NewObject<USkeletalMeshComponent>(Owner);
		C->SetSkinnedAssetAndUpdate(M);
		C->SetMobility(EComponentMobility::Movable);
		C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		C->SetBoundsScale(2.f);
		C->RegisterComponent();
		C->AttachToComponent(Body, FAttachmentTransformRules::SnapToTargetNotIncludingScale);
		C->SetLeaderPoseComponent(Body);
		Owner->AddInstanceComponent(C);
		Tint(C, Colors, SlotsOf(M), Owner);
		Wear.Add(C);
	}

	// the paddle (models.js makePaddleModel: no decal, accent only on the collar)
	Paddle = NewObject<USceneComponent>(Owner);
	Paddle->SetMobility(EComponentMobility::Movable);
	Paddle->RegisterComponent();
	Paddle->AttachToComponent(Parent, FAttachmentTransformRules::KeepWorldTransform);
	Owner->AddInstanceComponent(Paddle);
	TMap<FString, FLinearColor> PadCol;
	PadCol.Add(TEXT("PaddleFace"), Lin(Look.PaddleColor));
	PadCol.Add(TEXT("PaddleGrip"), Lin(Look.GripColor));
	PadCol.Add(TEXT("PaddleAccent"), TrimColor(Look.PaddleColor));
	for (const TCHAR* Part : {TEXT("face"), TEXT("guard"), TEXT("throat"), TEXT("grip"), TEXT("collar"), TEXT("cap")})
	{
		const FString Name = Look.PaddleShape + TEXT("_") + Part;
		UStaticMesh* M = LoadObject<UStaticMesh>(nullptr, *(FString(PAD) + Name + TEXT(".") + Name));
		if (!M) continue;
		UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(Owner);
		C->SetStaticMesh(M);
		C->SetMobility(EComponentMobility::Movable);
		C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		C->RegisterComponent();
		C->AttachToComponent(Paddle, FAttachmentTransformRules::SnapToTargetIncludingScale);
		Owner->AddInstanceComponent(C);
		TArray<FName> Slots; for (const FStaticMaterial& S : M->GetStaticMaterials()) Slots.Add(S.MaterialSlotName);
		// (Tint keys on the part before '_': the paddle's material names have none, so map them whole)
		for (int32 I = 0; I < Slots.Num(); I++)
			if (const FLinearColor* Col = PadCol.Find(Slots[I].ToString()))
				if (UMaterialInstanceDynamic* MI = UMaterialInstanceDynamic::Create(C->GetMaterial(I), Owner))
				{
					MI->SetVectorParameterValue(TEXT("BaseColorFactor"), *Col);
					C->SetMaterial(I, MI);
				}
	}
	return true;
}

void FDinkAthlete::Pose(const pickle::Athlete& A, double T, const pickle::V3& Ball, double Dt, const rig::Ctx& Ctx)
{
	if (!IsValid()) return;
	const pickle::Frame Hit = pickle::paddlePose(A, T);
	const bool Backhand = A.swing && A.swing->side < 0 && !pickle::swingOver(A.swing, T);
	const pickle::Frame Vis = Rig->update(A, Hit, T, rig::V(Ball.x, Ball.y, Ball.z), Dt, Backhand, Ctx);

	// the body component stands at the rig's root; every bone in component space:
	//   ref (mesh) -> rest (glTF) -> posed (game world) -> Unreal world -> component
	const FMatrix G = GameToWorld();
	const rig::V R0 = rig::mpos(Rig->world(0));
	const FVector Loc = G.TransformPosition(FVector(R0.x, R0.y, R0.z));
	Body->SetWorldLocationAndRotation(Loc, GWorldRot);
	const FMatrix Post = G * FTransform(GWorldRot, Loc).ToInverseMatrixWithScale();
	TArray<FTransform>& Local = Body->BoneSpaceTransforms;
	const FReferenceSkeleton& Ref = Body->GetSkinnedAsset()->GetRefSkeleton();
	if (Local.Num() != RefCS.Num()) return;
	for (int32 I = 0; I < RefCS.Num(); I++)
	{
		const int32 P = Ref.GetParentIndex(I);
		if (RigOf[I] >= 0)
		{
			const FMatrix M = RefCS[I] * GMeshMapInv * ToF(Rig->restWorld(RigOf[I])).Inverse() * ToF(Rig->world(RigOf[I])) * Post;
			CS[I] = FTransform(M);
		}
		else CS[I] = P >= 0 ? Ref.GetRefBonePose()[I] * CS[P] : Ref.GetRefBonePose()[I];
		Local[I] = P >= 0 ? CS[I].GetRelativeTransform(CS[P]) : CS[I];
	}
	Body->MarkRefreshTransformDirty();

	// world.js applyPose: paddle frame (+X across, +Y tip, +Z face normal) at P, scaled to the athlete
	const rig::Q Qp = rig::fromBasis(rig::V(Vis.xa.x, Vis.xa.y, Vis.xa.z), rig::V(Vis.tip.x, Vis.tip.y, Vis.tip.z), rig::V(Vis.n.x, Vis.n.y, Vis.n.z));
	const rig::M4 Pm = rig::compose(rig::V(Vis.P.x, Vis.P.y, Vis.P.z), Qp, rig::V(Height, Height, Height));
	Paddle->SetWorldTransform(FTransform(GStaticInv * ToF(Pm) * G));
}
