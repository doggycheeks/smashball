#include "DinkAthlete.h"
#include "Components/PrimitiveComponent.h"

#include "Components/PoseableMeshComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/Actor.h"
#include "Engine/Texture.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "DinkColor.h"
#include "pickle/game/career.h"
#include "pickle/game/profile.h"

namespace
{
using namespace DinkColor;
const TCHAR* const ATH = TEXT("/Game/Dink/Chars/Athlete/athlete/SkeletalMeshes/");
const TCHAR* const BOTTOMS = TEXT("/Game/Dink/Chars/Bottoms/bottoms/SkeletalMeshes/");
const TCHAR* const SHOES = TEXT("/Game/Dink/Chars/Shoes/shoes/SkeletalMeshes/");
const TCHAR* const COS = TEXT("/Game/Dink/Chars/Cosmetics/cosmetics/SkeletalMeshes/");
const TCHAR* const COSFIT = TEXT("/Game/Dink/Chars/CosmeticsFit/cosmetics_fit/SkeletalMeshes/");
const TCHAR* const PAD = TEXT("/Game/Dink/Props/Paddles/paddles/StaticMeshes/");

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

// models.js setLook's shoe pass: every part matte (roughness 1, no metal) unless the finish makes the upper / accent
// metallic (0.85 / 0.3) or patent (gloss 0.13); laces in the lace colour; the runner's heel panel (Shirt_stripe) takes the
// accent; Glow lights the accent / laces / heel panel in their own colour (x 0.75)
static void ShoeFinish(USkeletalMeshComponent* C, const FDinkLook& Look, const FLinearColor& Accent, bool bRunner, UObject* Outer)
{
	USkeletalMesh* M = Cast<USkeletalMesh>(C->GetSkinnedAsset());
	if (!M) return;
	const FString& Fin = Look.ShoeFinish;
	const TArray<FSkeletalMaterial>& Mats = M->GetMaterials();
	for (int32 I = 0; I < Mats.Num(); I++)
	{
		const FString N = Mats[I].MaterialSlotName.ToString();
		const bool Stripe = bRunner && N == TEXT("Shirt_stripe"), Body = N.StartsWith(TEXT("Shoes")) || N.StartsWith(TEXT("ShoeAccent")) || Stripe;
		const bool Lace = N.StartsWith(TEXT("Strings")), Glow = Fin == TEXT("glow") && (N.StartsWith(TEXT("ShoeAccent")) || Lace || Stripe);
		UMaterialInstanceDynamic* MI = Cast<UMaterialInstanceDynamic>(C->GetMaterial(I));
		if (!MI) MI = UMaterialInstanceDynamic::Create(C->GetMaterial(I), Outer);
		if (!MI) continue;
		MI->SetScalarParameterValue(TEXT("MetallicFactor"), Body && Fin == TEXT("metal") ? 0.85f : 0.f);
		MI->SetScalarParameterValue(TEXT("RoughnessFactor"), Body && Fin == TEXT("metal") ? 0.3f : Body && Fin == TEXT("patent") ? 0.13f : 1.f);
		if (Stripe) MI->SetVectorParameterValue(TEXT("BaseColorFactor"), Accent);
		if (Lace) MI->SetVectorParameterValue(TEXT("BaseColorFactor"), Lin(Look.ShoeLaces.IsEmpty() ? FString(TEXT("#f4f4f4")) : Look.ShoeLaces));
		if (Glow)
		{
			FLinearColor Col = Accent;
			MI->GetVectorParameterValue(FHashedMaterialParameterInfo(TEXT("BaseColorFactor")), Col);
			MI->SetVectorParameterValue(TEXT("EmissiveFactor"), Col * 0.75f);
		}
		C->SetMaterial(I, MI);
	}
}

// cosmetics.js applyGarmentDesign: a bottom's / the socks' lowest and highest bind-pose height (glTF metres), from
// Content/DinkRaw/garment_y.txt (Tools/import_designs.py); without it, the mesh's imported bounds (cm, z up)
static FVector2D GarmentY(const USkeletalMesh* M, const FString& Name)
{
	static TMap<FString, FVector2D> Map; static bool bRead = false;
	if (!bRead)
	{
		bRead = true;
		TArray<FString> Lines;
		if (FFileHelper::LoadFileToStringArray(Lines, *(FPaths::ProjectContentDir() / TEXT("DinkRaw/garment_y.txt"))))
			for (const FString& L : Lines)
			{
				TArray<FString> W; L.ParseIntoArrayWS(W);
				if (W.Num() == 3) Map.Add(W[0], FVector2D(FCString::Atod(*W[1]), FCString::Atod(*W[2])));
			}
	}
	if (const FVector2D* V = Map.Find(Name)) return *V;
	const FBoxSphereBounds B = M->GetImportedBounds();
	return FVector2D((B.Origin.Z - B.BoxExtent.Z) / 100.0, (B.Origin.Z + B.BoxExtent.Z) / 100.0);
}

// models.js applyTopDesign / cosmetics.js applyGarmentDesign: the parts that carry a design get M_Garment (the glTF
// material's textures and numbers copied over) with Design = the TOP_DESIGNS index (bottoms / socks: 100 + BOTTOM_DESIGNS
// index), D2 = the design colour, YR = (1, lowest, highest) on legs
static void GarmentDesign(USkeletalMeshComponent* C, const TFunctionRef<bool(const FString&)> Slot, int32 Design, const FLinearColor& D2,
	const FVector2D& YR, bool bLegs, UObject* Outer)
{
	if (Design <= 0) return;
	UMaterialInterface* Base = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_Garment.M_Garment"));
	USkeletalMesh* M = Cast<USkeletalMesh>(C->GetSkinnedAsset());
	if (!Base || !M) return;
	const TArray<FSkeletalMaterial>& Mats = M->GetMaterials();
	for (int32 I = 0; I < Mats.Num(); I++)
	{
		if (!Slot(Mats[I].MaterialSlotName.ToString())) continue;
		UMaterialInterface* Old = C->GetMaterial(I);
		UMaterialInstanceDynamic* MI = UMaterialInstanceDynamic::Create(Base, Outer);
		if (!MI || !Old) continue;
		for (const TCHAR* T : {TEXT("BaseColorTexture"), TEXT("NormalTexture")})
		{
			UTexture* Tex = nullptr;
			if (Old->GetTextureParameterValue(FHashedMaterialParameterInfo(T), Tex) && Tex) MI->SetTextureParameterValue(T, Tex);
		}
		for (const TCHAR* S : {TEXT("NormalScale"), TEXT("MetallicFactor"), TEXT("RoughnessFactor")})
		{
			float V = 0;
			if (Old->GetScalarParameterValue(FHashedMaterialParameterInfo(S), V)) MI->SetScalarParameterValue(S, V);
		}
		FLinearColor Col;
		if (Old->GetVectorParameterValue(FHashedMaterialParameterInfo(TEXT("BaseColorFactor")), Col)) MI->SetVectorParameterValue(TEXT("BaseColorFactor"), Col);
		MI->SetScalarParameterValue(TEXT("Design"), float(bLegs ? 100 + Design : Design));
		MI->SetVectorParameterValue(TEXT("D2"), D2);
		MI->SetVectorParameterValue(TEXT("YR"), FLinearColor(bLegs ? 1.f : 0.f, float(YR.X), float(YR.Y), 1.f));
		C->SetMaterial(I, MI);
	}
}

// models.js setLook: skin the chosen long garments cover isn't drawn (knees / elbows poked through on bends; v2.5.1 the
// chest through tight tops). The body's "Skin" slot gets M_Skin (the glTF material's textures and numbers copied over,
// masked): its 2nd UV is legs + 2 arms + 4 top bits per vertex (unreal/tools/export_assets.py add_hide_uv, from BodyMx's
// _HIDE_LEGS / _HIDE_ARMS / _HIDE_TOP), and HideLegs / HideArms / HideTop (the top's bit, -1 none) pick what to drop.
// Without M_Skin (an older import) the skin is drawn whole, as before.
static void SkinHide(UMeshComponent* C, const TArray<FName>& Slots, bool bLegs, bool bArms, int32 TopBit, UObject* Outer)
{
	UMaterialInterface* Base = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_Skin.M_Skin"), nullptr, LOAD_Quiet | LOAD_NoWarn);
	if (!Base) return;
	for (int32 I = 0; I < Slots.Num(); I++)
	{
		if (Slots[I] != FName(TEXT("Skin"))) continue;
		UMaterialInterface* Old = C->GetMaterial(I);
		UMaterialInstanceDynamic* MI = UMaterialInstanceDynamic::Create(Base, Outer);
		if (!MI || !Old) continue;
		for (const TCHAR* T : {TEXT("BaseColorTexture"), TEXT("NormalTexture")})
		{
			UTexture* Tex = nullptr;
			if (Old->GetTextureParameterValue(FHashedMaterialParameterInfo(T), Tex) && Tex) MI->SetTextureParameterValue(T, Tex);
		}
		for (const TCHAR* S : {TEXT("NormalScale"), TEXT("MetallicFactor"), TEXT("RoughnessFactor")})
		{
			float V = 0;
			if (Old->GetScalarParameterValue(FHashedMaterialParameterInfo(S), V)) MI->SetScalarParameterValue(S, V);
		}
		FLinearColor Col;
		if (Old->GetVectorParameterValue(FHashedMaterialParameterInfo(TEXT("BaseColorFactor")), Col)) MI->SetVectorParameterValue(TEXT("BaseColorFactor"), Col);
		MI->SetScalarParameterValue(TEXT("HideLegs"), bLegs ? 1.f : 0.f);
		MI->SetScalarParameterValue(TEXT("HideArms"), bArms ? 1.f : 0.f);
		MI->SetScalarParameterValue(TEXT("HideTop"), float(TopBit));
		C->SetMaterial(I, MI);
	}
}

// models.js PADDLE_FINISH: the rank reward faces (their pictures: unreal/tools/make_paddle_textures.py fin_<id>)
struct FDinkFinish { FString Edge; float Metal, Rough; };
static const FDinkFinish* DinkFinish(const FString& Id)
{
	static const TMap<FString, FDinkFinish> F = {
		{TEXT("gold"), {TEXT("#7a5a10"), 0.95f, 0.26f}}, {TEXT("platinum"), {TEXT("#9aa3ad"), 1.0f, 0.2f}},
		{TEXT("diamond"), {TEXT("#cfe9ff"), 0.35f, 0.06f}}, {TEXT("ruby"), {TEXT("#f4c542"), 0.3f, 0.08f}},
		{TEXT("champion"), {TEXT("#f4c542"), 0.55f, 0.22f}}};
	return F.Find(Id);
}

// makePaddleModel's face: a rank finish (its own picture, metal / gloss) or the pattern painted in the paddle colour and
// the pattern colour (paddlePatternTex). M_PaddleFace rebuilds the pattern from three baked layers: sRGB = F + W.r x base +
// W.g x acc + W.b x c2 (make_paddle_textures.py), so the colours go in as sRGB numbers.
static UMaterialInstanceDynamic* PaddleFace(const FDinkLook& Look, UObject* Outer)
{
	UMaterialInterface* Base = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_PaddleFace.M_PaddleFace"));
	if (!Base) return nullptr;
	auto Tex = [](const FString& N) { return LoadObject<UTexture>(nullptr, *(TEXT("/Game/Dink/Paddle/") + N + TEXT(".") + N)); };
	auto Srgb = [](const FLinearColor& L) { const FColor C = L.ToFColorSRGB(); return FLinearColor(C.R / 255.f, C.G / 255.f, C.B / 255.f); };
	UMaterialInstanceDynamic* MI = UMaterialInstanceDynamic::Create(Base, Outer);
	if (const FDinkFinish* Fin = DinkFinish(Look.PaddleFinish))
	{
		UTexture* F = Tex(TEXT("fin_") + Look.PaddleFinish);
		UTexture* Black = LoadObject<UTexture>(nullptr, TEXT("/Engine/EngineResources/Black.Black"));
		if (F && Black)
		{
			MI->SetTextureParameterValue(TEXT("TexF"), F); MI->SetTextureParameterValue(TEXT("TexW"), Black);
			MI->SetScalarParameterValue(TEXT("Metallic"), Fin->Metal); MI->SetScalarParameterValue(TEXT("Roughness"), Fin->Rough);
			return MI;
		}
	}
	const FString Pat = Look.PaddlePattern.IsEmpty() ? FString(TEXT("carbon")) : Look.PaddlePattern;
	UTexture* F = Tex(TEXT("pat_") + Pat + TEXT("_f")); UTexture* W = Tex(TEXT("pat_") + Pat + TEXT("_w"));
	if (!F || !W) { F = Tex(TEXT("pat_carbon_f")); W = Tex(TEXT("pat_carbon_w")); }
	if (F && W) { MI->SetTextureParameterValue(TEXT("TexF"), F); MI->SetTextureParameterValue(TEXT("TexW"), W); }
	const FLinearColor BaseL = Lin(Look.PaddleColor);
	FLinearColor AccL = Look.PatColor.IsEmpty() ? TrimColor(Look.PaddleColor) : Lin(Look.PatColor);
	if (Pat == TEXT("circuit") && Srgb(AccL).Equals(Srgb(BaseL), 0.5f / 255)) AccL = Lin(TEXT("#3dffa8"));   // (acc === base: its own green)
	MI->SetVectorParameterValue(TEXT("Base"), Srgb(BaseL));
	// topo blends THREE.Color(acc).r etc. (linear numbers) into the canvas as if they were sRGB
	MI->SetVectorParameterValue(TEXT("Acc"), Pat == TEXT("topo") ? FLinearColor(AccL.R, AccL.G, AccL.B) : Srgb(AccL));
	// camo's third colour: new THREE.Color(base).lerp(acc, 0.5).multiplyScalar(0.7), as a hex string
	MI->SetVectorParameterValue(TEXT("C2"), Srgb(LerpC(BaseL, AccL, 0.5f) * 0.7f));
	MI->SetScalarParameterValue(TEXT("Metallic"), 0.f); MI->SetScalarParameterValue(TEXT("Roughness"), 0.5f);
	return MI;
}

FDinkLook FDinkLook::Player()
{
	FDinkLook L;
	L.Shirt = TEXT("#2a9d8f"); L.Shorts = TEXT("#264653"); L.Skin = TEXT("#c68642"); L.Headwear = TEXT("hat"); L.HeadColor = TEXT("#ffffff");
	L.Hair = TEXT("short"); L.HairColor = TEXT("#3b2a1d"); L.Top = TEXT("tee"); L.Bottom = TEXT("shorts"); L.ShoeColor = TEXT("#f2f2f2");
	L.PaddleColor = TEXT("#e63946"); L.PaddleShape = TEXT("round"); L.GripColor = TEXT("#222222"); L.Height = 1;
	return L;
}

// settings.js P2_DEF: LOOK_DEF with P2's own colours, hair and outfit (local 2 players)
FDinkLook FDinkLook::Player2()
{
	FDinkLook L = Player();
	L.Shirt = TEXT("#e11d48"); L.Shorts = TEXT("#1f2937"); L.PaddleColor = TEXT("#f59e0b"); L.PaddleShape = TEXT("wide"); L.Hair = TEXT("ponytail");
	L.Skin = TEXT("#e0ac69"); L.Headwear = TEXT("visor"); L.Top = TEXT("tank"); L.Bottom = TEXT("skort"); L.HairColor = TEXT("#1d140e");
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

FDinkLook FDinkLook::FromJson(const FDinkJsonRef& R)
{
	const pickle::Json& J = R.J;
	FDinkLook L = Computer();
	auto Str = [&](const char* K, FString& Out) { if (J[K].isStr() && !J[K].s().empty()) Out = UTF8_TO_TCHAR(J[K].s().c_str()); };
	Str("shirt", L.Shirt); Str("shorts", L.Shorts); Str("skin", L.Skin); Str("headwear", L.Headwear); Str("headColor", L.HeadColor);
	Str("hair", L.Hair); Str("hairColor", L.HairColor); Str("top", L.Top); Str("bottom", L.Bottom); Str("shoeColor", L.ShoeColor);
	Str("paddleColor", L.PaddleColor); Str("paddleShape", L.PaddleShape); Str("gripColor", L.GripColor);
	if (!J["height"].isNullish()) L.Height = J["height"].toNumber();
	Str("sig", L.Sig);
	Str("glasses", L.Glasses); Str("chain", L.Chain); Str("ears", L.Ears); Str("watch", L.Watch);
	Str("ballTrail", L.BallTrail); Str("winFx", L.WinFx); Str("walkFx", L.WalkFx); Str("aura", L.Aura);
	Str("wristbands", L.Wristbands); Str("sleeve", L.Sleeve); Str("knees", L.Knees);
	Str("paddlePattern", L.PaddlePattern); Str("paddlePatColor", L.PatColor); Str("paddleFinish", L.PaddleFinish); Str("edgeColor", L.EdgeColor);
	Str("topDesign", L.TopDesign); Str("topDesign2", L.TopDesign2); Str("bottomDesign", L.BottomDesign); Str("bottomDesign2", L.BottomDesign2);
	Str("sockDesign", L.SockDesign); Str("sockDesign2", L.SockDesign2);
	Str("shoes", L.ShoeModel); Str("shoeAccent", L.ShoeAccent); Str("shoeSole", L.ShoeSole); Str("shoeLaces", L.ShoeLaces); Str("shoeFinish", L.ShoeFinish);
	Str("title", L.Title);
	return L;
}

void FDinkAthlete::Destroy()
{
	for (UActorComponent* C : Made) if (C) C->DestroyComponent();
	Made.Reset(); Wear.Reset(); Body = nullptr; Paddle = nullptr; Rig.Reset();
}

void FDinkAthlete::Parts(TArray<UPrimitiveComponent*>& Out) const
{
	for (UActorComponent* C : Made) if (UPrimitiveComponent* P = Cast<UPrimitiveComponent>(C)) Out.Add(P);
}

void FDinkAthlete::SetShown(bool bShow)
{
	for (UActorComponent* C : Made) if (UPrimitiveComponent* P = Cast<UPrimitiveComponent>(C)) P->SetVisibility(bShow);
	if (Show && (!bShow || !bShowOn)) Show->SetVisibility(false, true);   // (the showcase paddle only while ShowPaddle wants it)
}

pickle::Look FDinkLook::Sim() const
{
	pickle::Look L; L.paddleShape = TCHAR_TO_UTF8(*PaddleShape); L.height = Height; L.sig = TCHAR_TO_UTF8(*Sig);
	return L;
}

// cosmetics.js cosApply: the crown's centre, radius and point tips for a hair style ('short' if it has none), from
// Content/DinkRaw/crown.txt (Tools/import_designs.py: the CosCrown node's extras in cosmetics.glb)
static void CrownFit(const FString& Hair, FVector3d& C, TArray<FVector3d>& Tips, double& R)
{
	static TMap<FString, TArray<double>> Map; static bool bRead = false;
	if (!bRead)
	{
		bRead = true;
		TArray<FString> Lines;
		if (FFileHelper::LoadFileToStringArray(Lines, *(FPaths::ProjectContentDir() / TEXT("DinkRaw/crown.txt"))))
			for (const FString& L : Lines)
			{
				TArray<FString> W; L.ParseIntoArrayWS(W);
				if (W.Num() < 8 || (W.Num() - 5) % 3) continue;
				TArray<double>& V = Map.Add(W[0]);
				for (int32 I = 1; I < W.Num(); I++) V.Add(FCString::Atod(*W[I]));
			}
		if (!Map.Num()) UE_LOG(LogTemp, Warning, TEXT("DINK athlete: no DinkRaw/crown.txt (Tools/import_designs.py)"));
	}
	const TArray<double>* V = Map.Find(Hair); if (!V) V = Map.Find(TEXT("short"));
	Tips.Reset();
	if (!V) return;
	C = FVector3d((*V)[0], (*V)[1], (*V)[2]); R = (*V)[3];
	for (int32 I = 4; I + 2 < V->Num(); I += 3) Tips.Add(FVector3d((*V)[I], (*V)[I + 1], (*V)[I + 2]));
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
	Colors.Add(TEXT("ShoeSole"), Lin(Look.ShoeSole.IsEmpty() ? FString(TEXT("#fafafa")) : Look.ShoeSole));
	const FLinearColor Accent = Lin(Look.ShoeAccent.IsEmpty() ? Look.Shirt : Look.ShoeAccent);
	Colors.Add(TEXT("ShoeAccent"), Accent);
	Colors.Add(TEXT("ShoeLining"), Lin(Look.ShoeColor) * 0.3f);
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
	Owner->AddInstanceComponent(Body); Made.Add(Body);
	Tint(Body, Colors, SlotsOf(BodyMesh), Owner);

	// the outfit (models.js OUTFIT_MESHES; the chain and the other off-by-default extras stay off)
	TArray<FString> Parts = {TEXT("Socks")};
	FString TopName, BottomName;
	auto Pick = [&](const FString& V, const TMap<FString, FString>& Map, FString* Out = nullptr)
		{ if (const FString* S = Map.Find(V)) if (!S->IsEmpty()) { Parts.Add(*S); if (Out) *Out = *S; } };
	Pick(Look.Top, {{TEXT("tee"), TEXT("Shirt_tee")}, {TEXT("polo"), TEXT("Polo")}, {TEXT("tank"), TEXT("Shirt_tank")}, {TEXT("dress"), TEXT("Dress")},
		{TEXT("long"), TEXT("Shirt_long")}, {TEXT("hoodie"), TEXT("Hoodie")}, {TEXT("sweater"), TEXT("Sweater")}, {TEXT("jersey"), TEXT("Jersey")}}, &TopName);
	// (models.js setLook: under a dress the skort is drawn as the tight shorts; v2.11 bottoms.glb's bike / board / capris /
	// leggings / track pants)
	Pick(Look.Bottom == TEXT("skort") && Look.Top == TEXT("dress") ? FString(TEXT("shorts")) : Look.Bottom,
		{{TEXT("shorts"), TEXT("Shorts")}, {TEXT("skort"), TEXT("Skort")}, {TEXT("bball"), TEXT("Shorts_bball")},
		{TEXT("sweats"), TEXT("Sweatpants")}, {TEXT("joggers"), TEXT("Joggers")}, {TEXT("bike"), TEXT("Shorts_bike")}, {TEXT("board"), TEXT("Shorts_board")},
		{TEXT("capris"), TEXT("Capris")}, {TEXT("leggings"), TEXT("Leggings")}, {TEXT("track"), TEXT("Trackpants")}}, &BottomName);
	Pick(Look.Hair, {{TEXT("short"), TEXT("Hair_short")}, {TEXT("buzz"), TEXT("Hair_buzz")}, {TEXT("ponytail"), TEXT("Hair_ponytail")},
		{TEXT("bun"), TEXT("Hair_bun")}, {TEXT("long"), TEXT("Hair_long")},
		{TEXT("afro"), TEXT("Hair_buzz")}, {TEXT("curls"), TEXT("Hair_buzz")}, {TEXT("mohawk"), TEXT("Hair_buzz")}, {TEXT("spiky"), TEXT("Hair_short")}});
	Pick(Look.Headwear, {{TEXT("hat"), TEXT("Hat")}, {TEXT("headband"), TEXT("Headband")}, {TEXT("visor"), TEXT("Visor")},
		{TEXT("beanie"), TEXT("Beanie")}, {TEXT("bucket"), TEXT("Bucket")}, {TEXT("skimask"), TEXT("SkiMask")}, {TEXT("backcap"), TEXT("Hat")}});
	// shoes (models.js OUTFIT_MESHES.shoes: court / runner in athlete.glb, the rest from shoes.glb)
	FString ShoeName = TEXT("Shoes");
	Pick(Look.ShoeModel, {{TEXT("court"), TEXT("Shoes")}, {TEXT("runner"), TEXT("Shoes_runner")}, {TEXT("hightop"), TEXT("Shoes_hightop")},
		{TEXT("skate"), TEXT("Shoes_skate")}, {TEXT("procourt"), TEXT("Shoes_procourt")}, {TEXT("slipon"), TEXT("Shoes_slipon")}, {TEXT("chunky"), TEXT("Shoes_chunky")},
		{TEXT("retro"), TEXT("Shoes_retro")}, {TEXT("knit"), TEXT("Shoes_knit")}, {TEXT("strap"), TEXT("Shoes_strap")}}, &ShoeName);
	if (!Parts.Contains(ShoeName)) Parts.Add(ShoeName);
	// athlete.glb extras (models.js OUTFIT_MESHES glasses / wristbands / sleeve / knees)
	if (Look.Glasses == TEXT("on")) Parts.Add(TEXT("Sunglasses"));
	if (Look.Wristbands == TEXT("on")) Parts.Add(TEXT("Wristbands"));
	if (Look.Sleeve == TEXT("on")) Parts.Add(TEXT("Sleeve"));
	if (Look.Knees == TEXT("on")) Parts.Add(TEXT("KneeSleeves"));
	auto AddPart = [&](USkeletalMesh* M) -> USkeletalMeshComponent*
	{
		USkeletalMeshComponent* C = NewObject<USkeletalMeshComponent>(Owner);
		C->SetSkinnedAssetAndUpdate(M);
		C->SetMobility(EComponentMobility::Movable);
		C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		C->SetBoundsScale(2.f);
		C->RegisterComponent();
		C->AttachToComponent(Body, FAttachmentTransformRules::SnapToTargetNotIncludingScale);
		C->SetLeaderPoseComponent(Body);
		Owner->AddInstanceComponent(C); Made.Add(C);
		Tint(C, Colors, SlotsOf(M), Owner);
		Wear.Add(C);
		return C;
	};
	auto LoadPart = [](const FString& Name) -> USkeletalMesh*
	{   // athlete.glb, then bottoms.glb / shoes.glb (models.js attachBottom / attachShoe)
		for (const TCHAR* Dir : {ATH, BOTTOMS, SHOES})
			if (USkeletalMesh* M = LoadObject<USkeletalMesh>(nullptr, *(FString(Dir) + Name + TEXT(".") + Name), nullptr, LOAD_Quiet | LOAD_NoWarn)) return M;
		return nullptr;
	};
	for (int32 Pn = 0; Pn < Parts.Num(); Pn++)
	{
		FString Name = Parts[Pn];
		USkeletalMesh* M = LoadPart(Name);
		// (if shoes.glb / bottoms.glb are missing, wear the court shoes / shorts: the body has nothing under them)
		if (!M && Name == ShoeName && Name != TEXT("Shoes")) { Name = ShoeName = TEXT("Shoes"); M = LoadPart(Name); }
		if (!M && Name == BottomName && Name != TEXT("Shorts")) { Name = BottomName = TEXT("Shorts"); M = LoadPart(Name); }
		if (!M) { UE_LOG(LogTemp, Warning, TEXT("DINK athlete: no mesh %s"), *Name); continue; }
		USkeletalMeshComponent* C = AddPart(M);
		if (Name == TEXT("Sunglasses")) C->SetCastShadow(false);
		if (Name == ShoeName) ShoeFinish(C, Look, Accent, Name == TEXT("Shoes_runner"), Owner);
		// designs (models.js setLook: topDesign on the top's Shirt_* parts, bottomDesign on the bottom's Shorts* part,
		// sockDesign on Socks_knit; the colour '' = the design's own or a contrast of the garment colour)
		FString Def;
		if (Name == TopName)
		{
			const int32 D = DinkCust::DesignIndex(true, Look.TopDesign, &Def);
			const FLinearColor D2 = !Look.TopDesign2.IsEmpty() ? Lin(Look.TopDesign2) : !Def.IsEmpty() ? Lin(Def) : TrimColor(Look.Shirt);
			GarmentDesign(C, [](const FString& S) { return S.StartsWith(TEXT("Shirt_")) && S != TEXT("Shirt_stripe"); }, D, D2, FVector2D::ZeroVector, false, Owner);
		}
		else if (Name == BottomName || Name == TEXT("Socks"))
		{
			const bool bSock = Name == TEXT("Socks");
			const int32 D = DinkCust::DesignIndex(false, bSock ? Look.SockDesign : Look.BottomDesign, &Def);
			const FString& Pick2 = bSock ? Look.SockDesign2 : Look.BottomDesign2;
			const FLinearColor D2 = !Pick2.IsEmpty() ? Lin(Pick2) : !Def.IsEmpty() ? Lin(Def) : TrimColor(bSock ? FString(TEXT("#f4f4f4")) : Look.Shorts);
			GarmentDesign(C, [bSock](const FString& S) { return bSock ? S == TEXT("Socks_knit") : S.StartsWith(TEXT("Shorts")); }, D, D2, GarmentY(M, Name), true, Owner);
		}
	}

	// skin under long garments (models.js setLook: FULL_LEG bottoms, LONG_SLEEVES tops, the chosen top's bit)
	{
		static const TArray<FString> TopOrder = {TEXT("tee"), TEXT("polo"), TEXT("tank"), TEXT("dress"), TEXT("long"), TEXT("hoodie"), TEXT("sweater"), TEXT("jersey")};
		static const TSet<FString> FullLeg = {TEXT("Sweatpants"), TEXT("Joggers"), TEXT("Leggings"), TEXT("Trackpants")};
		const bool bLegs = FullLeg.Contains(BottomName);   // (the mesh actually worn: a missing bottoms.glb falls back to shorts)
		const bool bArms = Look.Top == TEXT("hoodie") || Look.Top == TEXT("sweater") || Look.Top == TEXT("long");
		SkinHide(Body, SlotsOf(BodyMesh), bLegs, bArms, FMath::Max(0, TopOrder.IndexOfByKey(Look.Top)), Owner);
	}

	// cosmetics.glb (cosmetics.js cosApply): fun hair / headwear, glasses, necklaces (one mesh per top), earrings, watches.
	// The pieces are skinned to the same skeleton. The shape keys the browser sets (hair_<style> on fun headwear: it sits on
	// that hair; 'over' on watches: over a long sleeve) come baked as their own meshes, '<name>__<key>' in cosmetics_fit
	// (unreal/tools/export_assets.py): a follower of the body can't take morphs of its own.
	static const TArray<FString> ProcHair = {TEXT("afro"), TEXT("curls"), TEXT("mohawk"), TEXT("spiky")};
	static const TSet<FString> HatLike = {TEXT("hat"), TEXT("backcap"), TEXT("beanie"), TEXT("bucket"), TEXT("visor"), TEXT("skimask"), TEXT("viking")};
	static const TSet<FString> ProcHead = {TEXT("halo"), TEXT("catears"), TEXT("horns"), TEXT("partyhat"), TEXT("viking"), TEXT("headphones")};
	struct FCos { FString Name; FString Fit; bool bShadow = true; bool bSilver = false; };
	TArray<FCos> Cos;
	if (ProcHair.Contains(Look.Hair) && !HatLike.Contains(Look.Headwear)) Cos.Add({TEXT("CosHair_") + Look.Hair});
	if (ProcHead.Contains(Look.Headwear)) Cos.Add({TEXT("CosHead_") + Look.Headwear, ProcHair.Contains(Look.Hair) ? TEXT("hair_") + Look.Hair : FString()});
	if (Look.Headwear == TEXT("crown")) Cos.Add({TEXT("CosCrown"), Look.Hair == TEXT("short") ? FString() : TEXT("hair_") + Look.Hair});   // (the base mesh = short hair)
	if (Look.Glasses != TEXT("off") && Look.Glasses != TEXT("on") && !Look.Glasses.IsEmpty()) Cos.Add({TEXT("CosGlasses_") + Look.Glasses, FString(), false});
	if (Look.Chain != TEXT("off") && !Look.Chain.IsEmpty())
	{
		const FString St = Look.Chain == TEXT("on") || Look.Chain == TEXT("silver") ? FString(TEXT("gold")) : Look.Chain;
		Cos.Add({TEXT("CosNeck_") + St + TEXT("_") + Look.Top, FString(), true, Look.Chain == TEXT("silver")});
	}
	if (!Look.Ears.IsEmpty()) Cos.Add({TEXT("CosEars_") + Look.Ears});
	if (!Look.Watch.IsEmpty())
		Cos.Add({TEXT("CosWatch_") + Look.Watch, Look.Top == TEXT("long") || Look.Top == TEXT("hoodie") || Look.Top == TEXT("sweater") ? FString(TEXT("over")) : FString()});
	TMap<FString, FLinearColor> CosCol;
	CosCol.Add(TEXT("Cos_Hair"), Lin(Look.HairColor));
	CosCol.Add(TEXT("Cos_HeadColor"), Lin(Look.HeadColor));
	CosCol.Add(TEXT("Cos_Shell"), Lin(Look.HeadColor));
	CosCol.Add(TEXT("Cos_Party"), Lin(Look.HeadColor));
	CosCol.Add(TEXT("Cos_Crown"), Lin(TEXT("#f4c542")));   // (cosmetics.js COS_MATS: gold, metal, roughness 0.24)
	for (const FCos& P : Cos)
	{
		USkeletalMesh* M = nullptr;
		if (!P.Fit.IsEmpty()) { const FString N = P.Name + TEXT("__") + P.Fit; M = LoadObject<USkeletalMesh>(nullptr, *(FString(COSFIT) + N + TEXT(".") + N)); }
		if (!M) M = LoadObject<USkeletalMesh>(nullptr, *(FString(COS) + P.Name + TEXT(".") + P.Name));
		if (!M) { UE_LOG(LogTemp, Warning, TEXT("DINK athlete: no cosmetic %s"), *P.Name); continue; }
		USkeletalMeshComponent* C = AddPart(M);
		C->SetCastShadow(P.bShadow);
		const TArray<FName> Slots = SlotsOf(M);
		for (int32 I = 0; I < Slots.Num(); I++)
		{
			const FString Slot = Slots[I].ToString();
			const bool Silver = P.bSilver && Slot == TEXT("Cos_Gold");
			const FLinearColor* Col = CosCol.Find(Slot);
			if (!Col && !Silver) continue;
			UMaterialInstanceDynamic* MI = UMaterialInstanceDynamic::Create(C->GetMaterial(I), Owner);
			if (!MI) continue;
			MI->SetVectorParameterValue(TEXT("BaseColorFactor"), Silver ? Lin(TEXT("#dfe3e8")) : *Col);
			if (Silver) MI->SetScalarParameterValue(TEXT("RoughnessFactor"), 0.22f);
			if (Slot == TEXT("Cos_Crown")) { MI->SetScalarParameterValue(TEXT("MetallicFactor"), 1.f); MI->SetScalarParameterValue(TEXT("RoughnessFactor"), 0.24f); }
			C->SetMaterial(I, MI);
		}
	}

	// the paddle (models.js makePaddleModel: no decal, accent only on the collar), and a second one for the lobby stage's
	// showcase (ShowPaddle: face-on to the camera on Customize -> Paddle / a paddle tried on in the Shop)
	Paddle = MakePaddle(Owner, Parent, Look);
	HeadNode = -1; CrownTip.Reset();
	if (Look.Headwear == TEXT("crown")) { CrownFit(Look.Hair, CrownC, CrownTip, CrownR); if (CrownTip.Num()) HeadNode = Rig->find("head"); }
	Show = MakePaddle(Owner, Parent, Look);
	if (Show) Show->SetVisibility(false, true);
	return true;
}

USceneComponent* FDinkAthlete::MakePaddle(AActor* Owner, USceneComponent* Parent, const FDinkLook& Look)
{
	USceneComponent* Paddle = NewObject<USceneComponent>(Owner);
	Paddle->SetMobility(EComponentMobility::Movable);
	Paddle->RegisterComponent();
	Paddle->AttachToComponent(Parent, FAttachmentTransformRules::KeepWorldTransform);
	Owner->AddInstanceComponent(Paddle); Made.Add(Paddle);
	const FDinkFinish* Fin = DinkFinish(Look.PaddleFinish);
	TMap<FString, FLinearColor> PadCol;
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
		Owner->AddInstanceComponent(C); Made.Add(C);
		TArray<FName> Slots; for (const FStaticMaterial& S : M->GetStaticMaterials()) Slots.Add(S.MaterialSlotName);
		// (Tint keys on the part before '_': the paddle's material names have none, so map them whole)
		for (int32 I = 0; I < Slots.Num(); I++)
		{
			const FString Slot = Slots[I].ToString();
			if (Slot == TEXT("PaddleFace")) { if (UMaterialInstanceDynamic* MI = PaddleFace(Look, Owner)) { C->SetMaterial(I, MI); continue; } }
			const bool Edge = Slot == TEXT("PaddleGuard") || Slot == TEXT("PaddleCap");
			const FLinearColor* Col = PadCol.Find(Slot);
			if (!Col && !(Edge && (Fin || !Look.EdgeColor.IsEmpty()))) continue;
			if (UMaterialInstanceDynamic* MI = UMaterialInstanceDynamic::Create(C->GetMaterial(I), Owner))
			{
				if (Edge && Fin)   // a rank finish's edge: its colour, metallic (makePaddleModel)
				{
					MI->SetVectorParameterValue(TEXT("BaseColorFactor"), Lin(Fin->Edge));
					MI->SetScalarParameterValue(TEXT("MetallicFactor"), 0.85f); MI->SetScalarParameterValue(TEXT("RoughnessFactor"), 0.3f);
				}
				else if (Edge) MI->SetVectorParameterValue(TEXT("BaseColorFactor"), Lin(Look.EdgeColor));   // v2.10 edge guard colour
				else MI->SetVectorParameterValue(TEXT("BaseColorFactor"), *Col);
				C->SetMaterial(I, MI);
			}
		}
	}
	return Paddle;
}

void FDinkAthlete::ShowPaddle(bool bOn, const FVector3d& P, double Yaw)
{
	if (!Show) return;
	if (bShowOn != bOn) { bShowOn = bOn; Show->SetVisibility(bOn, true); }
	if (!bOn) return;
	// the paddle frame (world.js applyPose: +X across, +Y tip, +Z face normal) turned by Yaw from facing -z (the stage camera)
	const double C = FMath::Cos(Yaw), S = FMath::Sin(Yaw);
	const rig::V N(-S, 0, -C), Up(0, 1, 0), X(-C, 0, S);   // X x Up = N: a proper rotation
	const rig::M4 Pm = rig::compose(rig::V(P.X, P.Y, P.Z), rig::fromBasis(X, Up, N), rig::V(Height, Height, Height));
	Show->SetWorldTransform(FTransform(GStaticInv * ToF(Pm) * GameToWorld()));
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
	VisP = FVector3d(Vis.P.x, Vis.P.y, Vis.P.z); VisXa = FVector3d(Vis.xa.x, Vis.xa.y, Vis.xa.z);
	VisTip = FVector3d(Vis.tip.x, Vis.tip.y, Vis.tip.z); VisN = FVector3d(Vis.n.x, Vis.n.y, Vis.n.z); bVis = true;
	const rig::Q Qp = rig::fromBasis(rig::V(Vis.xa.x, Vis.xa.y, Vis.xa.z), rig::V(Vis.tip.x, Vis.tip.y, Vis.tip.z), rig::V(Vis.n.x, Vis.n.y, Vis.n.z));
	const rig::M4 Pm = rig::compose(rig::V(Vis.P.x, Vis.P.y, Vis.P.z), Qp, rig::V(Height, Height, Height));
	Paddle->SetWorldTransform(FTransform(GStaticInv * ToF(Pm) * G));
}

bool FDinkAthlete::PaddleFrame(FVector3d& P, FVector3d& Xa, FVector3d& Tip, FVector3d& N) const
{
	if (!bVis) return false;
	P = VisP; Xa = VisXa; Tip = VisTip; N = VisN; return true;
}

bool FDinkAthlete::CrownPoints(FVector3d& C, TArray<FVector3d>& Tips, double& R)
{
	if (!IsValid() || HeadNode < 0 || !CrownTip.Num() || !bVis) return false;
	// the bind-pose point through the head bone's skinning (world.js: head world x head rest inverse)
	const rig::M4 W = Rig->world(HeadNode), Rest = Rig->restWorld(HeadNode);
	auto At = [&](const FVector3d& G) { const rig::V Q = rig::applyM(W, rig::worldToLocal(Rest, rig::V(G.X, G.Y, G.Z))); return FVector3d(Q.x, Q.y, Q.z); };
	C = At(CrownC);
	Tips.Reset();
	for (const FVector3d& T : CrownTip) Tips.Add(At(T));   // (the tips are bind-pose points too)
	R = CrownR * Height * 0.92;   // (rig.crownR x the root's scale: height x the style's 0.92)
	return true;
}

bool FDinkAthlete::BonePos(const char* Name, FVector3d& Out) const
{
	if (!IsValid()) return false;
	const int32 I = Rig->find(Name);
	if (I < 0) return false;
	const rig::V P = rig::mpos(Rig->world(I));
	Out = FVector3d(P.x, P.y, P.z);
	return true;
}

void FDinkAthlete::ShowPaddleParts(TArray<UPrimitiveComponent*>& Out) const
{
	if (!Show) return;
	TArray<USceneComponent*> Kids;
	Show->GetChildrenComponents(true, Kids);
	for (USceneComponent* C : Kids) if (UPrimitiveComponent* P = Cast<UPrimitiveComponent>(C)) Out.Add(P);
	if (UPrimitiveComponent* P = Cast<UPrimitiveComponent>(Show)) Out.Add(P);
}

// ---------------------------------------------------------------- Customize
namespace DinkCust
{
static const TArray<FString> CLOTH = {TEXT("#ffffff"), TEXT("#222222"), TEXT("#e63946"), TEXT("#f97316"), TEXT("#ffd166"), TEXT("#2a9d8f"),
	TEXT("#264653"), TEXT("#1d4ed8"), TEXT("#19d3ff"), TEXT("#7b2cf0"), TEXT("#ff4f9a"), TEXT("#06d6a0"), TEXT("#8d99ae"), TEXT("#d4ff3a")};
// models.js TOP_DESIGNS / BOTTOM_DESIGNS: [id, name, default second colour ('' = a contrast of the garment colour)]
struct FDesign { const TCHAR* Id; const TCHAR* Name; const TCHAR* Col; };
static const TArray<FDesign>& TopDesigns()
{
	static const TArray<FDesign> D = {{TEXT(""), TEXT("Plain"), TEXT("")}, {TEXT("hoops"), TEXT("Hoops"), TEXT("")}, {TEXT("pinstripes"), TEXT("Pinstripes"), TEXT("")},
		{TEXT("sash"), TEXT("Sash"), TEXT("")}, {TEXT("split"), TEXT("Split"), TEXT("")}, {TEXT("sleeves"), TEXT("Contrast sleeves"), TEXT("")},
		{TEXT("panels"), TEXT("Side panels"), TEXT("")}, {TEXT("chevron"), TEXT("Chevrons"), TEXT("")}, {TEXT("gradient"), TEXT("Fade"), TEXT("")},
		{TEXT("dots"), TEXT("Polka Dots"), TEXT("")}, {TEXT("argyle"), TEXT("Argyle"), TEXT("")}, {TEXT("waves"), TEXT("Waves"), TEXT("")},
		{TEXT("checker"), TEXT("Checkerboard"), TEXT("")}, {TEXT("pixel"), TEXT("Pixels"), TEXT("")}, {TEXT("tiger"), TEXT("Tiger Stripes"), TEXT("#161616")},
		{TEXT("camo"), TEXT("Camo"), TEXT("#4b5d2c")}, {TEXT("tiedye"), TEXT("Tie-Dye"), TEXT("")}, {TEXT("flames"), TEXT("Flames"), TEXT("#ff6a00")},
		{TEXT("lightning"), TEXT("Lightning"), TEXT("#ffe14a")}, {TEXT("galaxy"), TEXT("Galaxy"), TEXT("#7b5cff")}, {TEXT("holo"), TEXT("Holographic"), TEXT("")},
		{TEXT("gold"), TEXT("Gold Trim"), TEXT("#f4c542")}};
	return D;
}
static const TArray<FDesign>& BottomDesigns()
{
	static const TArray<FDesign> D = {{TEXT(""), TEXT("Plain"), TEXT("")}, {TEXT("stripe"), TEXT("Side stripe"), TEXT("")}, {TEXT("triple"), TEXT("Three stripes"), TEXT("")},
		{TEXT("piping"), TEXT("Piping"), TEXT("")}, {TEXT("block"), TEXT("Colour block"), TEXT("")}, {TEXT("twotone"), TEXT("Two-tone"), TEXT("")},
		{TEXT("cuffs"), TEXT("Waistband & cuffs"), TEXT("")}, {TEXT("camo"), TEXT("Camo"), TEXT("#4b5d2c")}, {TEXT("checker"), TEXT("Checker"), TEXT("")},
		{TEXT("splatter"), TEXT("Paint splatter"), TEXT("")}, {TEXT("tiger"), TEXT("Tiger"), TEXT("#161616")}, {TEXT("flames"), TEXT("Flames"), TEXT("#ff6a00")},
		{TEXT("lightning"), TEXT("Lightning"), TEXT("#ffe14a")}, {TEXT("galaxy"), TEXT("Galaxy"), TEXT("#7b5cff")}, {TEXT("goldpipe"), TEXT("Gold piping"), TEXT("#f4c542")}};
	return D;
}
static TArray<FString> TopDesignIds() { TArray<FString> R; for (const FDesign& D : TopDesigns()) R.Add(D.Id); return R; }
static TArray<FString> TopDesignNames() { TArray<FString> R; for (const FDesign& D : TopDesigns()) R.Add(D.Name); return R; }
static TArray<FString> BottomDesignIds() { TArray<FString> R; for (const FDesign& D : BottomDesigns()) R.Add(D.Id); return R; }
static TArray<FString> BottomDesignNames() { TArray<FString> R; for (const FDesign& D : BottomDesigns()) R.Add(D.Name); return R; }
int32 DesignIndex(bool bTop, const FString& Id, FString* DefCol)
{
	const TArray<FDesign>& L = bTop ? TopDesigns() : BottomDesigns();
	for (int32 I = 0; I < L.Num(); I++) if (Id == L[I].Id) { if (DefCol) *DefCol = L[I].Col; return I; }
	if (DefCol) DefCol->Reset();
	return 0;
}
struct FDef { const TCHAR* Name; const TCHAR* Key; TArray<FString> Vals; TArray<FString> Labels; };
// menu.js Top colour / Face colour: PALETTE + careerColors(key) + the colour packs (open ones first, then the locked
// ones). Here every reward / pack colour is in the list once; the Customize screen hides a career colour until its
// trophy is won and locks a pack colour below its level (RewardTour / PackLevel).
static TArray<FString> WithRewards(const char* Key)
{
	TArray<FString> V = CLOTH;
	for (const pickle::Tour& T : pickle::TOURS)
		if (!strcmp(T.reward.key, Key) || !strcmp(T.reward.key, "both")) V.AddUnique(FString(UTF8_TO_TCHAR(T.reward.color)).ToLower());
	for (const pickle::ColorPack& P : pickle::COLOR_PACKS) for (const std::string& C : P.cols) V.AddUnique(FString(UTF8_TO_TCHAR(C.c_str())).ToLower());
	return V;
}
// profile.js TITLES (the DEV title is left out: it needs a developer's account, which the app doesn't have yet)
static TArray<FString> TitleIds() { TArray<FString> R; for (const pickle::Title& T : pickle::TITLES) if (strcmp(T.id, "dev")) R.Add(UTF8_TO_TCHAR(T.id)); return R; }
static TArray<FString> TitleNames() { TArray<FString> R; for (const pickle::Title& T : pickle::TITLES) if (strcmp(T.id, "dev")) R.Add(UTF8_TO_TCHAR(T.name)); return R; }
static const TArray<FDef>& Defs()
{
	static const TArray<FDef> D = {
		{TEXT("Skin tone"), TEXT("skin"), {TEXT("#f5d0b0"), TEXT("#e8b48a"), TEXT("#c68642"), TEXT("#a0673a"), TEXT("#8d5524"), TEXT("#5c3a1e")}, {}},
		{TEXT("Height"), TEXT("height"), {TEXT("0.94"), TEXT("1"), TEXT("1.06")}, {TEXT("Short"), TEXT("Medium"), TEXT("Tall")}},
		{TEXT("Hair style"), TEXT("hair"), {TEXT("short"), TEXT("buzz"), TEXT("ponytail"), TEXT("bun"), TEXT("long"), TEXT("none"), TEXT("afro"), TEXT("curls"), TEXT("mohawk"), TEXT("spiky")},
			{TEXT("Short"), TEXT("Buzz"), TEXT("Ponytail"), TEXT("Bun"), TEXT("Long"), TEXT("Bald"), TEXT("Afro"), TEXT("Curls"), TEXT("Mohawk"), TEXT("Spiky")}},
		{TEXT("Hair colour"), TEXT("hairColor"), {TEXT("#1a1410"), TEXT("#3b2a1d"), TEXT("#6b4423"), TEXT("#b5651d"), TEXT("#e0c068"), TEXT("#d9d9d9"), TEXT("#c0392b"), TEXT("#6c5ce7")}, {}},
		{TEXT("Headwear"), TEXT("headwear"), {TEXT("none"), TEXT("hat"), TEXT("backcap"), TEXT("visor"), TEXT("headband"), TEXT("beanie"), TEXT("bucket"),
			TEXT("partyhat"), TEXT("headphones"), TEXT("catears"), TEXT("horns"), TEXT("viking"), TEXT("halo"), TEXT("crown")},
			{TEXT("None"), TEXT("Cap"), TEXT("Backwards cap"), TEXT("Visor"), TEXT("Headband"), TEXT("Beanie"), TEXT("Bucket hat"),
			TEXT("Party hat"), TEXT("Headphones"), TEXT("Cat ears"), TEXT("Devil horns"), TEXT("Viking helmet"), TEXT("Halo"), TEXT("Pickle King crown")}},
		{TEXT("Headwear colour"), TEXT("headColor"), CLOTH, {}},
		{TEXT("Top"), TEXT("top"), {TEXT("tee"), TEXT("polo"), TEXT("tank"), TEXT("long"), TEXT("hoodie"), TEXT("sweater"), TEXT("jersey"), TEXT("dress")},
			{TEXT("Tee"), TEXT("Polo"), TEXT("Tank"), TEXT("Long sleeve"), TEXT("Hoodie"), TEXT("Sweater"), TEXT("Jersey"), TEXT("Dress")}},
		{TEXT("Top colour"), TEXT("shirt"), WithRewards("cloth"), {}},
		{TEXT("Bottom"), TEXT("bottom"), {TEXT("shorts"), TEXT("skort"), TEXT("bball"), TEXT("sweats"), TEXT("joggers"), TEXT("bike"), TEXT("board"),
			TEXT("capris"), TEXT("leggings"), TEXT("track")},
			{TEXT("Shorts"), TEXT("Skort"), TEXT("Basketball"), TEXT("Sweatpants"), TEXT("Joggers"), TEXT("Bike shorts"), TEXT("Board shorts"),
			TEXT("Capris"), TEXT("Leggings"), TEXT("Track pants")}},
		{TEXT("Bottom colour"), TEXT("shorts"), CLOTH, {}},
		{TEXT("Upper colour"), TEXT("shoeColor"), CLOTH, {}},
		{TEXT("Paddle shape"), TEXT("paddleShape"), {TEXT("round"), TEXT("elongated"), TEXT("wide")}, {TEXT("Standard"), TEXT("Elongated"), TEXT("Wide body")}},
		{TEXT("Paddle colour"), TEXT("paddleColor"), WithRewards("paddle"), {}},
		{TEXT("Grip colour"), TEXT("gripColor"), CLOTH, {}},
		{TEXT("Signature move"), TEXT("sig"), {TEXT("super"), TEXT("freeze"), TEXT("feather"), TEXT("thunder"), TEXT("moon"), TEXT("banana")},
			{TEXT("Super Strike"), TEXT("Freeze"), TEXT("Feather Drop"), TEXT("Thunder Smash"), TEXT("Moonball"), TEXT("Banana Drive")}},
		// accessories (packs.js COS_LISTS)
		{TEXT("Glasses"), TEXT("glasses"), {TEXT("off"), TEXT("on"), TEXT("round"), TEXT("aviator"), TEXT("heart"), TEXT("star"), TEXT("shield")},
			{TEXT("None"), TEXT("Sunglasses"), TEXT("Round"), TEXT("Aviators"), TEXT("Heart"), TEXT("Star"), TEXT("Shield shades")}},
		{TEXT("Necklace"), TEXT("chain"), {TEXT("off"), TEXT("on"), TEXT("silver"), TEXT("pearls"), TEXT("cuban"), TEXT("medallion")},
			{TEXT("None"), TEXT("Gold chain"), TEXT("Silver chain"), TEXT("Pearls"), TEXT("Cuban link"), TEXT("Medallion")}},
		{TEXT("Earrings"), TEXT("ears"), {TEXT(""), TEXT("studs"), TEXT("hoops"), TEXT("diamonds")}, {TEXT("None"), TEXT("Studs"), TEXT("Hoops"), TEXT("Diamonds")}},
		{TEXT("Watch"), TEXT("watch"), {TEXT(""), TEXT("sport"), TEXT("smart"), TEXT("gold")}, {TEXT("None"), TEXT("Sport"), TEXT("Smart"), TEXT("Gold")}},
		{TEXT("Wristbands"), TEXT("wristbands"), {TEXT("off"), TEXT("on")}, {TEXT("Off"), TEXT("On")}},
		{TEXT("Compression sleeve"), TEXT("sleeve"), {TEXT("off"), TEXT("on")}, {TEXT("Off"), TEXT("On")}},
		{TEXT("Knee sleeves"), TEXT("knees"), {TEXT("off"), TEXT("on")}, {TEXT("Off"), TEXT("On")}},
		// effects (packs.js COS_LISTS trail / winfx / walkfx / aura)
		{TEXT("Ball trail"), TEXT("ballTrail"), {TEXT(""), TEXT("ice"), TEXT("fire"), TEXT("gold"), TEXT("rainbow"), TEXT("electric"), TEXT("smoke"), TEXT("hearts"), TEXT("comet")},
			{TEXT("Standard"), TEXT("Ice"), TEXT("Fire"), TEXT("Gold"), TEXT("Rainbow"), TEXT("Electric"), TEXT("Smoke"), TEXT("Hearts"), TEXT("Comet")}},
		{TEXT("Point-win effect"), TEXT("winFx"), {TEXT(""), TEXT("confetti"), TEXT("sparks"), TEXT("stars"), TEXT("fireworks"), TEXT("lightning"), TEXT("royal"),
			TEXT("bubbles"), TEXT("coins"), TEXT("shockwave")},
			{TEXT("None"), TEXT("Confetti"), TEXT("Sparks"), TEXT("Star burst"), TEXT("Fireworks"), TEXT("Lightning strike"), TEXT("Royal shower"),
			TEXT("Bubbles"), TEXT("Coin rain"), TEXT("Shockwave")}},
		{TEXT("Walkout effect"), TEXT("walkFx"), {TEXT(""), TEXT("smoke"), TEXT("sparkles"), TEXT("flames"), TEXT("aura"), TEXT("storm"), TEXT("petals"), TEXT("ice"), TEXT("pixel")},
			{TEXT("None"), TEXT("Smoke"), TEXT("Sparkles"), TEXT("Flames"), TEXT("Aura"), TEXT("Storm"), TEXT("Petals"), TEXT("Ice"), TEXT("Pixel")}},
		{TEXT("Aura"), TEXT("aura"), {TEXT(""), TEXT("golddust"), TEXT("frost"), TEXT("shadow"), TEXT("electric"), TEXT("rainbow"), TEXT("ember")},
			{TEXT("None"), TEXT("Gold Dust"), TEXT("Frost"), TEXT("Shadow"), TEXT("Electric"), TEXT("Rainbow"), TEXT("Ember")}},
		// the paddle face (models.js PADDLE_PATTERNS / PADDLE_FINISH, menu.js Paddle) and the ball (settings.js PALETTE.ball, BALL_SKINS)
		{TEXT("Pattern"), TEXT("paddlePattern"), {TEXT("carbon"), TEXT("stripes"), TEXT("split"), TEXT("dots"), TEXT("checker"), TEXT("chevron"),
			TEXT("waves"), TEXT("gradient"), TEXT("stars"), TEXT("hex"), TEXT("flames"), TEXT("lightning"), TEXT("camo"), TEXT("galaxy"),
			TEXT("marble"), TEXT("pixelp"), TEXT("sunset"), TEXT("neon"), TEXT("tigerp"), TEXT("graffiti"), TEXT("circuit"), TEXT("holo"),
			TEXT("topo"), TEXT("aurora")},
			{TEXT("Carbon"), TEXT("Stripes"), TEXT("Two-tone"), TEXT("Polka dots"), TEXT("Checker"), TEXT("Chevron"), TEXT("Waves"), TEXT("Fade"),
			TEXT("Stars"), TEXT("Honeycomb"), TEXT("Flames"), TEXT("Lightning"), TEXT("Camo"), TEXT("Galaxy"), TEXT("Marble"), TEXT("Pixel"),
			TEXT("Sunset"), TEXT("Neon Grid"), TEXT("Tiger"), TEXT("Graffiti"), TEXT("Circuit"), TEXT("Hologram"), TEXT("Topo"), TEXT("Aurora")}},
		{TEXT("Pattern colour"), TEXT("paddlePatColor"), {TEXT("#111111"), TEXT("#e63946"), TEXT("#1d4ed8"), TEXT("#111827"), TEXT("#f59e0b"),
			TEXT("#22c55e"), TEXT("#7c3aed"), TEXT("#ec4899"), TEXT("#0ea5e9"), TEXT("#ffffff"), TEXT("#64748b"), TEXT("#14b8a6"), TEXT("#facc15")}, {}},
		{TEXT("Rank finish"), TEXT("paddleFinish"), {TEXT(""), TEXT("gold"), TEXT("platinum"), TEXT("diamond"), TEXT("ruby"), TEXT("champion")},
			{TEXT("None"), TEXT("Gold"), TEXT("Platinum"), TEXT("Diamond"), TEXT("Ruby"), TEXT("Champion")}},
		{TEXT("Edge guard colour"), TEXT("edgeColor"), CLOTH, {}},
		{TEXT("Ball colour"), TEXT("ballColor"), {TEXT("#f4d35e"), TEXT("#a3e635"), TEXT("#f97316"), TEXT("#ffffff"), TEXT("#ec4899"),
			TEXT("#22d3ee"), TEXT("#ef4444"), TEXT("#facc15")}, {}},
		{TEXT("Ball design (only you see it)"), TEXT("ballSkin"), {TEXT(""), TEXT("twotone"), TEXT("stripe"), TEXT("swirl"), TEXT("rainbow"),
			TEXT("glow"), TEXT("galaxy"), TEXT("checker"), TEXT("lava")},
			{TEXT("Classic"), TEXT("Two-tone"), TEXT("Racing stripe"), TEXT("Swirl"), TEXT("Rainbow"), TEXT("Glow"), TEXT("Galaxy"), TEXT("Checker"), TEXT("Lava")}},
		// clothing designs (models.js TOP_DESIGNS / BOTTOM_DESIGNS: the index is M_Garment's Design)
		{TEXT("Top design"), TEXT("topDesign"), TopDesignIds(), TopDesignNames()},
		{TEXT("Design colour"), TEXT("topDesign2"), CLOTH, {}},
		{TEXT("Bottom design"), TEXT("bottomDesign"), BottomDesignIds(), BottomDesignNames()},
		{TEXT("Bottom design colour"), TEXT("bottomDesign2"), CLOTH, {}},
		{TEXT("Socks design"), TEXT("sockDesign"), BottomDesignIds(), BottomDesignNames()},
		{TEXT("Socks design colour"), TEXT("sockDesign2"), CLOTH, {}},
		// shoes (models.js SHOE_MODELS / SHOE_FINISHES, menu.js Shoes)
		{TEXT("Shoes"), TEXT("shoes"), {TEXT("court"), TEXT("runner"), TEXT("hightop"), TEXT("skate"), TEXT("procourt"), TEXT("slipon"), TEXT("chunky"),
			TEXT("retro"), TEXT("knit"), TEXT("strap")},
			{TEXT("Court"), TEXT("Runner"), TEXT("Hi-Top"), TEXT("Skate"), TEXT("Pro Court"), TEXT("Slip-On"), TEXT("Chunky Trainer"), TEXT("Retro Runner"),
			TEXT("Knit"), TEXT("Strap Court")}},
		{TEXT("Accent"), TEXT("shoeAccent"), CLOTH, {}},
		{TEXT("Sole"), TEXT("shoeSole"), CLOTH, {}},
		{TEXT("Laces"), TEXT("shoeLaces"), CLOTH, {}},
		{TEXT("Shoe finish"), TEXT("shoeFinish"), {TEXT(""), TEXT("patent"), TEXT("metal"), TEXT("glow")}, {TEXT("Standard"), TEXT("Patent"), TEXT("Metallic"), TEXT("Glow")}},
		// Personality (menu.js): the title shown in your walkout intro
		{TEXT("Title"), TEXT("title"), TitleIds(), TitleNames()}};
	return D;
}
const TArray<FString>& Categories()
{
	static const TArray<FString> C = {TEXT("Body"), TEXT("Hair"), TEXT("Headwear"), TEXT("Outfit"), TEXT("Shoes"), TEXT("Accessories"), TEXT("Paddle"),
		TEXT("Ball"), TEXT("Effects"), TEXT("Signature"), TEXT("Personality")};
	return C;
}
TArray<int32> FieldsOf(int32 C)
{
	switch (C)
	{
	case 0: return {Skin, Height};
	case 1: return {Hair, HairColor};
	case 2: return {Headwear, HeadColor};
	case 3: return {Top, Shirt, TopDesign, TopDesign2, Bottom, Shorts, BottomDesign, BottomDesign2, SockDesign, SockDesign2};
	case 4: return {ShoeModel, Shoes, ShoeAccent, ShoeSole, ShoeLaces, ShoeFinish};
	case 5: return {Glasses, Chain, Ears, Watch, Wristbands, Sleeve, Knees};
	case 6: return {PaddleShape, PaddleColor, PaddleFinish, PaddlePattern, PatColor, Grip, EdgeColor};   // (menu.js Paddle's order)
	case 7: return {BallColor, BallSkin};
	case 8: return {BallTrail, WinFx, WalkFx, Aura};
	case 9: return {Signature};
	default: return {Title};
	}
}
FString FieldName(int32 F) { return Defs()[F].Name; }
bool IsColor(int32 F) { return Defs()[F].Labels.Num() == 0; }
const TArray<FString>& Values(int32 F) { return Defs()[F].Vals; }
FString Label(int32 F, int32 I) { return Defs()[F].Labels.IsValidIndex(I) ? Defs()[F].Labels[I] : Defs()[F].Vals[I]; }
const TCHAR* Key(int32 F) { return Defs()[F].Key; }
int32 SigCategory() { return 9; }
FString RewardTour(int32 F, const FString& V)
{
	if (F != Shirt && F != PaddleColor) return FString();
	const char* Key = F == Shirt ? "cloth" : "paddle";
	for (const pickle::Tour& T : pickle::TOURS)
		if ((!strcmp(T.reward.key, Key) || !strcmp(T.reward.key, "both")) && V.Equals(UTF8_TO_TCHAR(T.reward.color), ESearchCase::IgnoreCase)) return UTF8_TO_TCHAR(T.id);
	return FString();
}
int32 PackLevel(int32 F, const FString& V)
{
	if (F != Shirt && F != PaddleColor) return 0;
	for (const pickle::ColorPack& P : pickle::COLOR_PACKS)
		for (const std::string& C : P.cols) if (V.Equals(UTF8_TO_TCHAR(C.c_str()), ESearchCase::IgnoreCase)) return P.level;
	return 0;
}
int32 FxCategory() { return 8; }
static const TSet<FString>& PackPatterns()   // PADDLE_PATTERNS with need 'pack' (+ marble / pixelp, free pack items)
{
	static const TSet<FString> P = {TEXT("marble"), TEXT("pixelp"), TEXT("sunset"), TEXT("neon"), TEXT("tigerp"), TEXT("graffiti"), TEXT("circuit"),
		TEXT("holo"), TEXT("topo"), TEXT("aurora")};
	return P;
}
int32 PatternLevel(const FString& V)
{
	return V == TEXT("flames") ? 4 : V == TEXT("lightning") ? 5 : V == TEXT("camo") ? 7 : V == TEXT("galaxy") ? 9 : 0;
}
int32 FinishRank(const FString& V)
{
	return V == TEXT("gold") ? 2 : V == TEXT("platinum") ? 3 : V == TEXT("diamond") ? 4 : V == TEXT("ruby") ? 5 : V == TEXT("champion") ? 6 : 0;
}
bool AutoColor(int32 F) { return F == PatColor || F == EdgeColor || F == TopDesign2 || F == BottomDesign2 || F == SockDesign2
	|| F == ShoeAccent || F == ShoeSole || F == ShoeLaces; }
bool Shown(const FDinkLook& L, int32 F)
{
	if (F == TopDesign2) return !L.TopDesign.IsEmpty() && L.TopDesign != TEXT("gold");
	if (F == BottomDesign2) return !L.BottomDesign.IsEmpty() && L.BottomDesign != TEXT("goldpipe");
	if (F == SockDesign2) return !L.SockDesign.IsEmpty() && L.SockDesign != TEXT("goldpipe");
	if (F == HeadColor) return L.Headwear != TEXT("crown");   // (the crown is always gold)
	return true;
}
FString ItemId(int32 F, const FString& V)
{
	static const TSet<FString> FunHair = {TEXT("afro"), TEXT("curls"), TEXT("mohawk"), TEXT("spiky")};
	static const TSet<FString> FunHead = {TEXT("partyhat"), TEXT("headphones"), TEXT("catears"), TEXT("horns"), TEXT("viking"), TEXT("halo")};
	switch (F)
	{
	case Hair: return FunHair.Contains(V) ? TEXT("hair:") + V : FString();
	case Headwear: return FunHead.Contains(V) ? TEXT("head:") + V : FString();
	case Glasses: return TEXT("glasses:") + V;
	case Chain: return TEXT("neck:") + V;
	case Ears: return TEXT("ears:") + V;
	case Watch: return TEXT("watch:") + V;
	case BallTrail: return TEXT("trail:") + V;
	case WinFx: return TEXT("winfx:") + V;
	case WalkFx: return TEXT("walkfx:") + V;
	case Aura: return TEXT("aura:") + V;
	case PaddlePattern: return PatternLevel(V) == 0 && !PackPatterns().Contains(V) ? FString() : TEXT("paddle:") + V;   // (level ones: ADinkMatch::Owns)
	case BallSkin: return TEXT("ball:") + V;
	case TopDesign: return TEXT("design:") + V;
	case BottomDesign: case SockDesign: return TEXT("bdesign:") + V;
	case ShoeModel: return TEXT("shoes:") + V;
	case ShoeFinish: return TEXT("finish:") + V;
	default: return FString();
	}
}
bool IsFree(const FString& Id)
{
	static const TSet<FString> Free = {TEXT("hair:curls"), TEXT("hair:spiky"), TEXT("head:partyhat"), TEXT("head:headphones"), TEXT("glasses:off"),
		TEXT("glasses:on"), TEXT("glasses:round"), TEXT("neck:off"), TEXT("neck:on"), TEXT("neck:silver"), TEXT("ears:"), TEXT("ears:studs"),
		TEXT("watch:"), TEXT("watch:sport"), TEXT("trail:"), TEXT("trail:ice"), TEXT("winfx:"), TEXT("winfx:confetti"), TEXT("winfx:sparks"),
		TEXT("walkfx:"), TEXT("walkfx:smoke"), TEXT("aura:"),
		TEXT("paddle:marble"), TEXT("paddle:pixelp"), TEXT("ball:"), TEXT("ball:twotone"), TEXT("ball:stripe"),
		TEXT("design:"), TEXT("design:hoops"), TEXT("design:pinstripes"), TEXT("design:sash"), TEXT("design:split"), TEXT("design:sleeves"),
		TEXT("design:panels"), TEXT("design:chevron"), TEXT("design:gradient"),
		TEXT("bdesign:"), TEXT("bdesign:stripe"), TEXT("bdesign:triple"), TEXT("bdesign:piping"), TEXT("bdesign:block"), TEXT("bdesign:twotone"), TEXT("bdesign:cuffs"),
		TEXT("shoes:court"), TEXT("shoes:runner"), TEXT("shoes:hightop"), TEXT("shoes:skate"), TEXT("finish:")};
	return Id.IsEmpty() || Free.Contains(Id);
}
FString SigName(const FString& Id) { const int32 I = Values(Signature).IndexOfByKey(Id); return Label(Signature, FMath::Max(0, I)); }
FString SigAbout(const FString& Id)   // constants.js SIGS[].desc
{
	if (Id == TEXT("freeze")) return TEXT("Press F any time in a rally: the ball stops dead wherever it is for a second, then carries on");
	if (Id == TEXT("feather")) return TEXT("Floats over the net and dies in the kitchen");
	if (Id == TEXT("thunder")) return TEXT("Crushes a high ball into the court (or a heavy topspin drive)");
	if (Id == TEXT("moon")) return TEXT("A sky-high lob that drops onto the baseline");
	if (Id == TEXT("banana")) return TEXT("Bends far through the air and kicks sideways on the bounce");
	return TEXT("A blistering flat drive, far faster than any normal shot");
}
static FString* Field(FDinkLook& L, int32 F)
{
	switch (F)
	{
	case Skin: return &L.Skin; case Hair: return &L.Hair; case HairColor: return &L.HairColor; case Headwear: return &L.Headwear;
	case HeadColor: return &L.HeadColor; case Top: return &L.Top; case Shirt: return &L.Shirt; case Bottom: return &L.Bottom;
	case Shorts: return &L.Shorts; case Shoes: return &L.ShoeColor; case PaddleShape: return &L.PaddleShape; case PaddleColor: return &L.PaddleColor;
	case Grip: return &L.GripColor; case Signature: return &L.Sig;
	case Glasses: return &L.Glasses; case Chain: return &L.Chain; case Ears: return &L.Ears; case Watch: return &L.Watch;
	case Wristbands: return &L.Wristbands; case Sleeve: return &L.Sleeve; case Knees: return &L.Knees;
	case BallTrail: return &L.BallTrail; case WinFx: return &L.WinFx; case WalkFx: return &L.WalkFx; case Aura: return &L.Aura;
	case PaddlePattern: return &L.PaddlePattern; case PatColor: return &L.PatColor; case PaddleFinish: return &L.PaddleFinish;
	case EdgeColor: return &L.EdgeColor; case BallColor: return &L.BallColor; case BallSkin: return &L.BallSkin;
	case TopDesign: return &L.TopDesign; case TopDesign2: return &L.TopDesign2; case BottomDesign: return &L.BottomDesign;
	case BottomDesign2: return &L.BottomDesign2; case SockDesign: return &L.SockDesign; case SockDesign2: return &L.SockDesign2;
	case ShoeModel: return &L.ShoeModel; case ShoeAccent: return &L.ShoeAccent; case ShoeSole: return &L.ShoeSole; case ShoeLaces: return &L.ShoeLaces;
	case ShoeFinish: return &L.ShoeFinish; case Title: return &L.Title; default: return nullptr;
	}
}
FString Get(const FDinkLook& L, int32 F)
{
	if (F == Height) return L.Height < 0.97 ? TEXT("0.94") : L.Height > 1.03 ? TEXT("1.06") : TEXT("1");
	FString* P = Field(const_cast<FDinkLook&>(L), F); return P ? *P : FString();
}
void Set(FDinkLook& L, int32 F, const FString& V)
{
	if (F < 0 || F >= NumFields) return;
	if (!IsColor(F) && !Values(F).Contains(V)) return;        // only known styles (old / hand-edited settings)
	if (IsColor(F) && !(V.Len() == 7 && V[0] == '#') && !(AutoColor(F) && V.IsEmpty())) return;
	if (F == Height) { L.Height = FCString::Atod(*V); return; }
	if (FString* P = Field(L, F)) *P = V;
}
}
