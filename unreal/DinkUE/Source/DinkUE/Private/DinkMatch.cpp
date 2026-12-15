#include "DinkMatch.h"
#include "DinkAthlete.h"
#include "DinkFX.h"
#include "DinkCrowd.h"
#include "DinkHUD.h"
#include "Components/SceneCaptureComponent2D.h"
#include "Engine/TextureRenderTarget2D.h"
#include "HAL/IConsoleManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Engine/GameViewportClient.h"
#include "Widgets/SWindow.h"
#include "GenericPlatform/GenericApplication.h"
#include "pickle/game/camera.h"
#include "pickle/game/aura.h"
#include "pickle/game/settings.h"
#include "pickle/game/setup.h"
#include "pickle/game/profile.h"
#include "pickle/game/shop.h"
#include "pickle/game/packs.h"
#include "pickle/game/survival.h"
#include "pickle/game/career.h"
#include "pickle/game/netproto.h"
#include "pickle/game/matchflow.h"
#include "pickle/game/modes_flow.h"
#include "pickle/game/ranked_flow.h"
#include "pickle/game/ranking.h"
#include "pickle/game/tutorial.h"
#include "pickle/game/replay.h"
#include "pickle/game/input.h"
#include "DinkNet.h"
#include "DinkItemPics.h"

struct FDinkCam { pickle::CamState St; };

#include "Camera/CameraComponent.h"
#include "Camera/CameraActor.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/PostProcessComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/SpotLightComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/AudioComponent.h"
#include "Sound/SoundWaveProcedural.h"
#include "Kismet/GameplayStatics.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/LevelStreamingDynamic.h"
#include "Engine/StaticMesh.h"
#include "DinkColor.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "Kismet/KismetSystemLibrary.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Misc/ScopeExit.h"
#include "UObject/ConstructorHelpers.h"
#include "UnrealClient.h"
#include "RenderTimer.h"
#include "DynamicRHI.h"
#include "Scalability.h"
#include "GeneralProjectSettings.h"
#include "DinkWhatsNew.h"

#include "pickle/sim.h"

using namespace pickle;

namespace
{
// a look in the browser game's shape (settings.js LOOK_DEF keys), for the online hello / start messages
Json LookToJson(const FDinkLook& L)
{
	auto S = [](const FString& V) { return Json(std::string(TCHAR_TO_UTF8(*V))); };
	return Json::obj({{"skin", S(L.Skin)}, {"height", L.Height}, {"hair", S(L.Hair)}, {"hairColor", S(L.HairColor)},
		{"headwear", S(L.Headwear)}, {"headColor", S(L.HeadColor)}, {"top", S(L.Top)}, {"shirt", S(L.Shirt)}, {"bottom", S(L.Bottom)},
		{"shorts", S(L.Shorts)}, {"shoeColor", S(L.ShoeColor)}, {"paddleShape", S(L.PaddleShape)}, {"paddleColor", S(L.PaddleColor)},
		{"gripColor", S(L.GripColor)}, {"sig", S(L.Sig)}, {"glasses", S(L.Glasses)}, {"chain", S(L.Chain)}, {"ears", S(L.Ears)},
		{"watch", S(L.Watch)}, {"wristbands", S(L.Wristbands)}, {"sleeve", S(L.Sleeve)}, {"knees", S(L.Knees)},
		{"ballTrail", S(L.BallTrail)}, {"winFx", S(L.WinFx)}, {"walkFx", S(L.WalkFx)}, {"aura", S(L.Aura)},
		{"paddlePattern", S(L.PaddlePattern)}, {"paddlePatColor", S(L.PatColor)}, {"paddleFinish", S(L.PaddleFinish)}, {"edgeColor", S(L.EdgeColor)},
		{"topDesign", S(L.TopDesign)}, {"topDesign2", S(L.TopDesign2)}, {"bottomDesign", S(L.BottomDesign)}, {"bottomDesign2", S(L.BottomDesign2)},
		{"sockDesign", S(L.SockDesign)}, {"sockDesign2", S(L.SockDesign2)}, {"shoes", S(L.ShoeModel)}, {"shoeAccent", S(L.ShoeAccent)},
		{"shoeSole", S(L.ShoeSole)}, {"shoeLaces", S(L.ShoeLaces)}, {"shoeFinish", S(L.ShoeFinish)},
		{"title", S(L.Title)}});
}

// the ball's material (models.js makeBall + applyBallSkin): the glTF material in the ball colour, or M_BallSkin with the design
// (BALL_SKINS index) and its second colour: c2 = the colour turned half way round the hue and darker if it is light, else white
UMaterialInstanceDynamic* BallMaterial(UObject* Outer, UStaticMesh* BM, const FString& Color, const FString& Skin)
{
	const FLinearColor C = DinkColor::Lin(Color);
	const int32 Id = DinkCust::Values(DinkCust::BallSkin).IndexOfByKey(Skin);
	UMaterialInterface* SkinM = Id > 0 ? LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_BallSkin.M_BallSkin")) : nullptr;
	if (!SkinM)
	{
		UMaterialInstanceDynamic* MI = UMaterialInstanceDynamic::Create(BM->GetMaterial(0), Outer);
		MI->SetVectorParameterValue(TEXT("BaseColorFactor"), C);
		return MI;
	}
	float H, S, L; DinkColor::ToHSL(C, H, S, L);
	const FLinearColor C2 = L > 0.6f ? DinkColor::FromHSL(H + 0.5f, S, L - 0.25f) : FLinearColor::White;
	UMaterialInstanceDynamic* MI = UMaterialInstanceDynamic::Create(SkinM, Outer);
	MI->SetVectorParameterValue(TEXT("Color"), C); MI->SetVectorParameterValue(TEXT("C2"), C2);
	MI->SetScalarParameterValue(TEXT("Skin"), float(Id));
	return MI;
}

double FRnd() { return double(FMath::FRand()); }
// the S the tutorial / Target Practice read and write (S.prof.targetBest)
Json ProfS(int32 Best) { return Json::obj({{"prof", Json::obj({{"targetBest", Best}})}}); }

// a three.js-style pose (position, turn about y) of a glTF prop -> the Unreal world (as DinkCrowd's SeatTransform)
FTransform PropTransform(double X, double Y, double Z, double Yaw)
{
	const FMatrix MeshToGltf(FPlane(0.01, 0, 0, 0), FPlane(0, 0, 0.01, 0), FPlane(0, 0.01, 0, 0), FPlane(0, 0, 0, 1));
	const double C = FMath::Cos(Yaw), Sn = FMath::Sin(Yaw);
	const FMatrix Pose(FPlane(C, 0, -Sn, 0), FPlane(0, 1, 0, 0), FPlane(Sn, 0, C, 0), FPlane(X, Y, Z, 1));
	const FMatrix GameToWorld(FPlane(0, 100, 0, 0), FPlane(0, 0, 100, 0), FPlane(-100, 0, 0, 0), FPlane(0, 0, 0, 1));
	return FTransform(MeshToGltf * Pose * GameToWorld);
}

const TCHAR* const DIFF_IDS[4] = {TEXT("easy"), TEXT("medium"), TEXT("hard"), TEXT("legend")};
const TCHAR* const DIFF_NAMES[4] = {TEXT("Rookie"), TEXT("Amateur"), TEXT("Pro"), TEXT("Legend")};

// game metres (x right, y up, z toward you) -> Unreal centimetres (X forward, Y right, Z up)
FVector U(const V3& P) { return FVector(-P.z * 100.0, P.x * 100.0, P.y * 100.0); }
FVector UDir(const V3& D) { return FVector(-D.z, D.x, D.y); }
FLinearColor Hex(uint32 C) { return FLinearColor(FColor((C >> 16) & 255, (C >> 8) & 255, C & 255)); }

const FLinearColor COL_GRASS = Hex(0x2d5a33), COL_APRON = Hex(0x2f7a4c), COL_COURT = Hex(0x2b5f9e),
	COL_KITCHEN = Hex(0x3474b8), COL_LINE = Hex(0xe8e8e2), COL_NET = Hex(0x15171c), COL_POST = Hex(0x30343c),
	COL_BALL = Hex(0xe6f23a), COL_SHADOW = Hex(0x08100c), COL_AIM = Hex(0xffd23a);
const FLinearColor COL_SHIRT[2] = {Hex(0xff7a2a), Hex(0x8b5cf6)};
const FLinearColor COL_SKIN = Hex(0xd9a27a), COL_FACE[2] = {Hex(0x1e1e24), Hex(0x1e1e24)};
}

const TCHAR* ADinkMatch::DiffName(int32 I) { return DIFF_NAMES[FMath::Clamp(I, 0, 3)]; }

ADinkMatch::ADinkMatch()
{
	PrimaryActorTick.bCanEverTick = true;
	Root = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	RootComponent = Root;
	Cam = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
	Cam->SetupAttachment(Root);
	Cam->SetFieldOfView(78.f);   // three's vertical 50 deg at 16:9
	static ConstructorHelpers::FObjectFinder<UStaticMesh> FCube(TEXT("/Engine/BasicShapes/Cube.Cube"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> FSphere(TEXT("/Engine/BasicShapes/Sphere.Sphere"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> FCyl(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	static ConstructorHelpers::FObjectFinder<UMaterialInterface> FMat(TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	MCube = FCube.Object; MSphere = FSphere.Object; MCyl = FCyl.Object; BaseMat = FMat.Object;
}

UStaticMeshComponent* ADinkMatch::Piece(UStaticMesh* Mesh, FLinearColor Col, bool bShadow)
{
	UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(this);
	C->SetStaticMesh(Mesh);
	C->SetMobility(EComponentMobility::Movable);
	C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	C->SetCastShadow(bShadow);
	C->RegisterComponent();
	C->AttachToComponent(Root, FAttachmentTransformRules::KeepWorldTransform);
	AddInstanceComponent(C);
	UMaterialInstanceDynamic* MI = UMaterialInstanceDynamic::Create(BaseMat, this);
	MI->SetVectorParameterValue(TEXT("Color"), Col);
	C->SetMaterial(0, MI);
	Pieces.Add(C);
	return C;
}

// A box by its centre and size in game metres (sx across, sy up, sz along the court). The basic cube is 1 m.
void ADinkMatch::BoxAt(double CX, double CY, double CZ, double SX, double SY, double SZ, FLinearColor Col, bool bShadow)
{
	UStaticMeshComponent* C = Piece(MCube, Col, bShadow);
	C->SetWorldLocation(U({CX, CY, CZ}));
	C->SetWorldScale3D(FVector(SZ, SX, SY));
}

void ADinkMatch::BuildCourt()
{
	BoxAt(0, -0.05, 0, 90, 0.1, 90, COL_GRASS);                                      // ground (top at 0)
	BoxAt(0, -0.0, 0, 2 * (HW + 3.2), 0.004, 2 * (HL + 4.2), COL_APRON);              // run-off (top 0.002)
	BoxAt(0, 0.002, 0, 2 * HW, 0.004, 2 * HL, COL_COURT);                             // court (top 0.004)
	for (int s : {-1, 1}) BoxAt(0, 0.0025, s * KITCHEN / 2, 2 * HW, 0.004, KITCHEN, COL_KITCHEN);   // kitchens (top 0.0045)
	const double LY = 0.003, LH = 0.004;                                              // lines (top 0.005)
	for (int s : {-1, 1})
	{
		BoxAt(s * (HW - LINE_W / 2), LY, 0, LINE_W, LH, 2 * HL, COL_LINE);           // sidelines
		BoxAt(0, LY, s * (HL - LINE_W / 2), 2 * HW, LH, LINE_W, COL_LINE);           // baselines
		BoxAt(0, LY, s * (KITCHEN - LINE_W / 2), 2 * HW, LH, LINE_W, COL_LINE);      // kitchen lines
		BoxAt(0, LY, s * (KITCHEN + HL) / 2, LINE_W, LH, HL - KITCHEN, COL_LINE);    // centre lines
	}
	// net: posts, the mesh (a dark panel) and the white tape
	for (int s : {-1, 1})
	{
		UStaticMeshComponent* P = Piece(MCyl, COL_POST);
		P->SetWorldLocation(U({s * NET_POST_X, NET_H_POST / 2, 0}));
		P->SetWorldScale3D(FVector(POST_R * 2, POST_R * 2, NET_H_POST));
	}
	BoxAt(0, (NET_H_CENTER - 0.05) / 2 + 0.03, 0, 2 * NET_POST_X, NET_H_CENTER - 0.08, 0.012, COL_NET, true);
	BoxAt(0, NET_H_CENTER - 0.025, 0, 2 * NET_POST_X, 0.05, 0.02, COL_LINE, true);
	// a low back / side wall so the court doesn't float in an endless field
	const FLinearColor Wall = Hex(0x1d3c5a);
	for (int s : {-1, 1})
	{
		BoxAt(0, 0.6, s * (HL + 4.6), 2 * (HW + 3.6), 1.2, 0.15, Wall, true);
		BoxAt(s * (HW + 3.6), 0.6, 0, 0.15, 1.2, 2 * (HL + 4.6), Wall, true);
	}
}

// A map = the level made by Tools/import_assets.py (the court + the map's glTF scene), streamed in at the origin.
bool ADinkMatch::LoadMap(const FString& Choice)
{
	FString Id = Choice;
	if (Id == TEXT("random")) { const TArray<FString> Ids = MapIds(); Id = Ids[FMath::RandRange(0, Ids.Num() - 1)]; }
	if (MapLevel) { MapLevel->SetShouldBeLoaded(false); MapLevel->SetShouldBeVisible(false); MapLevel->SetIsRequestingUnloadAndRemoval(true); MapLevel = nullptr; }
	MapId = Id; bMapStyled = false;
	if (FX) FX->SetMap(Id);
	if (!Crowd) Crowd = MakeShared<FDinkCrowd>();
	Crowd->Build(this, Root, Id);   // stadium / Wimbledon only (the maps with seats)
	for (UStaticMeshComponent* C : GreyCourt) C->SetVisibility(Id == TEXT("grey"));
	if (Id == TEXT("grey")) { StyleMap(); return true; }
	bool bOk = false;
	MapLevel = ULevelStreamingDynamic::LoadLevelInstance(GetWorld(), TEXT("/Game/Dink/Levels/L_") + Id, FVector::ZeroVector, FRotator(0, 90, 0), bOk);
	if (!bOk) for (UStaticMeshComponent* C : GreyCourt) C->SetVisibility(true);
	// (Interchange puts glTF (x, y, z) at Unreal (x, z, y); this game's code uses (-z, x, y): a 90 deg yaw, no mirror)
	UE_LOG(LogTemp, Display, TEXT("DINK map %s %s"), *Id, bOk ? TEXT("loaded") : TEXT("missing (run Tools/import_assets.py)"));
	return bOk;
}

void ADinkMatch::BuildLights()
{
	Sun = NewObject<UDirectionalLightComponent>(this);
	Sun->SetMobility(EComponentMobility::Movable);
	Sun->SetIntensity(6.f);
	Sun->SetAtmosphereSunLight(true);
	Sun->RegisterComponent();
	Sun->AttachToComponent(Root, FAttachmentTransformRules::KeepWorldTransform);
	Sun->SetWorldRotation(FRotator(-48.f, 35.f, 0.f));
	AddInstanceComponent(Sun);

	Atmosphere = NewObject<USkyAtmosphereComponent>(this);
	Atmosphere->RegisterComponent();
	AddInstanceComponent(Atmosphere);

	SkyLight = NewObject<USkyLightComponent>(this);
	SkyLight->SetMobility(EComponentMobility::Movable);
	SkyLight->bRealTimeCapture = true;
	SkyLight->SetIntensity(1.2f);
	SkyLight->RegisterComponent();
	AddInstanceComponent(SkyLight);

	Fog = NewObject<UExponentialHeightFogComponent>(this);
	Fog->SetFogDensity(0.004f);
	Fog->RegisterComponent();
	AddInstanceComponent(Fog);

	// fixed exposure (no eye adaptation pumping as the camera moves)
	PostFX = NewObject<UPostProcessComponent>(this);
	PostFX->bUnbound = true;
	FPostProcessSettings& S = PostFX->Settings;
	S.bOverride_AutoExposureMethod = true; S.AutoExposureMethod = EAutoExposureMethod::AEM_Manual;
	S.bOverride_AutoExposureApplyPhysicalCameraExposure = true; S.AutoExposureApplyPhysicalCameraExposure = false;
	S.bOverride_AutoExposureBias = true; S.AutoExposureBias = 1.0f;
	S.bOverride_MotionBlurAmount = true; S.MotionBlurAmount = 0.f;
	// the grade (owner: colours looked flat, no contrast on some maps): Unreal's local exposure squeezes contrast by
	// default (0.8) - off; a little more saturation / contrast and deeper shadows, like the browser's ACES look
	S.bOverride_LocalExposureHighlightContrastScale = true; S.LocalExposureHighlightContrastScale = 1.f;
	S.bOverride_LocalExposureShadowContrastScale = true; S.LocalExposureShadowContrastScale = 1.f;
	S.bOverride_ColorSaturation = true; S.ColorSaturation = FVector4(1.f, 1.f, 1.f, 1.22f);
	S.bOverride_ColorContrast = true; S.ColorContrast = FVector4(1.f, 1.f, 1.f, 1.12f);
	S.bOverride_ColorGammaShadows = true; S.ColorGammaShadows = FVector4(1.f, 1.f, 1.f, 0.92f);
	S.bOverride_ColorSaturationHighlights = true; S.ColorSaturationHighlights = FVector4(1.f, 1.f, 1.f, 1.08f);
	S.bOverride_ToneCurveAmount = true; S.ToneCurveAmount = 1.f;
	S.bOverride_AmbientOcclusionIntensity = true; S.AmbientOcclusionIntensity = 0.65f;
	S.bOverride_AmbientOcclusionRadius = true; S.AmbientOcclusionRadius = 120.f;
	PostFX->RegisterComponent();
	AddInstanceComponent(PostFX);
}

void ADinkMatch::BuildPlayers()
{
	PlayerVis.SetNum(2);
	for (int I = 0; I < 2; I++)
	{
		FPlayerVis& V = PlayerVis[I];
		V.Body = Piece(MCyl, COL_SHIRT[I], true);
		V.Head = Piece(MSphere, COL_SKIN, true);
		V.Face = Piece(MCube, COL_FACE[I], true);
		V.Handle = Piece(MCube, Hex(0x2a2a2a), true);
	}
	BallMesh = Piece(MSphere, COL_BALL, true);
	BallScale = BALL_R * 2 * 1.4;   // the grey-box ball: the 1 m basic sphere drawn 1.4x so it reads from the broadcast camera
	// the game's ball model (radius BALL_R) in your ball colour / design (settings.js ballColor / ballSkin: ApplyBallLook)
	if (UStaticMesh* BM = LoadObject<UStaticMesh>(nullptr, TEXT("/Game/Dink/Props/Ball/ball/StaticMeshes/ball.ball")))
	{
		BallMesh->SetStaticMesh(BM);
		BallScale = 1;   // the model is already ball-sized, like the browser's
		ApplyBallLook();
	}
	Shadow = Piece(MCyl, COL_SHADOW, false);
	AimMark = Piece(MCyl, COL_AIM, false);
	AimMark2 = Piece(MCyl, Hex(0xff5aa0), false);   // P2's ring (the lobby's pink)
	AimMark2->SetVisibility(false);
}

// main.js startMatch's looks: singles = you vs AI_LOOK; doubles = you + a computer partner (in your colours) vs two
// computer players (aiLookFor: each name always gives the same look), names from AI_NAMES
void ADinkMatch::SetupPlayers()
{
	TArray<FString> Pool; for (const std::string& N : AI_NAMES) Pool.Add(UTF8_TO_TCHAR(N.c_str()));
	for (int32 I = Pool.Num() - 1; I > 0; I--) Pool.Swap(I, FMath::RandRange(0, I));
	const FDinkLook Me = MyLook, Ai = FDinkLook::Computer();
	Looks.Reset(); Names.Reset();
	if (IsOnline())
	{   // you + your friend (the host is player 0)
		if (MyIdx == 0) { Looks = {Me, PeerLook}; Names = {TEXT("You"), PeerName}; }
		else { Looks = {PeerLook, Me}; Names = {PeerName, TEXT("You")}; }
	}
	else if (IsLocal())
	{   // main.js startMatch('local'): P1 = your look, P2 = Customize's Player 2 (P2_DEF); doubles: the two of you vs two computers
		if (!bDoubles) { Looks = {Me, P2Look}; Names = {TEXT("P1"), TEXT("P2")}; }
		else
		{
			auto LookOf = [](const FString& N, const FString& Shirt, const FString& Shorts) { const Json J = aiLookFor(TCHAR_TO_UTF8(*N), TCHAR_TO_UTF8(*Shirt), TCHAR_TO_UTF8(*Shorts)); return FDinkLook::FromJson(FDinkJsonRef{J}); };
			Looks = {Me, LookOf(Pool[0], Ai.Shirt, Ai.Shorts), P2Look, LookOf(Pool[1], Ai.Shirt, Ai.Shorts)};
			Names = {TEXT("P1"), Pool[0], TEXT("P2"), Pool[1]};
		}
	}
	else if (ModeId == TEXT("career") && CareerLooks.Num() == (bDoubles ? 3 : 1))
	{   // careerOpts: the named rival(s) and, on a doubles tour, your partner
		if (!bDoubles) { Looks = {Me, CareerLooks[0]}; Names = {TEXT("You"), CareerNames[0]}; }
		else { Looks = {Me, CareerLooks[0], CareerLooks[2], CareerLooks[1]}; Names = {TEXT("You"), CareerNames[0], CareerNames[2], CareerNames[1]}; }
	}
	else if (ModeId == TEXT("koc") && !bDoubles && KocPool.Num())
	{   // the current challenger (modes.js kocNextChallenger)
		static const char* COLS[6] = {"#e63946", "#2a9d8f", "#f4a261", "#7c3aed", "#1d4ed8", "#22c55e"};
		const FString Nm = KocPool[(KocN - 1) % KocPool.Num()];
		const Json J = aiLookFor(TCHAR_TO_UTF8(*(Nm + FString::FromInt(KocN))), COLS[KocN % 6], TCHAR_TO_UTF8(*Ai.Shorts));
		FDinkLook L = FDinkLook::FromJson(FDinkJsonRef{J}); L.Height = Ai.Height;   // same size: the sim's reach stays the same
		Looks = {Me, L}; Names = {TEXT("You"), Nm};
	}
	else if (!bDoubles) { Looks = {Me, Ai}; Names = {TEXT("You"), TEXT("Computer")}; }
	else
	{
		auto LookOf = [](const FString& N, const FString& Shirt, const FString& Shorts)
		{
			const Json J = aiLookFor(TCHAR_TO_UTF8(*N), TCHAR_TO_UTF8(*Shirt), TCHAR_TO_UTF8(*Shorts));
			return FDinkLook::FromJson(FDinkJsonRef{J});
		};
		Looks = {Me, LookOf(Pool[0], Ai.Shirt, Ai.Shorts), LookOf(Pool[2], Me.Shirt, Me.Shorts), LookOf(Pool[1], Ai.Shirt, Ai.Shorts)};
		Names = {TEXT("You"), Pool[0], Pool[2], Pool[1]};
	}
	for (TSharedPtr<FDinkAthlete>& A : Athletes) A->Destroy();
	Athletes.Reset();
	for (const FDinkLook& L : Looks)
	{
		TSharedPtr<FDinkAthlete> At = MakeShared<FDinkAthlete>();
		if (!At->Build(this, Root, L)) { At->Destroy(); for (TSharedPtr<FDinkAthlete>& A : Athletes) A->Destroy(); Athletes.Reset(); break; }
		Athletes.Add(At);
	}
	for (FPlayerVis& V : PlayerVis) for (UStaticMeshComponent* C : {V.Body, V.Head, V.Face, V.Handle}) C->SetVisibility(Athletes.IsEmpty());
	FxLooks();
}

void ADinkMatch::FxLooks()
{
	if (!FX) return;
	TArray<FString> Tr, Wi, Au;
	for (const FDinkLook& L : Looks) { Tr.Add(L.BallTrail); Wi.Add(L.WinFx); Au.Add(L.Aura); }
	FX->SetLooks(Tr, Wi, Au);
	FX->SetLowQuality(Graphics == 2);
}

std::vector<Look> ADinkMatch::SimLooks() const { std::vector<Look> L; for (const FDinkLook& X : Looks) L.push_back(X.Sim()); return L; }

void ADinkMatch::BeginPlay()
{
	Super::BeginPlay();
	const TCHAR* Cmd = FCommandLine::Get();
	bAuto = FParse::Param(Cmd, TEXT("dinkauto"));
	bBot = FParse::Param(Cmd, TEXT("dinkbot"));
	FParse::Value(Cmd, TEXT("dinkshot="), ShotPath);
	FParse::Value(Cmd, TEXT("dinkshotat="), ShotAt);
	FParse::Value(Cmd, TEXT("dinkquit="), QuitAt);
	bPerfLog = FParse::Param(Cmd, TEXT("dinkperf")); bNoDynres = FParse::Param(Cmd, TEXT("dinknodynres"));
	{ int32 G = -1; if (FParse::Value(Cmd, TEXT("dinkgfx="), G)) Graphics = FMath::Clamp(G, 0, 2); }
	FParse::Value(Cmd, TEXT("dinkclose="), CloseCam);
	if (!bAuto && !bBot) LoadSettings();
	if (FParse::Param(Cmd, TEXT("dinkfps"))) bShowFps = true;   // (tests: the FPS meter)
	{   // test switch: -dinkscreen=customize|play|quick|settings [-dinkcat=N] opens that lobby screen
		FString Scr; int32 Cat = 0;
		if (FParse::Value(FCommandLine::Get(), TEXT("dinkscreen="), Scr))
			Screen = Scr == TEXT("customize") ? EDinkScreen::Customize : Scr == TEXT("play") ? EDinkScreen::Play : Scr == TEXT("quick") ? EDinkScreen::Quick
				: Scr == TEXT("settings") ? EDinkScreen::Settings : Scr == TEXT("modes") ? EDinkScreen::Modes : Scr == TEXT("career") ? EDinkScreen::Career : Scr == TEXT("practice") ? EDinkScreen::Practice : Scr == TEXT("stats") ? EDinkScreen::Stats
				: Scr == TEXT("ranked") ? EDinkScreen::Ranked : Scr == TEXT("multi") ? EDinkScreen::Multi : Scr == TEXT("local") ? EDinkScreen::Local : Scr == TEXT("shop") ? EDinkScreen::Shop : EDinkScreen::Home;
		if (FParse::Value(FCommandLine::Get(), TEXT("dinkcat="), Cat)) CustCategory = FMath::Clamp(Cat, 0, DinkCust::Categories().Num() - 1);
		FParse::Value(FCommandLine::Get(), TEXT("dinkpick="), TestPick);   // ... and makes this click 3 s in
		FParse::Value(FCommandLine::Get(), TEXT("dinkscroll="), PageScroll);   // ... scrolled down this far (layout px)
		PageScrollMax = PageScroll;
		{   // -dinkpicks=4029+3950+3950: more clicks, one a second after the first
			FString Ps; if (FParse::Value(FCommandLine::Get(), TEXT("dinkpicks="), Ps)) { TArray<FString> A; Ps.ParseIntoArray(A, TEXT("+")); for (const FString& X : A) TestPicks.Add(FCString::Atoi(*X)); }
			int32 C = -1; if (FParse::Value(FCommandLine::Get(), TEXT("dinkcoins="), C)) Coins = C;   // test coins (never saved)
		}
		bTestNoSave = TestPick >= 0 || TestPicks.Num() > 0 || FString(FCommandLine::Get()).Contains(TEXT("-dinklook=")) || FString(FCommandLine::Get()).Contains(TEXT("-dinkcoins="));
		FString TL;   // -dinklook=glasses:star+chain:pearls dresses your athlete (look keys; not saved)
		if (FParse::Value(FCommandLine::Get(), TEXT("dinklook="), TL))
		{
			TArray<FString> Pairs; TL.ParseIntoArray(Pairs, TEXT("+"));
			for (const FString& P : Pairs) { FString K, V; if (P.Split(TEXT(":"), &K, &V)) for (int32 F = 0; F < DinkCust::NumFields; F++) if (K == DinkCust::Key(F)) DinkCust::Set(MyLook, F, V); }
		}
	}
	if (FParse::Param(Cmd, TEXT("dinkdoubles"))) bDoubles = bLocalDoubles = true;
	if (FParse::Param(Cmd, TEXT("dinkbo3"))) BestOf = 3;
	int32 D = -1; if (FParse::Value(Cmd, TEXT("dinkdiff="), D)) DiffIndex = FMath::Clamp(D, 0, 3);

	BuildLights();
	const int32 N0 = Pieces.Num();
	BuildCourt();
	for (int32 I = N0; I < Pieces.Num(); I++) GreyCourt.Add(Pieces[I]);
	FParse::Value(Cmd, TEXT("dinkmap="), MapChoice);
	LoadMap(MapChoice);
	BuildPlayers();
	FX = MakeShared<FDinkFX>();
	FX->Build(this, Root);
	FX->SetTeamColor(0, FLinearColor::FromSRGBColor(FColor::FromHex(MyLook.Shirt)));
	FX->SetTeamColor(1, FLinearColor::FromSRGBColor(FColor::FromHex(FDinkLook::Computer().Shirt)));
	FX->SetMap(MapId);
	FX->SetVolume(SoundLevel == 0 ? 1.f : SoundLevel == 1 ? 0.4f : 0.f);
	FX->StartMusic();
	FxLooks();
	BuildStage();
	CamDir = MakeShared<FDinkCam>(); CamDir2 = MakeShared<FDinkCam>();
	// a match is set up behind the title screen so the players stand on court
	Cfg C; C.diff = TCHAR_TO_UTF8(DIFF_IDS[DiffIndex]);
	SetupPlayers();
	simInit(C, SimLooks(), std::vector<std::string>(Looks.Num(), "ai"));
	FString NetT;   // test switches: -dinkhost=CODE / -dinkjoin=CODE (with -dinkserver=ws://127.0.0.1:8787 for a local match server)
	if (FParse::Value(FCommandLine::Get(), TEXT("dinkhost="), NetT))
	{ Screen = EDinkScreen::Multi; NetHost(); NetCode = FDinkNet::CleanCode(NetT); Net->Connect(TEXT("c") + NetCode); }
	else if (FParse::Value(FCommandLine::Get(), TEXT("dinkjoin="), NetT)) { Screen = EDinkScreen::Multi; JoinText = NetT; NetJoin(); }
	else if (bAuto || bBot) StartMatch();
}

void ADinkMatch::StartMatch()
{
	ApplyBallLook();   // (Customize may have changed the ball since the last match)
	if (MapChoice == TEXT("random") && Phase != EDinkPhase::Title) LoadMap(MapChoice);
	TutEnd();
	rng().seed(uint32(FPlatformTime::Cycles64() & 0xffffffffu) | 1u);
	Cfg C; C.diff = TCHAR_TO_UTF8(DIFF_IDS[DiffIndex]); C.target = 11; C.bestOf = BestOf;
	if (ModeId == TEXT("rally")) { C.rally = true; C.target = 15; C.winBy = 2; }
	else if (ModeId == TEXT("practice")) C.practice = true;   // rally practice: no score, the serve alternates
	else if (ModeId == TEXT("tutorial")) { C.tutorial = true; C.bestOf = 1; }   // the ball machine on the far side
	else if (ModeId == TEXT("koc")) { C.koc = true; C.target = KOC_TARGET; C.bestOf = 1; }   // King of the Court: crowns to 7
	else if (ModeId == TEXT("mini")) { C.mini = true; C.rally = true; C.target = MINI.target; C.bestOf = 1; }   // smaller court, rally scoring to 7
	else if (ModeId == TEXT("ranked"))
	{
		bool bOk = false; Json P = Json::parse(TCHAR_TO_UTF8(*RankedJson), &bOk); if (!bOk || !P.isObj()) P = Json::object();
		Json S = Json::obj({{"prof", P}});
		C.diff = rankedCpuStart(S, "1v1"); C.bestOf = 1; RankedDiff = UTF8_TO_TCHAR(C.diff.c_str());
	}
	else if (ModeId == TEXT("career") && CareerT >= 0)
	{
		const Json O = careerOpts(CareerT, CareerI, TCHAR_TO_UTF8(*MyLook.Shirt), TCHAR_TO_UTF8(*MyLook.Shorts));
		C.diff = O["diff"].toString(); C.bestOf = O["bestOf"].toInt32(); bDoubles = O["format"].toString() == "doubles";
		CareerTeam = UTF8_TO_TCHAR(O["teamName"].toString().c_str());
		CareerNames.Reset(); CareerLooks.Reset();
		for (size_t I = 0; I < O["oppNames"].size(); I++)
		{
			CareerNames.Add(UTF8_TO_TCHAR(O["oppNames"][I].toString().c_str()));
			CareerLooks.Add(FDinkLook::FromJson(FDinkJsonRef{O["oppLooks"][I]}));
		}
		if (O["partnerName"].truthy()) { CareerNames.Add(UTF8_TO_TCHAR(O["partnerName"].toString().c_str())); CareerLooks.Add(FDinkLook::FromJson(FDinkJsonRef{O["partnerLook"]})); }
		const FString Venue = UTF8_TO_TCHAR(O["map"].toString().c_str());
		if (Venue != MapId) LoadMap(Venue);
		PlayedT = CareerT; PlayedI = CareerI;
	}
	if (ModeId != TEXT("career") && MapChoice != TEXT("random") && MapChoice != MapId) LoadMap(MapChoice);   // back from a career venue
	else if (ModeId == TEXT("survival"))   // modes.js: rally scoring to SURV.target, win by 1, the ladder's level
		{ C.rally = true; C.winBy = 1; C.target = SURV.target; C.bestOf = 1; C.diff = survivalDiff(SurvRound); SurvPlayed = SurvRound; }
	// weather.js weatherPick: rolled for normal matches (not modes / tests); gym is always clear
	WxId = TEXT("clear"); WxX = WxZ = WxWet = 0;
	if ((ModeId.IsEmpty() || IsOnline() || IsLocal() || ModeId == TEXT("koc") || ModeId == TEXT("mini")) && !bAuto && !bBot)
	{
		const Json W = weatherPick(TCHAR_TO_UTF8(*MapId), [] { return double(FMath::FRand()); });
		WxId = UTF8_TO_TCHAR(W["id"].toString().c_str()); WxX = W["wx"].toNumber(); WxZ = W["wz"].toNumber(); WxWet = W["wet"].toNumber();
	}
	{ FString T; if (FParse::Value(FCommandLine::Get(), TEXT("dinkwx="), T)) { WxId = T; WxX = T == TEXT("rain") || T == TEXT("wind") ? 3.0 : 0; WxZ = 0; WxWet = T == TEXT("rain") ? 1 : 0; } }   // test switch
	C.weather = Weather{WxX, WxZ, WxWet};
	ApplyWeather();
	SetupPlayers();
	std::vector<std::string> Ctrl(Looks.Num(), "ai"); if (!bAuto) Ctrl[0] = "human";
	if (IsOnline()) Ctrl[1] = "remote";
	if (ModeId == TEXT("tutorial")) Ctrl = {"human", "machine"};
	if (IsLocal() && !bAuto) Ctrl[SlotIdx(1)] = "human";   // P2: you + P2 (singles), or P2 as your partner (doubles)
	simInit(C, SimLooks(), Ctrl);
	Sim.inputs[0].assist = true;   // auto-move on (the browser game's default)
	if (IsLocal()) Sim.inputs[SlotIdx(1)].assist = true;
	LocalView(IsLocal());
	SpeedMul = Sim.cfg.mini ? float(MINI.speed) : 1.f;
	{ int32 T = 0; if (FParse::Value(FCommandLine::Get(), TEXT("dinktarget="), T) && T > 0) Match.target = Sim.cfg.target = T; }   // test switch: shorter games
	RankedLines.Reset();
	if (!Rep) Rep = MakeShared<Replays>(); else { Rep->stop(); Rep->reset(); }
	Acc = 0; Winner = -1; Charge = FCharge(); Charge2 = FCharge(); Msg = FDinkMsg();
	Phase = EDinkPhase::Playing;
	if (IsOnline())
	{   // main.js startMatch('host'): the guest builds the same match from this
		HostTickN = 0; bPeerReady = false; PeerReadyBy = RealT + 45;
		Json W = Json::null();
		if (WxId != TEXT("clear")) W = Json::obj({{"id", std::string(TCHAR_TO_UTF8(*WxId))}, {"wx", WxX}, {"wz", WxZ}, {"wet", WxWet}});
		const Json Cf = Json::obj({{"diff", C.diff}, {"target", C.target}, {"bestOf", C.bestOf}, {"format", "singles"}, {"practice", false},
			{"court", std::string(TCHAR_TO_UTF8(*CourtTheme))}, {"map", std::string(TCHAR_TO_UTF8(*MapId))}, {"tutorial", false}, {"weather", W}});
		NetSend(Json::obj({{"k", "start"}, {"cfg", Cf}, {"look", LookToJson(MyLook)}, {"ball", "#f4d35e"}}));
	}
	if (ModeId == TEXT("tutorial"))
	{   // main.js startMatch('tutorial'): no match messages, the tutorial takes over; the machine's player isn't drawn
		Sim.events.clear();
		Tut = MakeShared<Tutorial>(); QuizAt = -1;
		Json S = ProfS(TargetBest);
		if (TutKind == 0) Tut->start(S, FRnd); else Tut->startFree(TutKind == 2 ? "target" : "mixed", S, FRnd);
		{ int32 St = 0; if (TutKind == 0 && FParse::Value(FCommandLine::Get(), TEXT("dinktutstep="), St)) Tut->enterStep(FMath::Clamp(St, 0, int32(tutSteps().size()) - 1), S, FRnd); }   // test switch
		if (Athletes.IsValidIndex(1)) Athletes[1]->SetShown(false);
		UE_LOG(LogTemp, Display, TEXT("DINK tutorial start kind=%d"), TutKind);
	}
	HandleEvents();   // the first serveSetup
	IntroStart();
}

// ---- walkout intros
void ADinkMatch::IntroStart()
{
	IntroI = -1; IntroList.Reset();
	// main.js: none in the tutorial / practice / spectating (test runs only with -dinkintro: their timings expect none)
	if (IsTut() || Sim.cfg.practice || Sim.players.size() < 2 || ((bAuto || bBot) && !FParse::Param(FCommandLine::Get(), TEXT("dinkintro")))) return;
	IntroList = Sim.players.size() > 2 ? TArray<int32>{0, 2, 1, 3} : TArray<int32>{0, 1};
	IntroI = 0; IntroT = 0;
	IntroShow();
}

void ADinkMatch::IntroShow()
{
	const int32 Idx = IntroIdx();
	if (Idx < 0 || Idx >= (int32)Sim.players.size()) return;
	MatchFlow F;
	F.g.mode = IsOnline() ? (MyIdx == 0 ? "host" : "guest") : IsLocal() ? "local" : "single";
	F.g.local = IsLocal() ? std::vector<int>{0, SlotIdx(1)} : std::vector<int>{MyIdx};
	F.g.ctrl = Sim.ctrl;
	if (IsOnline() && MyIdx != 0) { F.g.ctrl.assign(Sim.players.size(), "remote"); F.g.ctrl[MyIdx] = "human"; }
	for (int32 I = 0; I < (int32)Sim.players.size(); I++)
	{
		F.g.pnames.push_back(Names.IsValidIndex(I) ? std::string(TCHAR_TO_UTF8(*Names[I])) : std::string());
		F.g.looks.push_back(Looks.IsValidIndex(I) ? LookToJson(Looks[I]) : Json::object());
	}
	Json S = Json::obj({{"prof", Json::parse(TCHAR_TO_UTF8(*ProfJsonText()))}, {"career", Json::parse(TCHAR_TO_UTF8(*CareerJsonText()))}});
	const IntroCard C = F.introCard(Idx, S);
	IntroKick = UTF8_TO_TCHAR(C.kick.c_str()); IntroName = UTF8_TO_TCHAR(C.name.c_str()); IntroTitle = UTF8_TO_TCHAR(C.title.c_str());
	IntroMeta = UTF8_TO_TCHAR(C.meta.c_str()); IntroPhrase = UTF8_TO_TCHAR(C.phrase.c_str()); bIntroDev = C.dev;
	IntroShownAt = RealT;
	if (Athletes.IsValidIndex(Idx)) Athletes[Idx]->React(UTF8_TO_TCHAR(C.clip.c_str()));
	UE_LOG(LogTemp, Display, TEXT("DINK intro %d: %s / %s / %s"), Idx, *IntroKick, *IntroName, *IntroMeta);
}

void ADinkMatch::IntroStep(float Dt)
{
	if (!IntroOn()) return;
	IntroT += Dt;
	if (IntroT >= 1.9) { IntroI++; IntroT = 0; if (!IntroList.IsValidIndex(IntroI)) { IntroEnd(); return; } IntroShow(); }
}

void ADinkMatch::IntroEnd()
{
	const bool bWas = IntroOn();
	IntroI = -1; IntroList.Reset();
	if (FX) FX->Cos.Clear();   // (the walkout effects stop with the intro)
	if (bWas && !Msg.Title.IsEmpty() && Phase == EDinkPhase::Playing) Msg.Until = RealT + 2.2;   // the serve callout, held back meanwhile
	// main.js introEnd -> guestReady: an online guest tells the host it can start once its intro is over
	if (IsOnline() && MyIdx != 0 && Phase == EDinkPhase::Playing && (bWas || !bGuestReadySent)) { bGuestReadySent = true; NetSend(Json::obj({{"k", "ready"}})); }
}

FString ADinkMatch::TeamName(int Side) const
{
	if (IsOnline()) return Side == MySide() ? FString(TEXT("You")) : PeerName;
	if (IsLocal()) return !bDoubles || Names.Num() < 4 ? FString(Side == 0 ? TEXT("P1") : TEXT("P2")) : Side == 0 ? FString(TEXT("P1 + P2")) : Names[1] + TEXT(" & ") + Names[3];
	if (ModeId == TEXT("koc") && Names.IsValidIndex(Side)) return Names[Side];   // the challenger's name
	if (Side == 1 && ModeId == TEXT("career") && !CareerTeam.IsEmpty()) return CareerTeam;
	if (!bDoubles || Names.Num() < 4) return Side == 0 ? FString(TEXT("You")) : FString(TEXT("Computer"));
	return Side == 0 ? TEXT("You & ") + Names[2] : Names[1] + TEXT(" & ") + Names[3];
}

void ADinkMatch::Say(const FString& Title, const FString& Sub, FLinearColor Col, double Secs)
{
	Msg.Title = Title; Msg.Sub = Sub; Msg.Color = Col; Msg.Until = RealT + Secs;
}

float ADinkMatch::ChargeLevel(int32 Slot) const
{
	const FCharge& Ch = Slot ? Charge2 : Charge;
	if (!Ch.bOn) return 0.f;
	return float(FMath::Max(0.0, Sim.t - Ch.T0) / (Ch.bServe ? 1.2 : 0.7));   // SERVE_FILL / CHARGE_T (main.js)
}

const TCHAR* ADinkMatch::GraphicsName(int32 I)
{
	static const TCHAR* N[3] = {TEXT("High - sharpest"), TEXT("Medium"), TEXT("Low - fastest")};
	return N[FMath::Clamp(I, 0, 2)];
}
const TCHAR* ADinkMatch::SoundName(int32 I)
{
	static const TCHAR* N[3] = {TEXT("On"), TEXT("Quiet"), TEXT("Off")};
	return N[FMath::Clamp(I, 0, 2)];
}
FString ADinkMatch::CourtName(const FString& Id)   // settings.js OPTS.court
{
	if (Id == TEXT("redgray")) return TEXT("Red / gray");
	if (Id == TEXT("greentan")) return TEXT("Green / tan");
	if (Id == TEXT("purpleblack")) return TEXT("Purple / black");
	return TEXT("Blue / green");
}

void ADinkMatch::TitleAction(int32 A)
{
	if (A == DinkAct::None) return;
	static const TCHAR* Th[4] = {TEXT("bluegreen"), TEXT("redgray"), TEXT("greentan"), TEXT("purpleblack")};
	if (A >= DinkAct::Diff0 && A <= DinkAct::Diff3) DiffIndex = A - DinkAct::Diff0;
	else if (A >= DinkAct::Map && A < DinkAct::Map + 20)
	{
		TArray<FString> Ids = MapIds(); Ids.Insert(TEXT("random"), 0);
		const int32 I = A - DinkAct::Map;
		if (Ids.IsValidIndex(I) && Ids[I] != MapChoice) { MapChoice = Ids[I]; LoadMap(MapChoice); }
	}
	else if (A >= DinkAct::Court && A < DinkAct::Court + 4) { CourtTheme = Th[A - DinkAct::Court]; bMapStyled = false; if (!MapLevel) StyleMap(); }
	else if (A == DinkAct::Format || A == DinkAct::Format + 1)
	{
		const bool D = A == DinkAct::Format + 1;
		if (D != bDoubles) { bDoubles = D; SetupPlayers(); Cfg C; C.diff = TCHAR_TO_UTF8(DIFF_IDS[DiffIndex]); simInit(C, SimLooks(), std::vector<std::string>(Looks.Num(), "ai")); }
	}
	else if (A == DinkAct::Length || A == DinkAct::Length + 1) BestOf = A == DinkAct::Length ? 1 : 3;
	else if (A >= DinkAct::Graphics && A < DinkAct::Graphics + 3) { Graphics = A - DinkAct::Graphics; if (FX) FX->SetLowQuality(Graphics == 2); }
	else if (A >= DinkAct::Sound && A < DinkAct::Sound + 3)
	{
		SoundLevel = A - DinkAct::Sound;
		if (FX) FX->SetVolume(SoundLevel == 0 ? 1.f : SoundLevel == 1 ? 0.4f : 0.f);
	}
	else if (A >= DinkAct::Go && A < DinkAct::Go + 5) { Screen = EDinkScreen(A - DinkAct::Go); return; }
	else if (A >= DinkAct::ModeGo && A < DinkAct::ModeGo + 4)
	{
		static const TCHAR* IDS[4] = {TEXT("rally"), TEXT("survival"), TEXT("koc"), TEXT("mini")};
		if (!ModeSetsFormat()) bPrevDoubles = bDoubles;
		ModeId = IDS[A - DinkAct::ModeGo];
		if (ModeId == TEXT("survival")) SurvRound = 1;
		if (ModeId == TEXT("koc"))
		{   // modes.js kocStart: a shuffled pool of challengers, singles
			bDoubles = false; KocN = 1; KocBeaten = 0; bKocSwap = false; KocPool.Reset();
			for (const std::string& Nm : KOC_NAMES) KocPool.Add(UTF8_TO_TCHAR(Nm.c_str()));
			for (int32 I = KocPool.Num() - 1; I > 0; I--) KocPool.Swap(I, FMath::RandRange(0, I));
		}
		SaveSettings(); StartMatch(); return;
	}
	else if (A >= DinkAct::CareerGo && A < DinkAct::CareerGo + 5) { CareerGo(A - DinkAct::CareerGo); return; }
	else if (A == DinkAct::RankedOpen)
	{   // ranked.js rankedSeasonCheck: a new month = a new season
		bool bOk = false; Json P = Json::parse(TCHAR_TO_UTF8(*RankedJson), &bOk); if (!bOk || !P.isObj()) P = Json::object();
		Json S = Json::obj({{"prof", P}}); std::string Note;
		if (rankedSeasonCheck(S, double(FDateTime::UtcNow().ToUnixTimestamp()) * 1000.0, &Note)) { RankedJson = UTF8_TO_TCHAR(S["prof"].dump().c_str()); SaveSettings(); }
		if (!Note.empty()) Toast(UTF8_TO_TCHAR(Note.c_str()), 4);
		Screen = EDinkScreen::Ranked; return;
	}
	else if (A == DinkAct::RankedGo)
	{   // startRankedCpu: 1v1 against a computer picked by your ELO
		if (!ModeSetsFormat()) bPrevDoubles = bDoubles;
		ModeId = TEXT("ranked"); bDoubles = false;
		SaveSettings(); StartMatch(); return;
	}
	else if (A == DinkAct::NetHostA) { NetHost(); return; }
	else if (A == DinkAct::NetJoinA) { NetJoin(); return; }
	else if (A == DinkAct::NetCancel) { NetStop(TEXT("")); return; }
	else if (A == DinkAct::LocalOpen) { Screen = EDinkScreen::Local; return; }
	else if (A == DinkAct::LocalFmt || A == DinkAct::LocalFmt + 1) { bLocalDoubles = A == DinkAct::LocalFmt + 1; SaveSettings(); return; }
	else if (A == DinkAct::LocalGo)
	{   // index.html #localBtn: the format picked on the Local 2 players screen (your Quick match format comes back after)
		if (!ModeSetsFormat()) bPrevDoubles = bDoubles;
		ModeId = TEXT("local"); bDoubles = bLocalDoubles;
		SaveSettings(); StartMatch(); return;
	}
	else if (A == DinkAct::PracGo) { ModeId = TEXT("practice"); SaveSettings(); StartMatch(); return; }
	else if (A == DinkAct::Fps || A == DinkAct::Fps + 1) bShowFps = A == DinkAct::Fps + 1;
	else if (A == DinkAct::RankFx || A == DinkAct::RankFx + 1) bRankFx = A == DinkAct::RankFx;
	else if (A == DinkAct::News) { NewsOpen(); return; }
	else if (A == DinkAct::NewsClose) { bNewsOpen = false; return; }
	else if (A == DinkAct::Daily)
	{
		if (CoinDay == Today()) { Toast(TEXT("Already claimed today - come back tomorrow")); return; }
		CoinDay = Today(); Coins += 50; Toast(TEXT("+50 coins")); SaveSettings(); return;
	}
	else if (A >= DinkAct::ShopItem && A < DinkAct::CustSet)
	{
		const int32 I = A - DinkAct::ShopItem;
		if (I < int32(packItems().size())) { const FString Id = UTF8_TO_TCHAR(packItems()[I].id); ShopSelect(ShopSel == Id ? FString() : Id); }
		return;
	}
	else if (A == DinkAct::ShopBuy) { ShopBuyPress(); return; }
	else if (A >= DinkAct::ShopCat && A < DinkAct::ShopCat + 5) { ShopCat = A - DinkAct::ShopCat; return; }
	else if (A >= DinkAct::CustSet)
	{
		const int32 F = (A - DinkAct::CustSet) / 100, I = (A - DinkAct::CustSet) % 100;
		if (F < DinkCust::NumFields && DinkCust::Values(F).IsValidIndex(I))
		{
			const FString V = DinkCust::Values(F)[I];
			if (!Owns(F, V) && F == DinkCust::Title) { Toast(TEXT("Locked: ") + LockReason(F, V)); return; }   // (menu.js: a locked title does nothing)
			if (!Owns(F, V))
			{
				// locked: try it on (the stage athlete wears it; your saved look doesn't change)
				bTrying = true; TryF = F; TryV = V; RebuildPreview();
				Toast(TEXT("Preview only: ") + LockReason(F, V));
				return;
			}
			bTrying = false; DinkCust::Set(MyLook, F, V); RebuildPreview();
		}
	}
	else if (A >= DinkAct::CustCat && A < DinkAct::CustCat + DinkCust::Categories().Num()) { CustCategory = A - DinkAct::CustCat; return; }
	else if (A == DinkAct::Tab + 2) { Screen = EDinkScreen::Customize; return; }
	else if (A == DinkAct::Tab + 3) { Screen = EDinkScreen::Shop; return; }
	else if (A == DinkAct::Tab + 1) { Screen = EDinkScreen::Practice; return; }
	else if (A == DinkAct::Tab + 0) { Screen = EDinkScreen::Multi; return; }
	else if (A == DinkAct::Tab + 4) { Screen = EDinkScreen::Stats; return; }
	else if (A >= DinkAct::Tab && A < DinkAct::Tab + 5) { Screen = EDinkScreen::Soon; SoonTab = A - DinkAct::Tab; return; }
	else if (A == DinkAct::Replay)
	{
		if (RepHas() && Rep->start(Phase == EDinkPhase::Over, RepNames())) { Charge = FCharge(); UE_LOG(LogTemp, Display, TEXT("DINK replay start")); }
		return;
	}
	else if (A >= DinkAct::Tut && A < DinkAct::Tut + 3) { TutStart(A - DinkAct::Tut); return; }
	else if (A >= DinkAct::TutFeed && A < DinkAct::TutFeed + 7)
		{ if (IsTut() && Tut->free) Tut->freePick(FREE_FEEDS[size_t(A - DinkAct::TutFeed)].first, FRnd); return; }
	else if (A >= DinkAct::TutQuiz && A < DinkAct::TutQuiz + 4)
	{   // a quiz answer: the next question after the feedback (quizAnswer's ms; 0 = the step is complete)
		const size_t I = size_t(A - DinkAct::TutQuiz);
		if (IsTut() && QuizAt < 0 && I < Tut->quiz.opts.size()) { const int Ms = Tut->quizAnswer(Tut->quiz.opts[I]); if (Ms > 0) QuizAt = RealT + Ms / 1000.0; }
		return;
	}
	else if (A == DinkAct::TutSkip) { if (IsTut()) { Json S = ProfS(TargetBest); QuizAt = -1; Tut->skip(S, FRnd); } return; }
	else if (A == DinkAct::TutExit) { TitleAction(DinkAct::Lobby); return; }
	else if (A == DinkAct::TutPlay) { TitleAction(DinkAct::Lobby); TitleAction(DinkAct::Start); return; }   // the tutorial's last step: a match
	else if (A == DinkAct::TutAgain) { if (IsTut() && Tut->free) Tut->freePick("target", FRnd); return; }
	else if (A >= DinkAct::Soon) { Toast(TEXT("Coming to the Unreal version soon - Quick match is ready to play")); return; }
	else if (A == DinkAct::Back)
	{
		if (Screen == EDinkScreen::Multi && Net) NetStop(TEXT(""));   // leaving stops hosting / joining
		Screen = Screen == EDinkScreen::Quick || Screen == EDinkScreen::Ranked ? EDinkScreen::Play : Screen == EDinkScreen::Local ? EDinkScreen::Multi : EDinkScreen::Home;
		return;
	}
	else if (A == DinkAct::Rematch && ModeId == TEXT("career") && Winner == 0 && !bCareerNext)
		{ TitleAction(DinkAct::Lobby); Screen = EDinkScreen::Career; return; }   // the tour is won: back to the tours
	else if (A == DinkAct::Rematch && IsOnline())
	{   // the host starts the next match; a guest asks for it (main.js: k 'rematch')
		if (MyIdx == 0) StartMatch(); else { NetSend(Json::obj({{"k", "rematch"}})); Toast(TEXT("Asked the host for a rematch")); }
		return;
	}
	else if (A == DinkAct::Start || A == DinkAct::Rematch) { if (A == DinkAct::Start) ModeId.Empty(); SaveSettings(); StartMatch(); return; }
	else if (A == DinkAct::Lobby)
	{
		if (IsOnline()) { NetStop(TEXT("")); return; }
		const bool bWasTut = ModeId == TEXT("tutorial"), bWasLocal = IsLocal();   // practice / local go back to their own screen
		TutEnd(); LocalView(false);
		WxId = TEXT("clear"); ApplyWeather(); if (ModeSetsFormat()) bDoubles = bPrevDoubles; if (ModeId == TEXT("career")) CareerT = -1; ModeId.Empty();
		Phase = EDinkPhase::Title; Screen = bWasTut ? (TutKind == 2 ? EDinkScreen::Modes : EDinkScreen::Practice) : bWasLocal ? EDinkScreen::Local : EDinkScreen::Home; Charge = FCharge(); Charge2 = FCharge();
		return;
	}
	else if (A == DinkAct::Quit) { SaveSettings(); UKismetSystemLibrary::QuitGame(GetWorld(), GetWorld()->GetFirstPlayerController(), EQuitPreference::Quit, false); return; }
	SaveSettings();
}

// ---- frame timing + the automatic resolution (perf.js / dynres.js)
// The browser's controller (src/core/dynres.js, ported as PickleGame dynres) needs a GPU timer or frames locked to the
// screen's refresh to tell a slow frame. On Apple GPUs neither holds: the RHI's GPU frame time counts the idle time to
// the next frame too (it read 16.7 ms in the lobby, which draws almost nothing), the render thread's time includes its
// waits on the GPU, and a GPU-bound frame doesn't wait a whole extra refresh (High ran a steady ~55 FPS, mixing 17 and
// 33 ms frames, and dynres saw the 17 ms ones as headroom). So the app judges the frame rate itself against a 60 FPS
// target, with dynres.js's steps and holds: 0.5 s under ~57 FPS -> one step down (0.1, floor 0.7); 3 s at 59+ FPS -> one
// step up; a drop right after a raise doubles the wait before the next raise (up to 24 s), so it can't flicker.
struct FDinkDynres
{
	double Scale = 1, Win = 0, Sum = 0, OverT = 0, UnderT = 0, Hold = 3, LastUp = -1, T = 0, LastAvg = Target; int32 N = 0;
	static constexpr double Target = 1.0 / 60, Min = 0.7, Step = 0.1, OverHold = 0.5, UnderHold = 3, HoldMax = 24, Window = 0.25, Hitch = 0.09;
	bool Update(double Dt)   // true when Scale changed
	{
		if (!(Dt > 0) || Dt >= Hitch) return false;   // (loading, a hidden window)
		T += Dt; Win += Dt; Sum += Dt; N++;
		if (Win < Window) return false;
		const double Avg = Sum / N; Win = Sum = 0; N = 0; LastAvg = Avg;
		if (Avg > Target * 1.05)
		{
			UnderT = 0; OverT += Window;
			if (OverT < OverHold || Scale <= Min) return false;
			OverT = 0;
			if (LastUp >= 0 && T - LastUp < 2 * Hold) { Hold = FMath::Min(HoldMax, Hold * 2); LastUp = -1; }
			Scale = FMath::Max(Min, FMath::RoundToDouble((Scale - Step) * 100) / 100); return true;
		}
		if (Avg < Target * 1.02)
		{
			OverT = 0; UnderT += Window;
			if (UnderT < Hold || Scale >= 1) return false;
			UnderT = 0; LastUp = T;
			Scale = FMath::Min(1.0, FMath::RoundToDouble((Scale + Step) * 100) / 100); return true;
		}
		return false;
	}
};

void ADinkMatch::PerfStep(float Dt)
{
	const double GpuMs = FPlatformTime::ToMilliseconds(RHIGetGPUFrameCycles(0));
	const double GameMs = FPlatformTime::ToMilliseconds(GGameThreadTime), RendMs = FPlatformTime::ToMilliseconds(GRenderThreadTime);
	PerfN++; PerfSum += Dt; PerfGpu += GpuMs; PerfGame += GameMs; PerfRend += RendMs; PerfWorst = FMath::Max(PerfWorst, double(Dt));
	// the automatic resolution: in a match only (the lobby draws no world)
	if (!Dyn) Dyn = MakeShared<FDinkDynres>();
	if (!bNoDynres && Phase == EDinkPhase::Playing)
	{
		if (Dyn->Update(Dt))
		{
			DynScale = Dyn->Scale; GfxFor = FIntPoint(0, 0);   // ApplyGraphics re-applies the screen percentage
			UE_LOG(LogTemp, Display, TEXT("DINK dynres scale %.2f (%.1f FPS over the last %.2f s, next raise after %.0f s)"), DynScale, 1.0 / Dyn->LastAvg, FDinkDynres::Window, Dyn->Hold);
		}
	}
	else if (DynScale != 1 || Dyn->T > 0) { *Dyn = FDinkDynres(); DynScale = 1; GfxFor = FIntPoint(0, 0); }   // (each match starts at full size)
	static bool bProfiled = false;   // tests: -dinkperf -dinkprofile dumps one frame's GPU timings to the log 15 s in
	if (bPerfLog && !bProfiled && RealT > 15 && FParse::Param(FCommandLine::Get(), TEXT("dinkprofile")) && GEngine)
	{ bProfiled = true; GEngine->Exec(GetWorld(), TEXT("ProfileGPU")); }
	if (RealT < PerfT + 1) return;
	FpsShown = float(PerfN / FMath::Max(1e-6, PerfSum)); GpuShown = float(PerfGpu / PerfN); CpuShown = float(FMath::Max(PerfGame, PerfRend) / PerfN);
	WorstShown = float(PerfWorst * 1000);
	if (bPerfLog)
		UE_LOG(LogTemp, Display, TEXT("DINK perf %s %s: %.1f fps, worst %.1f ms, gpu %.1f ms, game %.1f ms, render %.1f ms, res %.2f"),
			GraphicsName(Graphics), Phase == EDinkPhase::Playing ? *MapId : TEXT("lobby"), FpsShown, WorstShown, GpuShown, PerfGame / PerfN, PerfRend / PerfN, DynScale);
	PerfT = RealT; PerfN = 0; PerfSum = PerfGpu = PerfGame = PerfRend = PerfWorst = 0;
}

// The Low / Medium / High render features. High: Unreal's Epic scalability + virtual shadow maps (sharp, stable
// shadows); Medium: High scalability, cascaded shadows; Low: Medium scalability, no screen-space reflections, fewer
// particles (FX low quality). All three: the sky light + the maps' baked AO for the ambient light, screen-space
// reflections (High / Medium), TAA. No Lumen: on this Mac (Apple M5, 2560x1600) its screen probe gather alone took
// ~21 ms a frame - High fell from ~55 to ~22 FPS (the browser game dropped Ultra for the same reason, v2.23.1).
void ADinkMatch::ApplyQuality()
{
	if (QualityFor == Graphics) return;
	QualityFor = Graphics;
	Scalability::FQualityLevels Q = Scalability::GetQualityLevels();
	Q.SetFromSingleQualityLevel(Graphics == 0 ? 3 : Graphics == 1 ? 2 : 1);
	Q.ResolutionQuality = 100;   // the resolution is ApplyGraphics' (window cap x automatic resolution)
	Scalability::SetQualityLevels(Q, true);
	auto Cv = [](const TCHAR* N, int32 V) { if (IConsoleVariable* C = IConsoleManager::Get().FindConsoleVariable(N)) C->Set(V, ECVF_SetByCode); };
	Cv(TEXT("r.DynamicGlobalIlluminationMethod"), 0);
	Cv(TEXT("r.ReflectionMethod"), Graphics == 2 ? 0 : 2);
	Cv(TEXT("r.AntiAliasingMethod"), 2);
	Cv(TEXT("r.VSync"), 1);   // frames paced to the screen (no tearing); the automatic resolution learns its refresh rate
	Cv(TEXT("r.Shadow.Virtual.Enable"), Graphics == 0 ? 1 : 0);
	// (the view's GI / reflection method comes from the post-process settings, which only read the console variables
	// once: set them there too)
	auto Method = [](const TCHAR* N) { IConsoleVariable* C = IConsoleManager::Get().FindConsoleVariable(N); return C ? C->GetInt() : 0; };
	auto SetMethods = [&]()
	{
		if (!PostFX) return;
		FPostProcessSettings& S = PostFX->Settings;
		S.bOverride_DynamicGlobalIlluminationMethod = true; S.DynamicGlobalIlluminationMethod = EDynamicGlobalIlluminationMethod::Type(Method(TEXT("r.DynamicGlobalIlluminationMethod")));
		S.bOverride_ReflectionMethod = true; S.ReflectionMethod = EReflectionMethod::Type(Method(TEXT("r.ReflectionMethod")));
	};
	// tests: -dinkcv=name=value+name=value (after the level's own values)
	FString Extra; if (FParse::Value(FCommandLine::Get(), TEXT("dinkcv="), Extra, false))
	{
		TArray<FString> Parts; Extra.ParseIntoArray(Parts, TEXT("+"));
		for (const FString& P : Parts) { FString K, V; if (P.Split(TEXT("="), &K, &V)) if (IConsoleVariable* C = IConsoleManager::Get().FindConsoleVariable(*K)) C->Set(*V, ECVF_SetByCode); }
	}
	SetMethods();
	if (FX) FX->SetLowQuality(Graphics == 2);
	UE_LOG(LogTemp, Display, TEXT("DINK quality %s: scalability %d, GI %d, reflections %d, VSM %d"), GraphicsName(Graphics), Q.ShadowQuality,
		IConsoleManager::Get().FindConsoleVariable(TEXT("r.DynamicGlobalIlluminationMethod"))->GetInt(), IConsoleManager::Get().FindConsoleVariable(TEXT("r.ReflectionMethod"))->GetInt(),
		IConsoleManager::Get().FindConsoleVariable(TEXT("r.Shadow.Virtual.Enable"))->GetInt());
}

FString ADinkMatch::Version() { return GetDefault<UGeneralProjectSettings>()->ProjectVersion; }

void ADinkMatch::NewsOpen()
{
	NewsSeenBefore = SeenVersion; bNewsOpen = true;
	if (SeenVersion != Version() && !FString(FCommandLine::Get()).Contains(TEXT("-dink"))) { SeenVersion = Version(); SaveSettings(); }   // (test runs save nothing)
}

static FString SettingsPath() { return FPaths::ProjectSavedDir() / TEXT("DinkSettings.txt"); }

void ADinkMatch::SaveSettings() const
{
	if (bAuto || bBot || bTestNoSave) return;   // test runs never touch the player's choices
	FString Txt = FString::Printf(TEXT("diff=%d\nmap=%s\ncourt=%s\ndoubles=%d\nbestof=%d\ngraphics=%d\nsound=%d\n"),
		DiffIndex, *MapChoice, *CourtTheme, (ModeSetsFormat() ? bPrevDoubles : bDoubles) ? 1 : 0, BestOf, Graphics, SoundLevel);
	Txt += TEXT("career.done=") + FString::Join(CareerDone, TEXT(",")) + TEXT("\ncareer.trophies=") + FString::Join(Trophies, TEXT(",")) + TEXT("\n");
	Txt += FString::Printf(TEXT("prog.xp=%.0f\nprog.coins=%d\nprog.played=%d\nprog.won=%d\nprog.coinDay=%s\nprog.survBest=%d\nprog.kocBest=%d\nprog.targetBest=%d\nprog.ranked=%s\n"), Xp, Coins, Played, Won, *CoinDay, SurvBest, KocBest, TargetBest, *RankedJson);
	Txt += FString::Printf(TEXT("prog.perf=%d\nprog.dives=%d\nprog.sigs=%d\nprog.dblWins=%d\nprog.legendWins=%d\n"), Perf, Dives, Sigs, DblWins, LegendWins);
	for (int32 F = 0; F < DinkCust::NumFields; F++) Txt += FString::Printf(TEXT("look.%s=%s\n"), DinkCust::Key(F), *DinkCust::Get(MyLook, F));
	Txt += FString::Printf(TEXT("localDoubles=%d\n"), bLocalDoubles ? 1 : 0);
	Txt += FString::Printf(TEXT("showFps=%d\nseenVersion=%s\nrankFx=%d\n"), bShowFps ? 1 : 0, *SeenVersion, bRankFx ? 1 : 0);
	Txt += TEXT("prog.items=") + FString::Join(Items.Array(), TEXT(",")) + TEXT("\n");
	Txt += FString::Printf(TEXT("prog.dealsDay=%s\nprog.dealIds=%s\nprog.bought=%d\n"), *DealsDay, *FString::Join(DealIds, TEXT(",")), Bought);
	FFileHelper::SaveStringToFile(Txt, *SettingsPath());
}

void ADinkMatch::LoadSettings()
{
	FString Txt;
	if (!FFileHelper::LoadFileToString(Txt, *SettingsPath())) return;
	TArray<FString> Lines; Txt.ParseIntoArrayLines(Lines);
	const TArray<FString> Maps = MapIds();
	for (const FString& L : Lines)
	{
		FString K, V; if (!L.Split(TEXT("="), &K, &V)) continue;
		if (K == TEXT("diff")) DiffIndex = FMath::Clamp(FCString::Atoi(*V), 0, 3);
		else if (K == TEXT("map") && (V == TEXT("random") || Maps.Contains(V))) MapChoice = V;
		else if (K == TEXT("court") && CourtName(V) != TEXT("Blue / green")) CourtTheme = V;
		else if (K == TEXT("doubles")) bDoubles = FCString::Atoi(*V) != 0;
		else if (K == TEXT("bestof")) BestOf = FCString::Atoi(*V) == 3 ? 3 : 1;
		else if (K == TEXT("graphics")) Graphics = FMath::Clamp(FCString::Atoi(*V), 0, 2);
		else if (K == TEXT("sound")) SoundLevel = FMath::Clamp(FCString::Atoi(*V), 0, 2);
		else if (K == TEXT("prog.xp")) Xp = FMath::Max(0.0, FCString::Atod(*V));
		else if (K == TEXT("prog.coins")) Coins = FMath::Max(0, FCString::Atoi(*V));
		else if (K == TEXT("prog.played")) Played = FMath::Max(0, FCString::Atoi(*V));
		else if (K == TEXT("prog.won")) Won = FMath::Max(0, FCString::Atoi(*V));
		else if (K == TEXT("prog.perf")) Perf = FMath::Max(0, FCString::Atoi(*V));
		else if (K == TEXT("prog.dives")) Dives = FMath::Max(0, FCString::Atoi(*V));
		else if (K == TEXT("prog.sigs")) Sigs = FMath::Max(0, FCString::Atoi(*V));
		else if (K == TEXT("prog.dblWins")) DblWins = FMath::Max(0, FCString::Atoi(*V));
		else if (K == TEXT("prog.legendWins")) LegendWins = FMath::Max(0, FCString::Atoi(*V));
		else if (K == TEXT("prog.coinDay")) CoinDay = V;
		else if (K == TEXT("career.done")) V.ParseIntoArray(CareerDone, TEXT(","));
		else if (K == TEXT("career.trophies")) V.ParseIntoArray(Trophies, TEXT(","));
		else if (K == TEXT("prog.survBest")) SurvBest = FMath::Max(0, FCString::Atoi(*V));
		else if (K == TEXT("prog.kocBest")) KocBest = FMath::Max(0, FCString::Atoi(*V));
		else if (K == TEXT("prog.ranked")) RankedJson = V;
		else if (K == TEXT("localDoubles")) bLocalDoubles = FCString::Atoi(*V) != 0;
		else if (K == TEXT("showFps")) bShowFps = FCString::Atoi(*V) != 0;
		else if (K == TEXT("rankFx")) bRankFx = FCString::Atoi(*V) != 0;
		else if (K == TEXT("seenVersion")) SeenVersion = V;
		else if (K == TEXT("prog.items")) { TArray<FString> A; V.ParseIntoArray(A, TEXT(",")); Items = TSet<FString>(A); }
		else if (K == TEXT("prog.dealsDay")) DealsDay = V;
		else if (K == TEXT("prog.dealIds")) V.ParseIntoArray(DealIds, TEXT(","));
		else if (K == TEXT("prog.bought")) Bought = FMath::Max(0, FCString::Atoi(*V));
		else if (K == TEXT("prog.targetBest")) TargetBest = FMath::Max(0, FCString::Atoi(*V));
		else if (K.StartsWith(TEXT("look.")))
			for (int32 F = 0; F < DinkCust::NumFields; F++) if (K.Mid(5) == DinkCust::Key(F)) DinkCust::Set(MyLook, F, V);
	}
}

// The render resolution. High draws every pixel of the window (Retina included: bAllowHighDPIInGameMode in
// DefaultEngine.ini - without it the Mac drew the game at half resolution and stretched it, which looked blurry);
// Medium / Low cap the pixels drawn and let TAA upsample them.
void ADinkMatch::ApplyGraphics()
{
	UGameViewportClient* VC = GetWorld() ? GetWorld()->GetGameViewport() : nullptr;
	if (!VC || !VC->Viewport) return;
#if PLATFORM_MAC
	// full screen on a Mac: the engine puts the window under the menu bar (33 points down) but keeps the whole screen's
	// height, so its bottom hung off the screen (the Play button was cut off). Fit it to the visible area.
	if (RealT >= NextWinFit)
		if (TSharedPtr<SWindow> Win = VC->GetWindow())
		{
			NextWinFit = RealT + 0.5;
			if (Win->GetWindowMode() != EWindowMode::Windowed)
			{
				FDisplayMetrics DM; FDisplayMetrics::RebuildDisplayMetrics(DM);
				const FPlatformRect& WA = DM.PrimaryDisplayWorkAreaRect;
				const FVector2D P = Win->GetPositionInScreen(), S = Win->GetSizeInScreen();
				// (only the height is compared: the work area's top comes in points, the window's in pixels; macOS keeps the
				// window below the menu bar wherever it's asked to go)
				if (WA.Bottom > WA.Top && S.Y > WA.Bottom - WA.Top + 1)
				{
					const FVector2D NP = P, NS(S.X, WA.Bottom - WA.Top);
					UE_LOG(LogTemp, Display, TEXT("DINK window fit: %.0f,%.0f %.0fx%.0f -> %.0f,%.0f %.0fx%.0f"), P.X, P.Y, S.X, S.Y, NP.X, NP.Y, NS.X, NS.Y);
					Win->ReshapeWindow(NP, NS);
				}
			}
		}
#endif
	const FIntPoint Sz = VC->Viewport->GetSizeXY();
	if (Sz.X <= 0 || (Sz == GfxFor && Graphics == GfxLevelFor)) return;
	GfxFor = Sz; GfxLevelFor = Graphics;
	const double Px = double(Sz.X) * Sz.Y, Cap = Graphics == 0 ? 1e12 : Graphics == 1 ? 2.2e6 : 1.1e6;
	const float Pct = float(FMath::Clamp(100.0 * FMath::Sqrt(Cap / Px), 50.0, 100.0) * DynScale);
	// the engine's default picks the percentage from the display's resolution (r.ScreenPercentage.Default.Desktop.Mode 1:
	// lower on big / Retina screens); the game sets it itself
	auto Cv = [](const TCHAR* N, float V) { if (IConsoleVariable* C = IConsoleManager::Get().FindConsoleVariable(N)) C->Set(V, ECVF_SetByCode); };
	Cv(TEXT("r.ScreenPercentage.Default.Desktop.Mode"), 0);
	Cv(TEXT("r.ScreenPercentage.Default"), Pct);
	Cv(TEXT("r.ScreenPercentage"), Pct);
	UE_LOG(LogTemp, Display, TEXT("DINK graphics %s: window %dx%d, screen percentage %.0f"), GraphicsName(Graphics), Sz.X, Sz.Y, Pct);
	if (TSharedPtr<SWindow> Win = VC->GetWindow())
	{
		FDisplayMetrics DM; FDisplayMetrics::RebuildDisplayMetrics(DM);
		const FVector2D P = Win->GetPositionInScreen(), S = Win->GetSizeInScreen();
		UE_LOG(LogTemp, Display, TEXT("DINK window mode %d at %.0f,%.0f size %.0fx%.0f dpi %.2f; display %dx%d, work area %d,%d - %d,%d"),
			int(Win->GetWindowMode()), P.X, P.Y, S.X, S.Y, Win->GetDPIScaleFactor(), DM.PrimaryDisplayWidth, DM.PrimaryDisplayHeight,
			DM.PrimaryDisplayWorkAreaRect.Left, DM.PrimaryDisplayWorkAreaRect.Top, DM.PrimaryDisplayWorkAreaRect.Right, DM.PrimaryDisplayWorkAreaRect.Bottom);
	}
	for (const TCHAR* N : {TEXT("r.ScreenPercentage.Default.Desktop.Mode"), TEXT("r.ScreenPercentage.Mode"), TEXT("r.AntiAliasingMethod"),
		TEXT("r.DynamicGlobalIlluminationMethod"), TEXT("r.ReflectionMethod"), TEXT("r.Shadow.Virtual.Enable"), TEXT("sg.ResolutionQuality")})
		if (IConsoleVariable* V = IConsoleManager::Get().FindConsoleVariable(N)) UE_LOG(LogTemp, Display, TEXT("DINK cvar %s = %s"), N, *V->GetString());
}

// ---- the lobby's stage (index.html #homeStage): your athlete in the menu idle, filmed alone by a scene capture far
// above the court (STAGE_Y), drawn by the HUD between the backdrop's spotlight and the Play button. The capture keeps
// the alpha (r.PostProcessing.PropagateAlpha in DefaultEngine.ini), so only the athlete covers the backdrop.
static constexpr double STAGE_Y = 150;    // metres above the court: nothing of the map near it
static constexpr double STAGE_VFOV = 24.3, STAGE_D = 6, STAGE_EYE = 0.955;   // the browser's framing: feet at 87%, head at 23% of the screen

void ADinkMatch::BuildStage()
{
	Preview = MakeShared<FDinkAthlete>();
	if (!Preview->Build(this, Root, MyLook)) { Preview.Reset(); return; }
	StageCap = NewObject<USceneCaptureComponent2D>(this, TEXT("StageCap"));
	StageCap->SetupAttachment(Root);
	StageCap->RegisterComponent();
	StageCap->PrimitiveRenderMode = ESceneCapturePrimitiveRenderMode::PRM_UseShowOnlyList;
	StageBall = Piece(LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Sphere.Sphere")), FLinearColor::FromSRGBColor(FColor::FromHex(TEXT("#f4d35e"))), false);
	if (UStaticMesh* BM = LoadObject<UStaticMesh>(nullptr, TEXT("/Game/Dink/Props/Ball/ball/StaticMeshes/ball.ball")))
	{
		StageBall->SetStaticMesh(BM);
		StageBallLook.Empty();   // (StageStep puts the ball colour / design on it)
	}
	else StageBall->SetWorldScale3D(FVector(BALL_R * 2));
	StageBall->SetVisibility(false);
	StageShowOnly();
	StagePA = makeAthlete(0, MyLook.Sim(), 0);
	StageCap->CaptureSource = ESceneCaptureSource::SCS_FinalColorLDR;
	StageCap->bCaptureEveryFrame = false;
	StageCap->bCaptureOnMovement = false;
	StageCap->bAlwaysPersistRenderingState = true;
	StageCap->ShowFlags.SetFog(false);
	StageCap->ShowFlags.SetAtmosphere(false);
	StageCap->ShowFlags.SetMotionBlur(false);
	StageRT = NewObject<UTextureRenderTarget2D>(this);
	StageRT->RenderTargetFormat = RTF_RGBA8_SRGB;
	StageRT->ClearColor = FLinearColor::Transparent;
	StageRT->InitAutoFormat(512, 1024);
	StageCap->TextureTarget = StageRT;
	if (UMaterialInterface* SM = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_Stage.M_Stage")))
		{ StageMat = UMaterialInstanceDynamic::Create(SM, this); StageMat->SetTextureParameterValue(TEXT("Tex"), StageRT); }
	Pics = MakeShared<FDinkItemPics>();
	Pics->Build(this, Root);
}

// Customize: rebuild the stage athlete in the new look (the capture's show-only list follows its new parts)
void ADinkMatch::RebuildPreview()
{
	if (!StageCap) return;
	if (Preview) Preview->Destroy();
	Preview = MakeShared<FDinkAthlete>();
	FDinkLook L = MyLook;
	if (bTrying) DinkCust::Set(L, TryF, TryV);
	if (!Preview->Build(this, Root, L)) { Preview.Reset(); return; }
	StageShowOnly();
	StagePA = makeAthlete(0, MyLook.Sim(), 0);
	bPreviewShown = true;
}

void ADinkMatch::StageShowOnly()
{
	StageCap->ClearShowOnlyComponents();
	TArray<UPrimitiveComponent*> Parts;
	if (Preview) Preview->Parts(Parts);
	if (FX) FX->Cos.Components(Parts);
	if (StageBall) Parts.Add(StageBall);
	for (UPrimitiveComponent* P : Parts) StageCap->ShowOnlyComponent(P);
}

// rankfx.js PlayerRankFX.update for one athlete: its drawn paddle (dims x 0.97) and crown, DY metres lower (the stage
// athlete stands STAGE_Y above the court; the effects there are relative to its feet)
static void RankFxOf(FDinkCosFX& C, int32 Slot, FDinkAthlete& At, const FDinkLook& L, const pickle::PaddleDims& D, double Dt, double DY)
{
	FDinkCosFX::FRankPad Pad; FDinkCosFX::FRankCrown Cr;
	const bool bPad = At.PaddleFrame(Pad.P, Pad.Xa, Pad.Tip, Pad.N);
	Pad.A = D.a * 0.97; Pad.B = D.b * 0.97; Pad.P.Y -= DY;
	const bool bCr = L.Headwear == TEXT("crown") && At.CrownPoints(Cr.C, Cr.Tips, Cr.R);
	if (bCr) { Cr.C.Y -= DY; for (FVector3d& T : Cr.Tips) T.Y -= DY; }
	C.RankAt(Slot, L.PaddleFinish, bPad ? &Pad : nullptr, bCr ? &Cr : nullptr, Dt);
}

void ADinkMatch::UpdateStage(float Dt)
{
	const bool Show = Phase == EDinkPhase::Title && (Screen == EDinkScreen::Home || Screen == EDinkScreen::Customize || Screen == EDinkScreen::Shop) && Preview.IsValid() && StageCap;
	if (Preview && Show != bPreviewShown) { Preview->SetShown(Show); bPreviewShown = Show; }
	if (FX && (Phase == EDinkPhase::Title) != bCosStage)
	{   // the effects move between the court and the stage: nothing carries over (fx.js fxClearAll on fxSetHost)
		bCosStage = Phase == EDinkPhase::Title;
		FX->Cos.Clear(); FX->Cos.AuraHide(4); ShowKind = -1;
		FX->Cos.SetOffset(bCosStage ? U({0, STAGE_Y, 0}) : FVector::ZeroVector);
	}
	if (!Show && FX && bCosStage) { FX->Cos.AuraHide(4); if (StageBall) StageBall->SetVisibility(false); }
	UGameViewportClient* VC = GetWorld() ? GetWorld()->GetGameViewport() : nullptr;
	if (!Show || !VC || !VC->Viewport) return;
	const FIntPoint Sz = VC->Viewport->GetSizeXY();
	if (Sz.X <= 0 || Sz.Y <= 0) return;
	const float W = FMath::Min(Sz.X * 0.42f, Sz.Y * 0.72f);
	const float CX = Screen == EDinkScreen::Customize || Screen == EDinkScreen::Shop ? Sz.X * 0.78f : Sz.X / 2.f;
	StageRect = FBox2D(FVector2D(CX - W / 2, 0), FVector2D(CX + W / 2, Sz.Y));
	// 1.25x the drawn size (the capture has no TAA history: a little supersampling smooths its edges), never below
	// the drawn size (a Retina window is ~1850 px tall: a cap of 1600 rows stretched the athlete, slightly soft)
	const float SS = FMath::Clamp(2000.f / Sz.Y, 1.f, 1.25f);
	const int32 RW = FMath::Max(64, FMath::RoundToInt(W * SS)), RH = FMath::Max(64, FMath::RoundToInt(Sz.Y * SS));
	if (StageRT->SizeX != RW || StageRT->SizeY != RH) StageRT->ResizeTarget(RW, RH);
	const double TanV = FMath::Tan(FMath::DegreesToRadians(STAGE_VFOV / 2));
	StageCap->FOVAngle = float(FMath::RadiansToDegrees(2 * FMath::Atan(TanV * W / Sz.Y)));

	pickle::Athlete& PA = StagePA;
	PA.pos = PA.prev = V3{0, STAGE_Y, 0}; PA.alt = STAGE_Y; PA.vel = V3{0, 0, 0}; PA.swing.reset(); PA.dive.reset();
	rig::Ctx Ctx; Ctx.state = "menu";
	Preview->Pose(PA, RealT, V3{0, STAGE_Y - 40, 0}, Dt, Ctx);
	StageCap->SetWorldLocationAndRotation(U({0, STAGE_Y + STAGE_EYE, -STAGE_D}), FRotator(0, 180, 0));
	{   // Customize -> Paddle, or a paddle pattern tried on in the Shop: a second paddle beside the athlete, face-on to the
		// camera and swaying a little, so the face can be seen (the one in the hand hangs edge-on)
		const bool bPad = (Screen == EDinkScreen::Customize && CustCategory == 6) || (bTrying && TryF == DinkCust::PaddlePattern);
		Preview->ShowPaddle(bPad, FVector3d(-0.62, STAGE_Y + 1.2, -0.25), 0.3 * FMath::Sin(RealT * 0.9));
	}
	if (FX)
	{   // the effects on the stage (the browser's Effects showcase, on the lobby stage): the aura always; on the
		// Customize Effects tab, or trying an effect on in the Shop, the trail on a ball circling the athlete, the
		// point-win effect every few seconds and the walkout effect at the feet - the one being tried, else each in turn
		FDinkLook L = MyLook;
		if (bTrying) DinkCust::Set(L, TryF, TryV);
		FDinkCosFX& C = FX->Cos;
		C.SetOffset(U({0, STAGE_Y, 0}));
		if (FDinkCosFX::HasAura(L.Aura)) C.AuraAt(4, L.Aura, 0, 0, AURA_HIGH, Dt, Graphics == 2); else C.AuraHide(4);
		if (RankFxOn() && FDinkCosFX::HasRankFx(L.PaddleFinish, L.Headwear)) RankFxOf(C, 4, *Preview, L, PA.dims, Dt, STAGE_Y); else C.RankHide(4);
		const bool bTryFx = bTrying && (TryF == DinkCust::BallTrail || TryF == DinkCust::WinFx || TryF == DinkCust::WalkFx);
		const bool bShowcase = (Screen == EDinkScreen::Customize && CustCategory == DinkCust::FxCategory()) || (Screen == EDinkScreen::Shop && bTryFx);
		int32 Kind = -1;   // 0 trail, 1 point win, 2 walkout
		if (bShowcase)
		{
			ShowT += Dt;
			if (bTryFx) Kind = TryF == DinkCust::BallTrail ? 0 : TryF == DinkCust::WinFx ? 1 : 2;
			else
			{   // each effect the look has, 4 s apiece (the standard trail counts: '' is a trail too)
				TArray<int32> Ks; Ks.Add(0);
				if (!L.WinFx.IsEmpty()) Ks.Add(1);
				if (!L.WalkFx.IsEmpty()) Ks.Add(2);
				Kind = Ks[int32(ShowT / 4.0) % Ks.Num()];
			}
		}
		else ShowT = 0;
		if (Kind != ShowKind) { C.Clear(); ShowKind = Kind; ShowWin = 0.4; }   // a fresh scene per effect (the aura stays: it is re-emitted every frame)
		// the Ball tab, or a ball design tried on in the Shop: the ball turning slowly beside the athlete, drawn big enough to see
		const bool bBallShow = (Screen == EDinkScreen::Customize && CustCategory == DinkCust::FxCategory() - 1) || (bTrying && TryF == DinkCust::BallSkin);
		if (bBallShow && Kind < 0) Kind = 3;
		if (StageBall)
		{
			StageBall->SetVisibility(Kind == 0 || Kind == 3);
			const FString BL = L.BallColor + TEXT("|") + L.BallSkin;
			if (BL != StageBallLook && StageBall->GetStaticMesh() && StageBall->GetStaticMesh()->GetName() == TEXT("ball"))
			{ StageBallLook = BL; StageBall->SetMaterial(0, BallMaterial(this, StageBall->GetStaticMesh(), L.BallColor, L.BallSkin)); }
			if (Kind == 3)
			{
				StageBall->SetWorldScale3D(FVector(3.2));
				StageBall->SetWorldLocation(U({0.55, STAGE_Y + 1.25 + 0.04 * FMath::Sin(RealT * 1.6), 0.35}));
				StageBall->SetWorldRotation(FRotator(18, RealT * 40.0, 0));
			}
			else if (StageBall->GetStaticMesh() && StageBall->GetStaticMesh()->GetName() == TEXT("ball")) StageBall->SetWorldScale3D(FVector(1));
		}
		if (Kind == 0)
		{   // a ball circling the athlete at hitting speed, rising and falling a little
			const double A = RealT * 8.0, R = 0.62;   // (the stage is filmed ~1.8 m wide)
			const FVector3d B(FMath::Sin(A) * R, 1.1 + 0.25 * FMath::Sin(A * 0.5), FMath::Cos(A) * R * 0.8);
			StageBall->SetWorldLocation(U({B.X, STAGE_Y + B.Y, B.Z}));
			C.TrailStep(Dt, B, 16, L.BallTrail, true, true);   // (shown as a rally-speed ball: trails fade in from 7 m/s)
		}
		else if (Kind == 1 && (ShowWin -= Dt) <= 0) { C.WinFx(0, 0.35, L.WinFx, true); ShowWin = 3.0; }
		else if (Kind == 2) C.Walk(Dt, L.WalkFx, 0, 0, FLinearColor::FromSRGBColor(FColor::FromHex(L.Shirt)));
		FX->DrawFX(StageCap->GetComponentLocation(), StageCap->GetComponentRotation());
	}
	{   // a key light from the camera side and a rim light behind (the world's sun lit the athlete from the back)
		static TWeakObjectPtr<UPointLightComponent> Key, Rim;
		if (!Key.IsValid())
		{
			auto Mk = [this](float I, FLinearColor C) { UPointLightComponent* L = NewObject<UPointLightComponent>(this); L->SetIntensityUnits(ELightUnits::Candelas);
				L->SetIntensity(I); L->SetLightColor(C); L->SetAttenuationRadius(1500); L->SetCastShadows(false); L->RegisterComponent(); return L; };
			Key = Mk(60.f, FLinearColor(1.f, 0.96f, 0.9f)); Rim = Mk(40.f, FLinearColor(0.6f, 0.85f, 1.f));
		}
		Key->SetWorldLocation(U({1.2, STAGE_Y + 2.2, -3.0})); Rim->SetWorldLocation(U({-1.0, STAGE_Y + 2.4, 2.0}));
	}
	StageCap->CaptureScene();
}

void ADinkMatch::ReadInput(APlayerController* PC)
{
	if (!PC) return;
	auto Down = [this, PC](const FKey& K) { return bBot ? BotKeys.Contains(K) : PC->IsInputKeyDown(K); };
	auto Hit = [this, PC](const FKey& K) { return bBot ? BotKeys.Contains(K) && !BotPrev.Contains(K) : PC->WasInputKeyJustPressed(K); };
	auto Up = [this, PC](const FKey& K) { return bBot ? !BotKeys.Contains(K) && BotPrev.Contains(K) : PC->WasInputKeyJustReleased(K); };

	if (RepOn())
	{   // replay.js keys while it plays: Space / Enter speed, arrows skip 1.5 s, T / Esc / P close (pad: A speed, B close)
		const TPair<FKey, const char*> RK[] = {{EKeys::SpaceBar, "Space"}, {EKeys::Enter, "Enter"}, {EKeys::Gamepad_FaceButton_Bottom, "Space"},
			{EKeys::Left, "ArrowLeft"}, {EKeys::Right, "ArrowRight"}, {EKeys::Gamepad_DPad_Left, "ArrowLeft"}, {EKeys::Gamepad_DPad_Right, "ArrowRight"},
			{EKeys::T, "KeyT"}, {EKeys::Escape, "Escape"}, {EKeys::P, "KeyP"}, {EKeys::Gamepad_FaceButton_Right, "Escape"}};
		for (const auto& R : RK) if (Hit(R.Key)) { if (Rep->key(R.Value)) { Charge = FCharge(); Sim.prevBall = Sim.ball; UE_LOG(LogTemp, Display, TEXT("DINK replay closed")); } break; }
		if (Hit(EKeys::LeftMouseButton) && !bBot)
		{   // the bar's Close chip
			float X = 0, Y = 0;
			if (ADinkHUD* H = Cast<ADinkHUD>(PC->GetHUD())) if (PC->GetMousePosition(X, Y) && H->ButtonAt(FVector2D(X, Y)) == DinkAct::Replay) { Rep->stop(); Charge = FCharge(); Sim.prevBall = Sim.ball; }
		}
		return;
	}
	if (Phase != EDinkPhase::Playing)
	{
		const FKey Nums[4] = {EKeys::One, EKeys::Two, EKeys::Three, EKeys::Four};
		if (Screen == EDinkScreen::Multi && Phase == EDinkPhase::Title)
		{   // typing a friend's code (letters + digits; the difficulty keys are off here)
			static const TCHAR* DIG[10] = {TEXT("Zero"), TEXT("One"), TEXT("Two"), TEXT("Three"), TEXT("Four"), TEXT("Five"), TEXT("Six"), TEXT("Seven"), TEXT("Eight"), TEXT("Nine")};
			for (TCHAR Ch = 'A'; Ch <= 'Z'; Ch++) if (Hit(FKey(FName(*FString::Chr(Ch)))) && JoinText.Len() < 6) JoinText.AppendChar(Ch);
			for (int I = 0; I < 10; I++) if (Hit(FKey(FName(DIG[I]))) && JoinText.Len() < 6) JoinText.AppendChar(TCHAR('0' + I));
			if (Hit(EKeys::BackSpace) && JoinText.Len()) JoinText.LeftChopInline(1);
		}
		else for (int I = 0; I < 4; I++) if (Hit(Nums[I])) TitleAction(DinkAct::Diff0 + I);
		if ((Screen == EDinkScreen::Customize || Screen == EDinkScreen::Shop) && Phase == EDinkPhase::Title && !bBot)
		{   // the wheel / trackpad scrolls a long page (a notch ~ 80 px; the trackpad's small steps scroll smoothly)
			float Wh = PC->GetInputAnalogKeyState(EKeys::MouseWheelAxis);
			if (Wh == 0) Wh = Hit(EKeys::MouseScrollUp) ? 1.f : Hit(EKeys::MouseScrollDown) ? -1.f : 0.f;
			if (Wh != 0) PageScroll = FMath::Clamp(PageScroll - Wh * 80.f, 0.f, PageScrollMax);
			if (Hit(EKeys::PageDown)) PageScroll = FMath::Min(PageScroll + 500.f, PageScrollMax);
			if (Hit(EKeys::PageUp)) PageScroll = FMath::Max(PageScroll - 500.f, 0.f);
		}
		if (Hit(EKeys::LeftMouseButton) && !bBot)
		{
			// a click on one of the menus' buttons (DinkHUD draws them and remembers where)
			float X = 0, Y = 0;
			if (ADinkHUD* H = Cast<ADinkHUD>(PC->GetHUD())) if (PC->GetMousePosition(X, Y)) TitleAction(H->ButtonAt(FVector2D(X, Y)));
		}
		if (bNewsOpen && (Hit(EKeys::Enter) || Hit(EKeys::Escape) || Hit(EKeys::Gamepad_FaceButton_Bottom) || Hit(EKeys::Gamepad_FaceButton_Right)))
			{ TitleAction(DinkAct::NewsClose); return; }
		// Enter goes forward (lobby -> Play -> Quick match -> start; results -> rematch), Esc back
		if (Hit(EKeys::Enter) || Hit(EKeys::Gamepad_FaceButton_Bottom))   // (a pad's A / B work like Enter / Esc)
		{
			if (Phase == EDinkPhase::Over) TitleAction(DinkAct::Rematch);
			else if (Screen == EDinkScreen::Home) TitleAction(DinkAct::Go + int32(EDinkScreen::Play));
			else if (Screen == EDinkScreen::Play) TitleAction(DinkAct::Go + int32(EDinkScreen::Quick));
			else if (Screen == EDinkScreen::Quick) TitleAction(DinkAct::Start);
			else if (Screen == EDinkScreen::Multi && !Net) TitleAction(DinkAct::NetJoinA);
		}
		else if (Hit(EKeys::Escape) || Hit(EKeys::Gamepad_FaceButton_Right))
		{
			if (Phase == EDinkPhase::Over) TitleAction(DinkAct::Lobby);
			else if (Screen != EDinkScreen::Home) TitleAction(DinkAct::Back);
		}
		return;
	}
	if (IntroOn())
	{   // main.js: Space / Enter / Esc / a click skips the intro; nothing else works meanwhile (pad: A / B)
		if (!bBot && (Hit(EKeys::SpaceBar) || Hit(EKeys::Enter) || Hit(EKeys::Escape) || Hit(EKeys::LeftMouseButton) || Hit(EKeys::Gamepad_FaceButton_Bottom)
			|| Hit(EKeys::Gamepad_FaceButton_Right))) IntroEnd();   // (the test bot watches it through)
		Charge = FCharge(); Charge2 = FCharge();
		return;
	}
	if (Hit(EKeys::Escape)) { TitleAction(DinkAct::Lobby); return; }
	if (Hit(EKeys::T) && RepCan()) { TitleAction(DinkAct::Replay); return; }   // T between points: the last rally again
	if (bAuto) return;
	if (IsLocal())
	{   // main.js readInputs (Game.mode 'local'): each slot its own keys (KEY_DEF p1 / p2) and pad k, keyboard aim (keyAim)
		struct FSlotKeys { FKey Up, Dn, Lf, Rt, Swing, Power, CurveL, CurveR, Sig; };
		static const FSlotKeys KS[2] = {
			{EKeys::W, EKeys::S, EKeys::A, EKeys::D, EKeys::SpaceBar, EKeys::LeftShift, EKeys::Q, EKeys::E, EKeys::F},
			{EKeys::Up, EKeys::Down, EKeys::Left, EKeys::Right, EKeys::Enter, EKeys::RightShift, EKeys::Comma, EKeys::Period, EKeys::Apostrophe}};
		APlayerController* Pads[2] = {bBot ? nullptr : PC, bBot ? nullptr : SecondPC()};   // pad 1 reaches P1's controller, pad 2 the second local player's
		for (int32 Slot = 0; Slot < 2; Slot++)
		{
			const int32 Idx = SlotIdx(Slot);
			if (Idx >= (int32)Sim.players.size()) continue;
			const FSlotKeys& Kk = KS[Slot]; APlayerController* Pad = Pads[Slot]; FCharge& Ch = Slot ? Charge2 : Charge;
			auto PDown = [Pad](const FKey& K) { return Pad && Pad->IsInputKeyDown(K); };
			auto PHit = [Pad](const FKey& K) { return Pad && Pad->WasInputKeyJustPressed(K); };
			double R = (Down(Kk.Rt) ? 1 : 0) - (Down(Kk.Lf) ? 1 : 0), F = (Down(Kk.Up) ? 1 : 0) - (Down(Kk.Dn) ? 1 : 0);
			if (Pad && R == 0 && F == 0)
			{
				const double LX = Pad->GetInputAnalogKeyState(EKeys::Gamepad_LeftX), LY = Pad->GetInputAnalogKeyState(EKeys::Gamepad_LeftY);
				if (FMath::Sqrt(LX * LX + LY * LY) > 0.22) { R = FMath::Clamp(LX, -1.0, 1.0); F = FMath::Clamp(LY, -1.0, 1.0); }
				if (PDown(EKeys::Gamepad_DPad_Up)) F = 1; if (PDown(EKeys::Gamepad_DPad_Down)) F = -1;
				if (PDown(EKeys::Gamepad_DPad_Left)) R = -1; if (PDown(EKeys::Gamepad_DPad_Right)) R = 1;
			}
			const Athlete& Pl = Sim.players[Idx]; Input& Ip = Sim.inputs[Idx];
			const auto Wd = toWorld(Pl.side, R, F);
			Ip.mx = Wd.mx; Ip.mz = Wd.mz; Ip.aim = aimFor(Idx, keyAim(Pl.side, R, F)); Ip.assist = true;
			const bool bPadPower = PDown(EKeys::Gamepad_FaceButton_Left) || PDown(EKeys::Gamepad_RightTrigger);
			if (Hit(Kk.Sig) || PHit(EKeys::Gamepad_FaceButton_Top)) Ip.arm = true;
			if (!Ch.bOn)
			{
				const bool bKey = Hit(Kk.Swing), bPad = !bKey && PHit(EKeys::Gamepad_FaceButton_Bottom);
				if (bKey || bPad)
				{
					Ch.bOn = true; Ch.T0 = Sim.t; Ch.Key = bKey ? Kk.Swing : EKeys::Gamepad_FaceButton_Bottom; Ch.Src = bPad ? Pad : nullptr;
					Ch.bPower = bPad && bPadPower; Ch.bServe = Match.state == MState::Serve && Match.serverIdx == Idx;
				}
			}
			else if (Ch.Src ? !Ch.Src->IsInputKeyDown(Ch.Key) || Ch.Src->WasInputKeyJustReleased(Ch.Key) : Up(Ch.Key) || !Down(Ch.Key))
			{
				Mods Md;
				Md.power = Ch.bPower || Down(Kk.Power) || bPadPower;
				Md.curve = (Down(Kk.CurveR) ? 1 : 0) - (Down(Kk.CurveL) ? 1 : 0);
				if (Md.curve == 0) Md.curve = (PDown(EKeys::Gamepad_RightShoulder) ? 1 : 0) - (PDown(EKeys::Gamepad_LeftShoulder) ? 1 : 0);
				Md.charge = FMath::Clamp<double>(ChargeLevel(Slot), 0, 1);
				Ip.swing = true; Ip.swingMods = Md;
				Ch = FCharge();
			}
		}
		return;
	}

	Athlete& Me = Sim.players[MyIdx];
	Input& In = Sim.inputs[MyIdx];
	const double Sg = MySide() == 0 ? 1 : -1;   // player 1 looks the other way down the court
	// move: screen directions -> world (you look toward -z: right = +x, forward = -z)
	double R = (Down(EKeys::D) || Down(EKeys::Right) ? 1 : 0) - (Down(EKeys::A) || Down(EKeys::Left) ? 1 : 0);
	double F = (Down(EKeys::W) || Down(EKeys::Up) ? 1 : 0) - (Down(EKeys::S) || Down(EKeys::Down) ? 1 : 0);
	if (!bBot && R == 0 && F == 0)
	{   // a gamepad (main.js pollPads): the left stick past 0.22, or the d-pad
		const double LX = PC->GetInputAnalogKeyState(EKeys::Gamepad_LeftX), LY = PC->GetInputAnalogKeyState(EKeys::Gamepad_LeftY);
		if (FMath::Sqrt(LX * LX + LY * LY) > 0.22) { R = FMath::Clamp(LX, -1.0, 1.0); F = FMath::Clamp(LY, -1.0, 1.0); }
		if (Down(EKeys::Gamepad_DPad_Up)) F = 1; if (Down(EKeys::Gamepad_DPad_Down)) F = -1;
		if (Down(EKeys::Gamepad_DPad_Left)) R = -1; if (Down(EKeys::Gamepad_DPad_Right)) R = 1;
	}
	const bool bPadPower = Down(EKeys::Gamepad_FaceButton_Left) || Down(EKeys::Gamepad_RightTrigger);   // X / RT
	In.mx = R * Sg; In.mz = -F * Sg;
	if (Hit(EKeys::F) || Hit(EKeys::Gamepad_FaceButton_Top)) { if (IsOnline() && MyIdx != 0) NetSend(Json::obj({{"k", "arm"}})); else In.arm = true; }   // signature move (sim.js sigUse: arms a full meter / Freeze stops the ball)

	// aim: the mouse ray onto the court (main.js mouseAim), then the rules' clamp (aimFor)
	FVector O, Dir; XZ Aim{0, -HL / 2 * Sg};
	if (!bBot && PC->DeprojectMousePositionToWorld(O, Dir) && Dir.Z < -1e-4)
	{
		const FVector Hit3 = O + Dir * (-O.Z / Dir.Z);
		const double X = Hit3.Y / 100.0, Z = -Hit3.X / 100.0;
		Aim = {FMath::Clamp(X, -HW - 1, HW + 1), -Sg * FMath::Clamp(-Z * Sg, 0.3, HL + 1)};
	}
	const bool bServing = (Match.state == MState::Serve || Match.state == MState::Serving) && Match.serverIdx == MyIdx;
	In.aim = clampAim(Me, Aim, bServing, Match.serverX);

	// the tutorial panel's buttons (a click on one isn't a swing)
	if (IsTut() && !bBot && !Charge.bOn && Hit(EKeys::LeftMouseButton))
	{
		float X = 0, Y = 0;
		if (ADinkHUD* H = Cast<ADinkHUD>(PC->GetHUD())) if (PC->GetMousePosition(X, Y))
		{
			const int32 A = H->ButtonAt(FVector2D(X, Y));
			if (A != DinkAct::None) { TitleAction(A); return; }
		}
	}
	// hold to charge, release to swing (main.js chargeStart / chargeRelease / swingPressed)
	if (!Charge.bOn)
	{
		for (const FKey& K : {EKeys::LeftMouseButton, EKeys::SpaceBar, EKeys::RightMouseButton, EKeys::Gamepad_FaceButton_Bottom})
			if (Hit(K))
			{
				Charge.bOn = true; Charge.T0 = Sim.t; Charge.Key = K; Charge.bPower = K == EKeys::RightMouseButton || (K == EKeys::Gamepad_FaceButton_Bottom && bPadPower);
				Charge.bServe = Match.state == MState::Serve && Match.serverIdx == MyIdx;
				if (Charge.bServe && IsOnline() && MyIdx == 0 && !bPeerReady && RealT < PeerReadyBy) { Charge = FCharge(); Toast(TEXT("Waiting for your friend to load in")); }
				break;
			}
	}
	else if (Up(Charge.Key) || !Down(Charge.Key))
	{
		Mods M;
		M.power = Charge.bPower || Down(EKeys::RightMouseButton) || bPadPower;
		M.curve = (Down(EKeys::E) ? 1 : 0) - (Down(EKeys::Q) ? 1 : 0);
		if (M.curve == 0) M.curve = (Down(EKeys::Gamepad_RightShoulder) ? 1 : 0) - (Down(EKeys::Gamepad_LeftShoulder) ? 1 : 0);   // RB / LB
		M.charge = FMath::Clamp<double>(ChargeLevel(), 0, 1);
		if (IsOnline() && MyIdx != 0 && Link) NetSend(guestSwingMsg(*Link, FPlatformTime::Seconds() * 1000.0, M));   // the host replays it
		else { In.swing = true; In.swingMods = M; if (IsTut()) Tut->onSwing(0); }
		Charge = FCharge();
	}
}

void ADinkMatch::HandleEvents()
{
	const std::vector<std::string> RN = Rep && !IsOnline() && !Sim.events.empty() ? RepNames() : std::vector<std::string>();
	auto Name = [this](int Side) { return Side == MySide() && !IsLocal() ? FString(TEXT("You")) : TeamName(Side); };
	auto Plural = [this](int Side) { return IsLocal() ? bDoubles && Side == 0 : Side == MySide(); };   // "You serve", "P1 + P2 serve", "P2 serves"
	for (const Event& E : Sim.events)
	{
		if (IsTut())
		{   // main.js: practice = the effects + the tutorial's own feedback, no match messages
			if (FX && E.type != "rallyEnd") FX->OnEvent(E);   // (no point-won confetti: main.js skips tutorial rally ends)
			Tut->onEvent(eventJson(E), FRnd);
			if (E.type == "hit" && E.num("side", 0) == 0) { HumanHits++; UE_LOG(LogTemp, Display, TEXT("DINK human hit %d"), HumanHits); }
			continue;
		}
		if (Rep && !IsOnline()) Rep->onEvent(eventJson(E), RN);
		if (FX) FX->OnEvent(E);
		if (E.type == "hit" && Sim.lastContact)
			Shake = shakeOnHit(Shake, Sim.lastContact->shot.power, Sim.lastContact->shot.type == Stroke::Overhead);
		else if (E.type == "hit" && E.n.count("power"))   // an online guest: the host's hit, power from its info
			Shake = shakeOnHit(Shake, E.n.at("power"), E.s.count("stroke") && E.s.at("stroke") == "overhead");
		// the athletes' reactions (main.js: the other side's split step on a hit; celebrate / disappoint on a point)
		{
			const int NA = FMath::Min(Athletes.Num(), (int)Sim.players.size());
			if (E.type == "hit")
				for (int I = 0; I < NA; I++) { if (Sim.players[I].side != E.num("side", 0)) Athletes[I]->SplitStep(); }
			else if (E.type == "rallyEnd")
				for (int I = 0; I < NA; I++) Athletes[I]->React(Sim.players[I].side == E.num("winner", 0) ? TEXT("celebrate") : TEXT("disappoint"));
		}
		if (E.type == "serveSetup" && bKocSwap && Sim.cfg.koc) { bKocSwap = false; NextChallenger(); }
		if (E.type == "serveSetup")
		{
			const int Sv = E.num("server", 0), Svi = E.num("serverIdx", Sv);
			const bool Mine = Svi == MyIdx && !bAuto && !IsLocal();
			const bool LocalSv = IsLocal() && !bAuto && (Svi == 0 || Svi == SlotIdx(1));   // main.js: P1 / P2's serve hint
			const bool Mp = Match.score[Sv] >= Match.target - 1 && Match.score[Sv] - Match.score[1 - Sv] >= 1;
			const bool LastGame = Match.games[Sv] + 1 >= (Match.bestOf + 1) / 2;
			const FString Who = Names.IsValidIndex(Svi) ? Names[Svi].ToUpper() : FString(TEXT("COMPUTER"));
			Say(Mp ? (LastGame ? TEXT("MATCH POINT") : TEXT("GAME POINT")) : Mine ? FString(TEXT("YOUR SERVE")) : (Svi == 2 ? TEXT("PARTNER ") : TEXT("")) + Who + TEXT(" TO SERVE"),
				Mine ? TEXT("Aim at the box with the mouse - hold and release click (or Space) to serve") : !LocalSv ? TEXT("")
					: Svi == 0 ? TEXT("P1: aim with W A S D \u00b7 Space to serve") : TEXT("P2: aim with the arrows \u00b7 Enter to serve"),
				FLinearColor(1.f, 0.85f, 0.25f));
		}
		else if (E.type == "rallyEnd")
		{
			const int W = E.num("winner", 0);
			auto S = E.s.find("reason"), Sub = E.s.find("sub");
			FString Reason = S != E.s.end() ? UTF8_TO_TCHAR(S->second.c_str()) : TEXT("POINT");
			FString Line = Sub != E.s.end() && !Sub->second.empty() ? FString(UTF8_TO_TCHAR(Sub->second.c_str())) + TEXT(" - ") : FString();
			Line += E.num("sideOut", 0) ? TEXT("Side out - ") + Name(W) + (Plural(W) ? TEXT(" serve") : TEXT(" serves")) : TEXT("Point to ") + Name(W);
			if (Sim.cfg.koc)
			{   // King of the Court: a crown for the king, or the court changes hands
				if (E.num("crown", 0)) { Reason = TEXT("CROWN!"); Line = Name(W) + (Plural(W) ? TEXT(" keep the court") : TEXT(" keeps the court")); }
				else if (E.num("dethroned", 0)) { Reason = TEXT("NEW KING"); Line = Name(W) + (Plural(W) ? TEXT(" take the court") : TEXT(" takes the court")); }
				if (W == 0 && !E.num("final", 0)) bKocSwap = true;   // the beaten challenger leaves; the next one walks on
			}
			Say(Reason, Line, IsLocal() && !bDoubles ? FLinearColor(1.f, 0.85f, 0.25f) : W == MySide() ? FLinearColor(0.45f, 1.f, 0.45f) : FLinearColor(1.f, 0.4f, 0.4f));
			if (E.num("gameWon", -1) >= 0 && !E.num("final", 0))
				Say(FString::Printf(TEXT("GAME %d - %s"), Match.games[0] + Match.games[1], *Name(E.num("gameWon", 0)).ToUpper()),
					FString::Printf(TEXT("Games %d-%d - best of %d"), Match.games[0], Match.games[1], Match.bestOf), FLinearColor(1.f, 0.85f, 0.25f), 3.0);
			if (E.num("final", 0)) Say(TEXT("GAME!"), Name(W) + (Plural(W) ? TEXT(" win the match") : TEXT(" wins the match")), FLinearColor(1.f, 0.85f, 0.25f), 3.0);
			UE_LOG(LogTemp, Display, TEXT("DINK rallyEnd winner=%d reason=%s score %d-%d"), W, *Reason, Match.score[0], Match.score[1]);
		}
		else if (E.type == "hit" && E.num("idx", E.num("side")) == MyIdx && !bAuto) { HumanHits++; UE_LOG(LogTemp, Display, TEXT("DINK human hit %d"), HumanHits); }
		// main.js (v2.2): the counters behind the titles, for your own hits / moves (not two players on one machine)
		if (!IsLocal() && E.num("idx", E.num("side")) == MyIdx)
		{
			if (E.type == "hit" && Sim.lastContact)
			{
				const ShotResult& Sh = Sim.lastContact->shot;
				if (!Sh.edge && Sh.sweet >= 0.85 && Sh.qT >= 0.9) Perf++;   // v2.3: sweet-spot hits
				if (Sh.dive) Dives++;
			}
			else if (E.type == "sig") Sigs++;
		}
		if (E.type == "hit" && IsOnline()) UE_LOG(LogTemp, Display, TEXT("DINK online hit idx=%d"), E.num("idx", E.num("side")));
		if (E.type == "netcord") Say(TEXT("NET CORD"), TEXT("still in play"), FLinearColor::White, 1.2);
		else if (E.type == "gameOver")
		{
			Winner = E.num("winner", 0);
			Phase = EDinkPhase::Over; Charge = FCharge(); Charge2 = FCharge();
			if (((!bAuto && !bBot) || FParse::Param(FCommandLine::Get(), TEXT("dinkprog"))) && !IsLocal())   // (local 2 players: no XP / coins, like profileMatchEnd)   // (-dinkprog: a test run fills the results card too; SaveSettings still skips it)
			{
				// profile.js profileMatchEnd (XP) + shop.js coinsForMatch (coins for a win: more for a harder computer)
				const bool bWon = Winner == MySide(); const std::string D = Sim.cfg.diff;
				const int Bonus = D == "medium" ? 20 : D == "hard" ? 40 : D == "easy" ? 0 : 60;
				const int Before = levelOf(Xp).level;
				LastXp = 60 + 5 * FMath::Min(30, Match.score[MySide()]) + (bWon ? 80 : 0) + Bonus;
				Xp += LastXp; Played++; if (bWon) Won++;
				if (bWon && Sim.players.size() > 2) DblWins++;                                  // main.js gameOver
				if (bWon && !IsOnline() && ModeId.IsEmpty() && D == "legend") LegendWins++;      // (Game.mode 'single', a normal match)
				if (ModeId == TEXT("koc")) KocBest = FMath::Max(KocBest, KocBeaten + (bWon ? 1 : 0));
				if (ModeId == TEXT("ranked"))
				{   // ranked.js rankedMatchEnd: ELO / placement / shields / first win of the day, the results card's lines
					bool bOk = false; Json P = Json::parse(TCHAR_TO_UTF8(*RankedJson), &bOk); if (!bOk || !P.isObj()) P = Json::object();
					P.set("xp", Xp);
					Json S = Json::obj({{"prof", P}});
					const RankedEnd R = rankedMatchEnd(S, "1v1", bWon, cpuElo(D), std::nan(""), TCHAR_TO_UTF8(*Today()), double(FDateTime::UtcNow().ToUnixTimestamp()) * 1000.0);
					const double NewXp = S["prof"]["xp"].toNumber(); LastXp += int32(NewXp - Xp); Xp = NewXp;
					RankedJson = UTF8_TO_TCHAR(S["prof"].dump().c_str());
					RankedLines.Reset();
					for (const std::string& Ln : R.lines) RankedLines.Add(PlainText(UTF8_TO_TCHAR(Ln.c_str())));
				}
				LevelUp = levelOf(Xp).level - Before;
				LastCoins = bWon ? (IsOnline() ? 50 : coinWin(D.rfind("surv", 0) == 0 ? "legend" : D)) : 0; Coins += LastCoins;   // COIN_ONLINE 50
				if (ModeId == TEXT("career") && PlayedT >= 0)
				{
					Json Car = Json::obj({{"done", Json::array()}, {"trophies", Json::array()}});
					for (const FString& D2 : CareerDone) Car["done"].push(Json(std::string(TCHAR_TO_UTF8(*D2))));
					for (const FString& T2 : Trophies) Car["trophies"].push(Json(std::string(TCHAR_TO_UTF8(*T2))));
					const Json Out = careerMatchEnd(Car, Json::obj({{"t", PlayedT}, {"i", PlayedI}}), bWon);
					CareerDone.Reset(); Trophies.Reset();
					for (size_t I = 0; I < Car["done"].size(); I++) CareerDone.Add(UTF8_TO_TCHAR(Car["done"][I].toString().c_str()));
					for (size_t I = 0; I < Car["trophies"].size(); I++) Trophies.Add(UTF8_TO_TCHAR(Car["trophies"][I].toString().c_str()));
					CareerMsg = UTF8_TO_TCHAR(Out["msg"].toString().c_str());
					const int32 Next = tourNext(Car, PlayedT);
					bCareerNext = bWon && Next >= 0;
					if (bWon && Next >= 0) CareerI = Next;   // lost: the same match again
				}
				if (ModeId == TEXT("survival")) { if (bWon) { SurvBest = FMath::Max(SurvBest, SurvRound); SurvRound++; } else SurvRound = 1; }
				SaveSettings();
			}
			UE_LOG(LogTemp, Display, TEXT("DINK gameOver winner=%d score %d-%d"), Winner, Match.score[0], Match.score[1]);
		}
	}
	Sim.events.clear();
}

void ADinkMatch::Draw(double Alpha, float Dt)
{
	// main.js render(): draw between the last two ticks; poses are evaluated at that time
	double Tr = Sim.t - TICK + Alpha * TICK;
	Clock.tickStart = Sim.t - TICK; Clock.span = 0;
	if (IsOnline() && MyIdx != 0 && bGuestDrawn) { Tr = GRt; Clock.tickStart = GTickStart; Clock.span = GSpan; }
	if (RepOn()) { Tr = RepT; Clock.tickStart = RepTickStart; Clock.span = RepSpan; }
	const Ball& B0 = Sim.prevBall; const Ball& B1 = Sim.ball;
	const V3 Bp{FMath::Lerp(B0.p.x, B1.p.x, Alpha), FMath::Lerp(B0.p.y, B1.p.y, Alpha), FMath::Lerp(B0.p.z, B1.p.z, Alpha)};
	if (!Athletes.IsEmpty())
	{
		rig::Ctx Ctx; Ctx.state = stateName(Match.state); Ctx.live = Match.state == MState::Rally; Ctx.server = Match.serverIdx;
		if (RepOn()) { Ctx.state = "rally"; Ctx.live = true; }
		for (int I = 0; I < Athletes.Num() && I < (int)Sim.players.size(); I++) Athletes[I]->Pose(Sim.players[I], Tr, Bp, Dt, Ctx);
		if (FX) for (int I = 0; I < 4; I++)   // world.js poseAthlete: Visual.fx[i].update (rank smoke / sparkles)
		{
			if (RankFxOn() && I < Athletes.Num() && I < (int)Sim.players.size() && Looks.IsValidIndex(I) && FDinkCosFX::HasRankFx(Looks[I].PaddleFinish, Looks[I].Headwear))
				RankFxOf(FX->Cos, I, *Athletes[I], Looks[I], Sim.players[I].dims, Dt, 0);
			else FX->Cos.RankHide(I);
		}
	}
	else
	for (int I = 0; I < Sim.players.size() && I < PlayerVis.Num(); I++)
	{
		const Athlete& A = Sim.players[I];
		FPlayerVis& V = PlayerVis[I];
		const V3 B = bodyAt(A, Tr);
		const double H = 1.62 * A.look.height;   // ~ the athlete's height (BODY_S 0.92 x 1.75 m)
		V.Body->SetWorldLocation(U({B.x, B.y + H * 0.42, B.z}));
		V.Body->SetWorldScale3D(FVector(0.4, 0.46, H * 0.84));
		V.Head->SetWorldLocation(U({B.x, B.y + H * 0.92, B.z}));
		V.Head->SetWorldScale3D(FVector(0.24));
		const Frame Fr = paddlePose(A, Tr);
		const FMatrix M = FRotationMatrix::MakeFromXZ(UDir(Fr.n), UDir(Fr.tip));
		const FRotator Rot = M.Rotator();
		V.Face->SetWorldLocationAndRotation(U(Fr.P), Rot);
		V.Face->SetWorldScale3D(FVector(FMath::Max(0.012, A.dims.ht * 2), A.dims.a * 2, A.dims.b * 2));
		const V3 Hc = vsub(Fr.P, vscale(Fr.tip, A.dims.b + A.dims.handle * 0.5));
		V.Handle->SetWorldLocationAndRotation(U(Hc), Rot);
		V.Handle->SetWorldScale3D(FVector(0.025, 0.032, A.dims.handle));
	}
	Clock.tickStart = Sim.t;

	BallMesh->SetWorldLocation(U(Bp));
	BallMesh->SetWorldScale3D(FVector(BallScale) * (FX ? FX->BallSquash() : FVector(1)));   // (fx.js: squashed on a bounce)
	const double Sr = BALL_R * 2.6 / (1 + FMath::Max(0.0, Bp.y) * 0.5);
	Shadow->SetWorldLocation(U({Bp.x, 0.0062, Bp.z}));
	Shadow->SetWorldScale3D(FVector(Sr, Sr, 0.001));

	// the aim rings of the players on this machine (main.js markers[k]): you, and P2 in local 2 players
	for (int32 Slot = 0; Slot < 2; Slot++)
	{
		UStaticMeshComponent* Mk = Slot ? AimMark2.Get() : AimMark.Get();
		const int32 Idx = Slot ? SlotIdx(1) : MyIdx;
		const bool bShowAim = (Slot == 0 || IsLocal()) && Idx < (int32)Sim.players.size() && Phase == EDinkPhase::Playing && !bAuto && !RepOn() &&
			((Match.state == MState::Serve && Match.serverIdx == Idx) || Match.state == MState::Rally || Match.state == MState::Serving);
		if (!Mk) continue;
		Mk->SetVisibility(bShowAim);
		if (!bShowAim) continue;
		const XZ& Am = Sim.inputs[Idx].aim;
		Mk->SetWorldLocation(U({Am.x, 0.0065 + Slot * 0.0005, Am.z}));
		Mk->SetWorldScale3D(FVector(0.34, 0.34, 0.001));
	}

	if (FX) FX->Update(Dt, Bp, Phase == EDinkPhase::Playing);
	if (FX && IntroOn() && Looks.IsValidIndex(IntroIdx()) && IntroIdx() < (int32)Sim.players.size())
	{   // fx.js cosWalkUpdate: the featured player's walkout effect round their feet
		const FDinkLook& L = Looks[IntroIdx()];
		if (!L.WalkFx.IsEmpty()) FX->Cos.Walk(Dt, L.WalkFx, Sim.players[IntroIdx()].pos.x, Sim.players[IntroIdx()].pos.z, FLinearColor::FromSRGBColor(FColor::FromHex(L.Shirt)));
	}

	// the browser's camera director (fx.js directCamera via PickleGame): follows your side, livelier in long rallies,
	// shakes on hard hits, orbits the winner at the end. Local 2 players: a camera per half (split screen singles), or
	// one camera framing P1 + P2 (doubles).
	if (FX) Shake = FMath::Max(Shake, FX->TakeShake());   // (Shockwave / Lightning point wins)
	Shake = shakeDecay(Shake, Dt);
	if (bSplit && Cam2 && CamDir2) { AimCamera(Cam, *CamDir, 0, {0}, true, Dt); AimCamera(Cam2->GetCameraComponent(), *CamDir2, Sim.players.size() > 1 ? Sim.players[1].side : 1, {1}, true, Dt); }
	else AimCamera(Cam, *CamDir, MySide(), IsLocal() && bDoubles ? std::vector<int>{0, 2} : std::vector<int>{MyIdx}, false, Dt);
	if (CloseCam >= 0 && CloseCam < (int)Sim.players.size())   // -dinkclose=<player>: a test close-up from the side
	{
		const V3 P = bodyAt(Sim.players[CloseCam], Tr);
		static const bool bFeet = FParse::Param(FCommandLine::Get(), TEXT("dinkclosefeet"));   // (-dinkclosefeet: the shoes)
		const double Kd = bFeet ? 0.45 : 1.0;
		const V3 E2{P.x + 2.2 * Kd, bFeet ? 0.45 : 1.3, P.z + (Sim.players[CloseCam].side == 0 ? -1.6 : 1.6) * Kd}, T2{P.x, bFeet ? 0.12 : 1.0, P.z};
		Cam->SetWorldLocation(U(E2));
		Cam->SetWorldRotation((U(T2) - U(E2)).Rotation());
	}
	// the cosmetic effects face this camera (split screen: P1's; the particles are billboarded once per frame)
	if (FX && Phase != EDinkPhase::Title) FX->DrawFX(Cam->GetComponentLocation(), Cam->GetComponentRotation());
}

void ADinkMatch::AimCamera(UCameraComponent* C, FDinkCam& D, int32 Side, const std::vector<int>& Idxs, bool bSplitView, float Dt)
{
	CamInput In;
	for (const Athlete& A : Sim.players) { CamPlayer P; P.x = A.pos.x; P.z = A.pos.z; P.alt = A.alt; P.side = A.side; P.facing = A.facing; In.players.push_back(P); }
	In.side = Side; In.idxs = Idxs;
	In.localIdxs = IsLocal() ? (bDoubles ? std::vector<int>{0, 2} : std::vector<int>{0, 1}) : std::vector<int>{MyIdx};
	In.splitScreen = bSplitView;
	In.finale = Phase == EDinkPhase::Over && Winner >= 0 && !RepOn(); In.finaleWinner = FMath::Max(0, Winner);
	In.replay = RepOn(); In.replayT = RepT; In.ball = Sim.ball.p;
	In.intro = IntroOn(); In.introIdx = FMath::Max(0, IntroIdx()); In.introT = IntroT;
	In.rally = Match.state == MState::Rally; In.shots = Match.shots;
	In.shake = Shake;
	const CamShot Sh = directCamera(D.St, In, Dt, [] { return double(FMath::FRand()); });
	C->SetWorldLocation(U(Sh.pos));
	C->SetWorldRotation((U(Sh.look) - U(Sh.pos)).Rotation());
	// three's fov is vertical, Unreal's horizontal. The engine keeps the VERTICAL fov (BaseEngine.ini:
	// AspectRatioAxisConstraint=MaintainYFOV), worked out from this fov and the camera's own aspect (16:9), so the
	// conversion uses that aspect - a half-width split view then shows the same height, cropped at the sides like three.
	const double Aspect = C->AspectRatio > 0 ? C->AspectRatio : 16.0 / 9;
	C->SetFieldOfView(float(FMath::RadiansToDegrees(2 * FMath::Atan(FMath::Tan(FMath::DegreesToRadians(Sh.fov) / 2) * Aspect))));
}

APlayerController* ADinkMatch::SecondPC() const
{
	const APlayerController* First = GetWorld()->GetFirstPlayerController();
	for (FConstPlayerControllerIterator It = GetWorld()->GetPlayerControllerIterator(); It; ++It)
		if (APlayerController* P = It->Get()) if (P != First && P->IsLocalController()) return P;
	return nullptr;
}

// local 2 players: a second local player (UE gives it its own view, HUD and the second gamepad). Singles split the
// screen left / right (Config: TwoPlayerSplitscreenLayout=Vertical); doubles and the results card keep one full view.
void ADinkMatch::LocalView(bool bOn)
{
	UGameViewportClient* VC = GetWorld()->GetGameViewport();
	APlayerController* P2 = SecondPC();
	if (bOn && !P2)
	{
		if (VC) VC->SetForceDisableSplitscreen(true);
		bSplit = false;
		P2 = UGameplayStatics::CreatePlayer(this, 1, true);
		if (!Cam2)
		{
			FActorSpawnParameters SP; SP.Name = TEXT("DinkCamP2");
			Cam2 = GetWorld()->SpawnActor<ACameraActor>(ACameraActor::StaticClass(), FTransform::Identity, SP);
			if (Cam2) Cam2->GetCameraComponent()->SetConstraintAspectRatio(false);
		}
		UE_LOG(LogTemp, Display, TEXT("DINK local player 2 %s"), P2 ? TEXT("joined") : TEXT("failed"));
	}
	if (bOn && P2 && Cam2) P2->SetViewTarget(Cam2);
	if (!bOn && P2)
	{
		UGameplayStatics::RemovePlayer(P2, true);
		bSplit = false;
		if (VC) VC->SetForceDisableSplitscreen(false);
	}
}

// Test bot (-dinkbot): holds Space like a player would - a ~0.75 s hold on its serve (the green zone), a short charge
// when the ball comes within reach. It only presses keys; everything after that is the normal input path.
void ADinkMatch::BotStep()
{
	BotPrev = BotKeys;
	if (Phase != EDinkPhase::Playing || Sim.players.empty()) { BotKeys.Reset(); return; }
	const Athlete& Me = Sim.players[MyIdx]; const pickle::Ball& B = Sim.ball;
	const double Sg = MySide() == 0 ? 1 : -1;
	const bool MyServe = Match.state == MState::Serve && Match.serverIdx == MyIdx;
	const bool Coming = (Match.state == MState::Rally || Match.state == MState::Serving) && B.v.z * Sg > 0 && B.p.z * Sg > -0.5 &&
		FMath::Sqrt(FMath::Square(B.p.x - Me.pos.x) + FMath::Square(B.p.z - Me.pos.z)) < 3.2;
	if (BotKeys.Contains(EKeys::SpaceBar))
	{
		if (RealT - BotHold >= (Charge.bServe ? 0.75 : 0.22)) BotKeys.Remove(EKeys::SpaceBar);
	}
	else if (MyServe || Coming)
	{
		if (!Charge.bOn && Me.swingCd <= 0 && !swingActive(Me.swing, Sim.t)) { BotKeys.Add(EKeys::SpaceBar); BotHold = RealT; }
	}
}

// the test bot for P2 in local 2 players (-dinkbot): the same, on P2's Enter key
void ADinkMatch::BotStep2()
{
	if (Phase != EDinkPhase::Playing || !IsLocal() || SlotIdx(1) >= (int32)Sim.players.size()) return;
	const int32 Idx = SlotIdx(1);
	const Athlete& Pl = Sim.players[Idx]; const pickle::Ball& B = Sim.ball;
	const double Sg = Pl.side == 0 ? 1 : -1;
	const bool Serve = Match.state == MState::Serve && Match.serverIdx == Idx;
	const bool Coming = (Match.state == MState::Rally || Match.state == MState::Serving) && B.v.z * Sg > 0 && B.p.z * Sg > -0.5 &&
		FMath::Sqrt(FMath::Square(B.p.x - Pl.pos.x) + FMath::Square(B.p.z - Pl.pos.z)) < 3.2;
	if (BotKeys.Contains(EKeys::Enter)) { if (RealT - BotHold2 >= (Charge2.bServe ? 0.75 : 0.22)) BotKeys.Remove(EKeys::Enter); }
	else if (Serve || Coming) { if (!Charge2.bOn && Pl.swingCd <= 0 && !swingActive(Pl.swing, Sim.t)) { BotKeys.Add(EKeys::Enter); BotHold2 = RealT; } }
}

void ADinkMatch::Tick(float Dt)
{
	Super::Tick(Dt);
	RealT += Dt;
	if (bBot) { BotStep(); BotStep2(); }
	if (Screen != PrevScreen || Phase != EDinkPhase::Title)   // try-on ends on leaving the screen (menu.js tryOn)
	{
		if (Screen != PrevScreen) { ShopSel.Empty(); ShopConfirmUntil = -1; }
		PrevScreen = Screen;
		if (bTrying) { bTrying = false; RebuildPreview(); }
	}
	{   // local 2 players: split the screen while a singles match is played (one full view for the results / a replay)
		APlayerController* P2 = SecondPC();
		const bool bWant = IsLocal() && !bDoubles && Phase == EDinkPhase::Playing && !RepOn() && P2 != nullptr;
		if (bWant != bSplit) { bSplit = bWant; if (UGameViewportClient* VC = GetWorld()->GetGameViewport()) VC->SetForceDisableSplitscreen(!bSplit); }
		if (P2 && Cam2 && P2->GetViewTarget() != Cam2) P2->SetViewTarget(Cam2);
	}
	ApplyQuality();
	ApplyGraphics();
	PerfStep(Dt);
	// the lobby draws no 3D world (the HUD covers the screen with the backdrop; the stage capture films the athlete)
	if (UGameViewportClient* VC = GetWorld()->GetGameViewport()) VC->bDisableWorldRendering = Phase == EDinkPhase::Title && !bAuto && !bBot;
	if (TestPick >= 0 && RealT > 3) { TitleAction(TestPick); TestPick = -1; }
	if (TestPicks.Num() > 0 && RealT > 3 + TestPickN) { const int32 A = TestPicks[0]; TestPicks.RemoveAt(0); TestPickN++; TitleAction(A); }
	// What's new: once per new version, on the lobby's home screen (main.js whatsNewMaybe, 0.6 s after it shows); never in
	// test runs (they open screens / start matches themselves)
	if (!bNewsChecked && Phase == EDinkPhase::Title && Screen == EDinkScreen::Home && RealT > 0.6)
	{
		bNewsChecked = true;
		const bool bTest = FString(FCommandLine::Get()).Contains(TEXT("-dink"));
		if ((SeenVersion != Version() && !bTest) || FParse::Param(FCommandLine::Get(), TEXT("dinknews"))) NewsOpen();   // (-dinknews: tests)
	}
	if (Phase != EDinkPhase::Title) bNewsOpen = false;
	UpdateStage(Dt);
	if (Pics && Phase == EDinkPhase::Title) Pics->Pump(RealT);   // (one item picture a frame, only what the Shop asks for)
	if (Phase != EDinkPhase::Playing && IntroOn()) IntroEnd();
	IntroStep(Dt);
	ReadInput(GetWorld()->GetFirstPlayerController());

	double Alpha = 1;
	if (Phase == EDinkPhase::Playing && Match.state != MState::Over && !RepOn())
	{
		Acc += FMath::Min(Dt, 0.1f) * SpeedMul;
		int N = 0;
		const bool bHostNet = IsOnline() && MyIdx == 0 && Net;
		if (bHostNet && !bPeerReady && RealT < PeerReadyBy) Acc = 0;   // main.js peersWaiting: the match waits for your friend to load
		if (IsOnline() && MyIdx != 0) Acc = 0;   // the guest doesn't run the match: guestFrame below
		if (IntroOn()) Acc = 0;   // main.js: the match waits for the walkout intro
		while (Acc >= TICK && N < 15)
		{
			simTick(); Acc -= TICK; N++;
			if (bHostNet && ++HostTickN % 4 == 0) NetSend(snapshotObj(1));   // netEvery: 30 Hz on the match server
		}
		if (N == 15) Acc = 0;   // way behind: drop time rather than spiral
		Alpha = Acc / TICK;
	}
	NetPoll();
	if (IsOnline() && MyIdx != 0 && Phase == EDinkPhase::Playing && Link)
	{   // main.js guestFrame: everybody from the host's snapshots, your own player predicted from your inputs
		const GuestFrame F = guestFrame(*Link, FPlatformTime::Seconds() * 1000.0, Dt, false, GAcc, GTicks);
		for (const Json& Mg : F.send) NetSend(Mg);
		if (F.drawn) { bGuestDrawn = true; GRt = F.rt; GTickStart = F.tickStart; GSpan = F.span; }
	}
	if (IsOnline() && MyIdx == 0 && Net && !Sim.events.empty())
	{   // netHostEvents: what the guest needs of this frame's events
		std::vector<Json> Ev; for (const Event& E : Sim.events) Ev.push_back(eventJson(E));
		const Json Out = evFilter(Ev);
		if (Out.size()) NetSend(Json::obj({{"k", "ev"}, {"ev", Out}}));
	}
	if (!bMapStyled && MapLevel && MapLevel->IsLevelVisible()) StyleMap();
	if (bMapStyled && MapLevel && MapLevel->IsLevelVisible() && LastCourtS != COURT_S) ApplyCourtScale();   // Mini: shrink / restore the court
	HandleEvents();
	TutFrame(Dt);
	if (Rep && !RepOn() && Phase == EDinkPhase::Playing && !IsOnline() && !IsTut()) Rep->tick("single", nullptr, 1, RepNames());   // replayTick
	if (ReplayTestAt < 0) { double At = 0; ReplayTestAt = FParse::Value(FCommandLine::Get(), TEXT("dinkreplayat="), At) ? At : 0; }
	if (ReplayTestAt > 0 && RealT >= ReplayTestAt) { ReplayTestAt = 0; TitleAction(DinkAct::Replay); }   // test switch: -dinkreplayat=<s>
	if (RepOn())
	{   // replayFrame: Sim shows the replay; the live match is put back when it closes
		RepT = Rep->frame(FMath::Min(Dt, 0.1f)); RepTickStart = Clock.tickStart; RepSpan = Clock.span;
		Sim.prevBall = Sim.ball; Alpha = 1;
	}
	WxStep(Dt);
	Draw(Alpha, Dt);

	// tests: -dinkshot=<file> [-dinkshotat=<s>] [-dinkquit=<s>]
	if (!ShotPath.IsEmpty() && !bShotDone && RealT >= ShotAt) { FScreenshotRequest::RequestScreenshot(ShotPath, true, false); bShotDone = true; }
	if (QuitAt > 0 && RealT >= QuitAt) { QuitAt = -1; FGenericPlatformMisc::RequestExit(false); }
}

// ---- Shop (src/ui/shop.js): the app sells what it can draw so far; prices, deals and buying are PickleGame's shop.h
void ADinkMatch::ApplyBallLook()
{
	UStaticMesh* BM = BallMesh ? BallMesh->GetStaticMesh() : nullptr;
	if (BM && BM->GetName() == TEXT("ball")) BallMesh->SetMaterial(0, BallMaterial(this, BM, MyLook.BallColor, MyLook.BallSkin));
}

bool ADinkMatch::Owns(int32 F, const FString& V) const
{
	if (F == DinkCust::Title)   // profile.js titleOpen (the DEV title isn't in the app's list)
		return titleOpen(TCHAR_TO_UTF8(*V), Json::parse(TCHAR_TO_UTF8(*ProfJsonText())), Json::parse(TCHAR_TO_UTF8(*CareerJsonText())), false);
	{   // menu.js Top / Face colour: a career reward once its trophy is won; a pack colour from its level
		const FString Tour = DinkCust::RewardTour(F, V); const int32 Lv = DinkCust::PackLevel(F, V);
		if (!Tour.IsEmpty() && Trophies.Contains(Tour)) return true;
		if (Lv > 0) return levelOf(Xp).level >= Lv;
		if (!Tour.IsEmpty()) return false;
	}
	if (F == DinkCust::PaddleFinish) return DinkCust::FinishRank(V) <= PeakRank();       // ranking.js rankPaddleOpen
	if (F == DinkCust::Headwear && V == TEXT("crown")) return WasKing();                 // menu.js: S.prof.wasKing
	if (F == DinkCust::PaddlePattern && DinkCust::PatternLevel(V) > 0) return levelOf(Xp).level >= DinkCust::PatternLevel(V);   // menu.js: lv >= need
	const FString Id = DinkCust::ItemId(F, V); return DinkCust::IsFree(Id) || Items.Contains(Id);
}

FString ADinkMatch::LockReason(int32 F, const FString& V) const
{
	static const TCHAR* Rank[] = {TEXT("Bronze"), TEXT("Silver"), TEXT("Gold"), TEXT("Platinum"), TEXT("Diamond"), TEXT("Ruby"), TEXT("Champion")};
	if (F == DinkCust::PaddleFinish) return FString::Printf(TEXT("reach %s in ranked to unlock it"), Rank[FMath::Clamp(DinkCust::FinishRank(V), 0, 6)]);
	if (F == DinkCust::PaddlePattern && DinkCust::PatternLevel(V) > 0) return FString::Printf(TEXT("reach level %d to unlock it"), DinkCust::PatternLevel(V));
	if (F == DinkCust::Headwear && V == TEXT("crown")) return TEXT("become the Pickle King in ranked to unlock it");
	if (F == DinkCust::Title)
		for (const pickle::Title& T : TITLES) if (V == UTF8_TO_TCHAR(T.id)) return FString(UTF8_TO_TCHAR(T.need)).ToLower() + TEXT(" to earn it");
	if (const int32 Lv = DinkCust::PackLevel(F, V))
		for (const ColorPack& P : COLOR_PACKS) if (P.level == Lv) return FString::Printf(TEXT("%s pack: reach level %d to unlock it"), UTF8_TO_TCHAR(P.name), Lv);
	if (!DinkCust::RewardTour(F, V).IsEmpty()) return TEXT("win its career tour to unlock it");
	return TEXT("get it from the Shop or ranked packs");
}

bool ADinkMatch::CustHidden(int32 F, const FString& V) const
{
	const FString Tour = DinkCust::RewardTour(F, V);
	return !Tour.IsEmpty() && DinkCust::PackLevel(F, V) == 0 && !Trophies.Contains(Tour);
}

FString ADinkMatch::ProfJsonText() const
{
	bool bOk = false; Json P = Json::parse(TCHAR_TO_UTF8(*RankedJson), &bOk); if (!bOk || !P.isObj()) P = Json::object();
	P.set("xp", Xp); P.set("played", Played); P.set("won", Won);
	P.set("perf", Perf); P.set("dives", Dives); P.set("sigs", Sigs); P.set("dblWins", DblWins); P.set("legendWins", LegendWins);
	return UTF8_TO_TCHAR(P.dump().c_str());
}

FString ADinkMatch::CareerJsonText() const
{
	Json Done = Json::array(), Tr = Json::array();
	for (const FString& D : CareerDone) Done.push(Json(std::string(TCHAR_TO_UTF8(*D))));
	for (const FString& T : Trophies) Tr.push(Json(std::string(TCHAR_TO_UTF8(*T))));
	return UTF8_TO_TCHAR(Json::obj({{"done", Done}, {"trophies", Tr}}).dump().c_str());
}

bool ADinkMatch::WasKing() const
{
	bool bOk = false; const Json P = Json::parse(TCHAR_TO_UTF8(*RankedJson), &bOk);
	return bOk && P.isObj() && P["wasKing"].truthy();
}

int32 ADinkMatch::PeakRank() const
{
	bool bOk = false; const Json P = Json::parse(TCHAR_TO_UTF8(*RankedJson), &bOk);
	return bOk && P.isObj() ? P["peakRank"].toInt32() : 0;
}

bool ADinkMatch::ShopShows(const FString& Id)
{
	int32 F; FString V; return ItemField(Id, F, V);
}

bool ADinkMatch::ItemField(const FString& Id, int32& F, FString& V)
{
	FString Kind;
	if (!Id.Split(TEXT(":"), &Kind, &V)) return false;
	F = Kind == TEXT("hair") ? DinkCust::Hair : Kind == TEXT("head") ? DinkCust::Headwear : Kind == TEXT("glasses") ? DinkCust::Glasses
		: Kind == TEXT("neck") ? DinkCust::Chain : Kind == TEXT("ears") ? DinkCust::Ears : Kind == TEXT("watch") ? DinkCust::Watch
		: Kind == TEXT("trail") ? DinkCust::BallTrail : Kind == TEXT("winfx") ? DinkCust::WinFx : Kind == TEXT("walkfx") ? DinkCust::WalkFx
		: Kind == TEXT("aura") ? DinkCust::Aura : Kind == TEXT("paddle") ? DinkCust::PaddlePattern : Kind == TEXT("ball") ? DinkCust::BallSkin
		: Kind == TEXT("design") ? DinkCust::TopDesign : Kind == TEXT("bdesign") ? DinkCust::BottomDesign
		: Kind == TEXT("shoes") ? DinkCust::ShoeModel : Kind == TEXT("finish") ? DinkCust::ShoeFinish : -1;
	return F >= 0 && DinkCust::Values(F).Contains(V);
}

const TArray<FString>& ADinkMatch::ShopDeals()
{
	const FString Day = Today();
	if (DealsDay != Day)
	{
		// shop.js dailyDeals over the items the app sells: the rest count as "owned" so they're never picked
		Json Own = Json::object();
		for (const PackItem& It : packItems())
		{
			const FString Id = UTF8_TO_TCHAR(It.id);
			if (!ShopShows(Id) || Items.Contains(Id)) Own.set(It.id, true);
		}
		const Json D = dailyDeals(TCHAR_TO_UTF8(*Day), Own);
		DealIds.Reset();
		for (size_t I = 0; I < D.size(); I++) DealIds.Add(UTF8_TO_TCHAR(D[I].s().c_str()));
		DealsDay = Day;
		SaveSettings();
	}
	return DealIds;
}

void ADinkMatch::ShopSelect(const FString& Id)
{
	ShopSel = Id; ShopConfirmUntil = -1;
	int32 F; FString V;
	const bool Try = !Id.IsEmpty() && ItemField(Id, F, V) && !ItemEquipped(Id);
	if (Try) { bTrying = true; TryF = F; TryV = V; RebuildPreview(); }   // try it on (nothing is saved)
	else if (bTrying) { bTrying = false; RebuildPreview(); }
}

void ADinkMatch::ShopBuyPress()
{
	int32 F; FString V;
	if (ShopSel.IsEmpty() || !ItemField(ShopSel, F, V)) return;
	const PackItem* It = packItem(TCHAR_TO_UTF8(*ShopSel));
	const FString Name = It ? UTF8_TO_TCHAR(It->name) : ShopSel;
	if (OwnsItem(ShopSel))
	{
		if (ItemEquipped(ShopSel)) return;
		bTrying = false; DinkCust::Set(MyLook, F, V); RebuildPreview(); SaveSettings();
		Toast(Name + TEXT(" equipped"));
		return;
	}
	// shop.js buyItem on a prof made of the app's own numbers (today's deals = the app's)
	Json Items0 = Json::object(); for (const FString& X : Items) Items0.set(TCHAR_TO_UTF8(*X), true);
	Json Deals = Json::array(); for (const FString& X : ShopDeals()) Deals.push(Json(std::string(TCHAR_TO_UTF8(*X))));
	const Json Pr = shopPrice(TCHAR_TO_UTF8(*ShopSel), Deals);
	if (Pr.isNull()) return;
	if (Coins < Pr["price"].d()) { Toast(FString::Printf(TEXT("Not enough coins: %d more needed. Win matches or claim the daily coins."), int32(Pr["price"].d()) - Coins), 4); return; }
	if (RealT >= ShopConfirmUntil) { ShopConfirmUntil = RealT + 3; return; }   // Buy -> Confirm within 3 s
	ShopConfirmUntil = -1;
	Json Prof = Json::obj({{"coins", Coins}, {"items", Items0}, {"dealsDay", std::string(TCHAR_TO_UTF8(*Today()))}, {"dealIds", Deals}, {"bought", Bought}});
	const Json R = buyItem(Prof, TCHAR_TO_UTF8(*ShopSel), TCHAR_TO_UTF8(*Today()));
	if (!R["ok"].truthy()) { Toast(TEXT("Couldn't buy it")); return; }
	Coins = Prof["coins"].toInt32(); Bought = Prof["bought"].toInt32(); Items.Add(ShopSel);
	SaveSettings();
	Toast(FString::Printf(TEXT("Bought %s for %d coins: it's in Customize too"), *Name, int32(R["price"].d())), 4);
}

FString ADinkMatch::Today() { return FDateTime::Now().ToString(TEXT("%Y-%m-%d")); }

// the map's own lighting, kept so a match's weather can be laid over it (StyleMap calls this, then ApplyWeather)
void ADinkMatch::CaptureWxBase()
{
	if (!Sun || !SkyLight || !Fog) return;
	WxBase.SunI = Sun->Intensity; WxBase.SunC = Sun->LightColor; WxBase.SkyI = SkyLight->Intensity;
	WxBase.bFog = Fog->IsVisible(); WxBase.FogDensity = Fog->FogDensity; WxBase.FogStart = Fog->StartDistance;
	WxBase.FogC = Fog->FogInscatteringLuminance; WxBase.bOk = true;
	WxBase.DomeI = 1;
	if (SkyDome) if (UMaterialInstanceDynamic* MI = Cast<UMaterialInstanceDynamic>(SkyDome->GetMaterial(0))) MI->GetScalarParameterValue(FName(TEXT("Intensity")), WxBase.DomeI);
}

// weather.js weatherApply: light / sky / fog moods on top of the map, rain streaks + hiss, night floodlights
void ADinkMatch::ApplyWeather()
{
	// rain (weatherRain): 1800 streaks (700 on Low) in a box round the court, one instanced mesh
	const bool bRain = WxId == TEXT("rain");
	if (bRain && !Rain)
	{
		Rain = NewObject<UInstancedStaticMeshComponent>(this);
		Rain->SetStaticMesh(MCube);
		Rain->SetMobility(EComponentMobility::Movable);
		Rain->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Rain->SetCastShadow(false);
		Rain->RegisterComponent();
		Rain->AttachToComponent(Root, FAttachmentTransformRules::KeepWorldTransform);
		AddInstanceComponent(Rain);
		UMaterialInterface* Glow = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_Glow.M_Glow"));
		UMaterialInstanceDynamic* MI = UMaterialInstanceDynamic::Create(Glow ? Glow : BaseMat.Get(), this);
		MI->SetVectorParameterValue(TEXT("Color"), Hex(0xcfd8e6));
		MI->SetScalarParameterValue(TEXT("Glow"), 1.2f);
		Rain->SetMaterial(0, MI);
	}
	if (Rain) Rain->SetVisibility(bRain);
	if (bRain)
	{
		const int32 N = Graphics == 2 ? 700 : 1800;
		if (Drops.Num() != N)
		{
			Drops.SetNum(N); Rain->ClearInstances();
			for (FDrop& D : Drops) { D = {(FMath::FRand() - 0.5) * 34, FMath::FRand() * 16.0, (FMath::FRand() - 0.5) * 40, 11 + FMath::FRand() * 4.0}; Rain->AddInstance(FTransform::Identity, true); }
		}
	}
	// the rain hiss (weatherHiss): 2 s of pink-ish noise, low-passed at 3.2 kHz, looped
	const float SndK = SoundLevel == 0 ? 1.f : SoundLevel == 1 ? 0.5f : 0.f;
	if (bRain && !Hiss && SndK > 0)
	{
		const int32 Rate = 44100, Len = Rate * 2;
		TArray<uint8> Pcm; Pcm.SetNumUninitialized(Len * 2);
		int16* D = reinterpret_cast<int16*>(Pcm.GetData());
		float B0 = 0, B1 = 0, B2 = 0, Lp = 0; const float A = 1 - FMath::Exp(-2 * UE_PI * 3200 / Rate);
		for (int32 I = 0; I < Len; I++)
		{
			const float W = FMath::FRand() * 2 - 1;
			B0 = 0.997f * B0 + W * 0.029f; B1 = 0.985f * B1 + W * 0.032f; B2 = 0.95f * B2 + W * 0.048f;
			Lp += A * ((B0 + B1 + B2 + W * 0.05f) * 0.5f - Lp);
			D[I] = int16(FMath::Clamp(Lp * 32767.f * 0.9f, -32767.f, 32767.f));
		}
		USoundWaveProcedural* Wv = NewObject<USoundWaveProcedural>(this);
		Wv->SetSampleRate(Rate); Wv->NumChannels = 1; Wv->Duration = INDEFINITELY_LOOPING_DURATION; Wv->bLooping = true;
		Wv->OnSoundWaveProceduralUnderflow = FOnSoundWaveProceduralUnderflow::CreateLambda([Pcm](USoundWaveProcedural* W2, int32) { W2->QueueAudio(Pcm.GetData(), Pcm.Num()); });
		Wv->QueueAudio(Pcm.GetData(), Pcm.Num());
		Hiss = UGameplayStatics::SpawnSound2D(this, Wv, 0.8f * 0.7f * 0.32f * SndK, 1.f, 0.f, nullptr, false, false);   // volMaster x volAmb x the hiss
		if (Hiss) Hiss->FadeIn(1.5f, 1.f);
	}
	else if (!bRain && Hiss) { Hiss->FadeOut(1.2f, 0.f); Hiss = nullptr; }
	if (!WxBase.bOk || !Sun || !SkyLight || !Fog) return;
	// night: floodlights on the four corners aimed at the court (two cast shadows on High), bright enough to light the
	// court about like the day's sun
	const bool bNight = WxId == TEXT("night");
	if (bNight && Floods.IsEmpty())
		for (int32 I = 0; I < 4; I++)
		{
			USpotLightComponent* L = NewObject<USpotLightComponent>(this);
			L->SetMobility(EComponentMobility::Movable);
			L->RegisterComponent();
			L->AttachToComponent(Root, FAttachmentTransformRules::KeepWorldTransform);
			AddInstanceComponent(L);
			Floods.Add(L);
		}
	for (int32 I = 0; I < Floods.Num(); I++)
	{
		USpotLightComponent* L = Floods[I];
		const double Sx = I % 2 ? 1 : -1, Sz = I < 2 ? -1 : 1;
		const V3 P{Sx * (HW + 6), 13, Sz * (HL + 5)}, T{Sx * 0.6, 0, Sz * 1.2};
		L->SetWorldLocation(U(P)); L->SetWorldRotation((U(T) - U(P)).Rotation());
		L->SetIntensityUnits(ELightUnits::Candelas); L->SetIntensity(WxBase.SunI * 0.3f * 350.f);   // ~0.3 of the sun's lux at ~18.7 m
		L->SetLightColor(FLinearColor(1.f, 0.95f, 0.87f));
		L->SetInnerConeAngle(16.f); L->SetOuterConeAngle(35.5f); L->SetAttenuationRadius(6000.f);
		L->SetCastShadows(I < 2 && Graphics == 0);
		L->SetVisibility(bNight);
	}
	float SunK = 1, SkyK = 1; FLinearColor SunC = WxBase.SunC;
	bool bFog = WxBase.bFog; float Dens = WxBase.FogDensity, Start = WxBase.FogStart; FLinearColor FogC = WxBase.FogC;
	if (WxId == TEXT("dusk")) { SunK = 0.6f; SkyK = 0.55f; SunC = FLinearColor(1.f, 0.55f, 0.3f); }
	else if (WxId == TEXT("night")) { SunK = 0.15f; SkyK = 0.3f; SunC = FLinearColor(0.6f, 0.7f, 1.f); bFog = true; Dens = 0.012f; Start = 3500.f; FogC = Hex(0x070b18); }
	else if (WxId == TEXT("fog")) { SunK = 0.5f; SkyK = 0.8f; bFog = true; Dens = 0.035f; Start = 800.f; FogC = FLinearColor(0.55f, 0.58f, 0.62f); }
	else if (WxId == TEXT("rain")) { SunK = 0.3f; SkyK = 0.6f; bFog = true; Dens = 0.02f; Start = 1500.f; FogC = FLinearColor(0.35f, 0.38f, 0.42f); }
	Sun->SetIntensity(WxBase.SunI * SunK); Sun->SetLightColor(SunC);
	SkyLight->SetIntensity(WxBase.SkyI * SkyK);
	Fog->SetVisibility(bFog); Fog->SetFogDensity(Dens); Fog->SetStartDistance(Start); Fog->SetFogInscatteringColor(FogC);
	// the photo sky (weather.js scene.background / backgroundIntensity): near black at night, dimmer at dusk and in rain
	const float DomeK = WxId == TEXT("night") ? 0.04f : WxId == TEXT("rain") ? 0.45f : WxId == TEXT("dusk") ? 0.6f : WxId == TEXT("fog") ? 0.8f : 1.f;
	if (SkyDome) if (UMaterialInstanceDynamic* MI = Cast<UMaterialInstanceDynamic>(SkyDome->GetMaterial(0))) MI->SetScalarParameterValue(TEXT("Intensity"), WxBase.DomeI * DomeK);
	SkyLight->RecaptureSky();
	UE_LOG(LogTemp, Display, TEXT("DINK weather %s sun %.2f sky %.2f floods %d"), *WxId, Sun->Intensity, SkyLight->Intensity, Floods.Num());
}

// Career -> a tour card: its first match not won yet (a finished tour replays its final)
void ADinkMatch::CareerGo(int32 T)
{
	Json Car = Json::obj({{"done", Json::array()}, {"trophies", Json::array()}});
	for (const FString& D : CareerDone) Car["done"].push(Json(std::string(TCHAR_TO_UTF8(*D))));
	if (T < 0 || T >= int32(TOURS.size()) || !tourOpen(Car, T)) { Toast(TEXT("Win the tour before it to unlock this one")); return; }
	const int32 Next = tourNext(Car, T);
	if (!ModeSetsFormat()) bPrevDoubles = bDoubles;
	ModeId = TEXT("career"); CareerT = T; CareerI = Next >= 0 ? Next : int32(TOURS[T].matches.size()) - 1; CareerMsg.Empty();
	SaveSettings(); StartMatch();
}

// ---------------------------------------------------------------------------------------------------------------------
// Online with a friend code (src/net.js + main.js): the browser game's match server passes the messages between the two
// players of room 'c' + CODE, so the website and this app can play each other. The host runs the match (player 0) and
// sends snapshots + events; the guest (player 1) draws them and sends its inputs / swings. Same messages as net.js.
namespace
{
// a browser-shaped event (main.js: the host's 'ev' message) -> the Event the HUD / effects read
Event EventFromJson(const Json& J)
{
	Event E; E.type = J["type"].toString();
	if (E.type == "ball")
	{   // {type:'ball', e:{type:bounce|net|tape|wall, f, x, y|z, impact}}
		const Json& B = J["e"]; const std::string K = B["type"].toString();
		E.n["kind"] = K == "bounce" ? 0 : K == "net" ? 1 : K == "tape" ? 2 : 3;
		for (const char* Key : {"f", "x", "y", "z", "impact"}) if (B[Key].isNum()) E.n[Key] = B[Key].d();
		return E;
	}
	for (const std::string& K : J.keys())
	{
		const Json& V = J[K];
		if (K == "type") continue;
		if (V.isNum()) E.n[K] = V.d();
		else if (V.isBool()) E.n[K] = V.b() ? 1 : 0;
		else if (V.isStr()) E.s[K] = V.s();
	}
	if (E.type == "hit")
	{   // the shot's info, flattened (power for the camera shake, the stroke)
		const Json& I = J["info"];
		if (I["power"].isNum()) E.n["power"] = I["power"].d();
		if (I["type"].isStr()) E.s["stroke"] = I["type"].s();
		if (I["sig"].isStr()) E.s["sig"] = I["sig"].s();
	}
	return E;
}

// a look from the website may use styles the app doesn't have yet: those parts fall back to the app's own
FDinkLook SafeLook(const Json& J)
{
	FDinkLook L = FDinkLook::FromJson(FDinkJsonRef{J});
	const FDinkLook D = FDinkLook::Computer();
	for (int32 F = 0; F < DinkCust::NumFields; F++)
	{
		const FString V = DinkCust::Get(L, F);
		if (F == DinkCust::Height || F == DinkCust::Signature) continue;
		if (DinkCust::IsColor(F)) { if (!(V.StartsWith(TEXT("#")) && V.Len() == 7)) DinkCust::Set(L, F, DinkCust::Get(D, F)); }
		else if (!DinkCust::Values(F).Contains(V)) DinkCust::Set(L, F, DinkCust::Get(D, F));
	}
	L.Height = FMath::Clamp(L.Height, 0.85, 1.15);
	return L;
}
}

void ADinkMatch::NetSend(const Json& M) { if (Net) Net->Send(UTF8_TO_TCHAR(M.dump().c_str())); }

void ADinkMatch::NetHost()
{
	NetStop(TEXT(""));
	Net = MakeShared<FDinkNet>();
	NetRole = TEXT("host"); NetCode = FDinkNet::NewCode();
	Net->Connect(TEXT("c") + NetCode);
	NetRejoinAt = RealT + 3;
	NetStatus = TEXT("Waiting for your friend - give them this code");
}

void ADinkMatch::NetJoin()
{
	const FString Code = FDinkNet::CleanCode(JoinText);
	if (Code.Len() != 6) { NetStatus = TEXT("Type the 6-character code your friend sees"); return; }
	NetStop(TEXT(""));
	Net = MakeShared<FDinkNet>();
	NetRole = TEXT("guest"); NetCode = Code;
	Net->Connect(TEXT("c") + Code);
	NetRejoinAt = RealT + 10;   // (the guest's deadline to find the host)
	NetStatus = TEXT("Looking for ") + Code + TEXT("...");
}

void ADinkMatch::NetStop(const FString& Why)
{
	const bool bWasOnline = IsOnline();
	if (Net) UE_LOG(LogTemp, Display, TEXT("DINK net stop (%s): %s"), *NetRole, Why.IsEmpty() ? TEXT("left") : *Why);
	if (Net) Net->Close();
	Net.Reset(); Link.Reset();
	bNetOpen = false; bPeerReady = false; bGuestDrawn = false; NetRole.Empty();
	if (!Why.IsEmpty()) NetStatus = Why; else NetStatus.Empty();
	if (bWasOnline)
	{   // back to the Multiplayer screen, your own settings back
		ModeId.Empty(); MyIdx = 0; bDoubles = bPrevDoubles;
		WxId = TEXT("clear"); ApplyWeather();
		SetupPlayers(); Cfg C; C.diff = TCHAR_TO_UTF8(DIFF_IDS[DiffIndex]);
		simInit(C, SimLooks(), std::vector<std::string>(Looks.Num(), "ai"));
		Phase = EDinkPhase::Title; Screen = EDinkScreen::Multi; Charge = FCharge();
		if (!Why.IsEmpty()) Toast(Why, 4);
	}
}

void ADinkMatch::NetPoll()
{
	if (!Net) return;
	TArray<FString> In;
	const bool bAlive = Net->Poll(In);
	const double Now = FPlatformTime::Seconds();
	if (Net->IsOpen() && !bNetOpen)
	{   // both of us are in the room: say hello (net.js netWire)
		bNetOpen = true; NetPingAt = RealT;
		UE_LOG(LogTemp, Display, TEXT("DINK net open (%s, code %s)"), *NetRole, *NetCode);
		NetSend(Json::obj({{"k", "hello"}, {"look", LookToJson(MyLook)}, {"v", "unreal"}, {"name", "Unreal player"}, {"elo", 500}}));
		NetStatus = NetRole == TEXT("host") ? TEXT("Connected - starting the match") : TEXT("Connected - waiting for the host to start");
	}
	for (const FString& S : In)
	{
		bool bOk = false;
		const Json M = Json::parse(TCHAR_TO_UTF8(*S), &bOk);
		if (bOk && M.isObj()) NetOnMsg(M);
		if (!Net) return;   // (a message ended it)
	}
	if (bNetOpen && (!Net->IsOpen() || !bAlive)) { NetStop(TEXT("Your friend left the match")); return; }
	if (!bNetOpen)
	{
		if (NetRole == TEXT("host") && !bAlive && RealT >= NetRejoinAt)
		{   // the server closes a room after 90 s alone: wait in it again (netServerHost)
			Net->Connect(TEXT("c") + NetCode); NetRejoinAt = RealT + 3;
		}
		else if (NetRole == TEXT("guest") && (RealT >= NetRejoinAt || !bAlive))
		{
			const FString P = Net->Problem;
			UE_LOG(LogTemp, Display, TEXT("DINK net: no partner (socket %s, problem '%s')"), Net->IsConnected() ? TEXT("connected") : TEXT("not connected"), *P);
			NetStop(P.StartsWith(TEXT("Can't")) ? P : TEXT("No game with that code - check it, and that your friend is still hosting"));
			Screen = EDinkScreen::Multi;
		}
		return;
	}
	if (RealT >= NetPingAt) { NetPingAt = RealT + 1; NetSend(Json::obj({{"k", "ping"}, {"c", Now * 1000.0}})); }
	// silence: 10 s in a match; while one of us loads the match (the page / app freezes) up to 60 s (net.js)
	const bool bLoading = NetRole == TEXT("host") ? (!IsOnline() || !bPeerReady) : !Link.IsValid();
	if (Now - Net->LastMsg > (bLoading ? 60 : 10)) NetStop(TEXT("Lost the connection to your friend"));
}

void ADinkMatch::NetOnMsg(const Json& M)
{
	const std::string K = M["k"].toString();
	const bool bHost = NetRole == TEXT("host");
	const double NowMs = FPlatformTime::Seconds() * 1000.0;
	if (K == "ping") NetSend(Json::obj({{"k", "pong"}, {"c", M["c"]}, {"t", Sim.t}}));
	else if (K == "pong") { if (Link && M["c"].isNum()) Link->rtt = Link->rtt * 0.7 + (NowMs - M["c"].d()) / 1000.0 * 0.3; }
	else if (K == "hello")
	{
		PeerLook = SafeLook(M["look"]);
		PeerName = M["name"].isStr() && !M["name"].s().empty() ? FString(UTF8_TO_TCHAR(M["name"].s().c_str())).Left(20) : FString(TEXT("Friend"));
		if (bHost) HostStartOnline();
	}
	else if (K == "start" && !bHost) { UE_LOG(LogTemp, Display, TEXT("DINK net start: map %hs, %hs"), M["cfg"]["map"].toString().c_str(), M["cfg"]["diff"].toString().c_str()); GuestStart(M); }
	else if (K == "st" && !bHost && Link) guestSnapshot(*Link, M, NowMs);
	else if (K == "ev" && !bHost && M["ev"].isArr()) { for (const Json& E : M["ev"].elems()) if (E.isObj()) Sim.events.push_back(EventFromJson(E)); }
	else if (bHost && IsOnline() && (K == "in" || K == "sw" || K == "arm" || K == "emote")) hostInput(M, 1, !bPeerReady && RealT < PeerReadyBy);
	else if (bHost && K == "rematch" && IsOnline() && Phase == EDinkPhase::Over) StartMatch();
	else if (bHost && K == "ready") { bPeerReady = true; UE_LOG(LogTemp, Display, TEXT("DINK net: friend ready")); }
}

void ADinkMatch::HostStartOnline()
{
	if (!ModeSetsFormat()) bPrevDoubles = bDoubles;
	ModeId = TEXT("online"); MyIdx = 0; bDoubles = false;
	StartMatch();
}

void ADinkMatch::GuestStart(const Json& M)
{
	const Json& Cf = M["cfg"];
	if (!ModeSetsFormat()) bPrevDoubles = bDoubles;
	ModeId = TEXT("online"); MyIdx = 1; bDoubles = false;
	PeerLook = SafeLook(M["look"]);
	const FString Map = UTF8_TO_TCHAR(Cf["map"].toString().c_str());
	if (!Map.IsEmpty() && Map != MapId) LoadMap(Map);
	Cfg C; C.diff = Cf["diff"].toString();
	C.target = Cf["target"].isNum() ? Cf["target"].toInt32() : 11; C.bestOf = Cf["bestOf"].isNum() ? Cf["bestOf"].toInt32() : 1;
	C.practice = Cf["practice"].truthy(); C.rally = Cf["rally"].truthy(); C.winBy = Cf["winBy"].toInt32();
	const Json& W = Cf["weather"];
	WxId = W.isObj() ? FString(UTF8_TO_TCHAR(W["id"].toString().c_str())) : FString(TEXT("clear"));
	WxX = W["wx"].toNumber(); WxZ = W["wz"].toNumber(); WxWet = W["wet"].toNumber();
	if (!W.isObj()) WxX = WxZ = WxWet = 0;
	C.weather = Weather{WxX, WxZ, WxWet};
	ApplyWeather();
	SetupPlayers();
	simInit(C, SimLooks(), {"remote", "human"});
	Sim.inputs[1].assist = true;
	Link = MakeShared<NetLink>(); Link->via = "server"; Link->myIdx = 1; Link->gen = Sim.gen;
	GAcc = 0; GTicks = 0; bGuestDrawn = false;
	Acc = 0; Winner = -1; Charge = FCharge(); Msg = FDinkMsg();
	Phase = EDinkPhase::Playing;
	bGuestReadySent = false;
	HandleEvents();
	IntroStart();   // its 'ready' goes when the intro ends (no 'g': the website host compares it with its own match counter, which we can't know)
	if (!IntroOn()) IntroEnd();
}

// ---------------------------------------------------------------------------------------------------------------------
// The game modes' extras: King of the Court's next challenger, Mini's smaller court, the ranked record for the screen.
FString ADinkMatch::PlainText(const FString& In)
{   // the HUD fonts have no emoji / arrows: drop them (the browser's lines carry a few)
	FString O; O.Reserve(In.Len());
	for (int32 I = 0; I < In.Len(); I++)
	{
		const TCHAR C = In[I];
		if (C == 0x2192) { O += TEXT("->"); continue; }
		if ((C >= 0xD800 && C <= 0xDFFF) || (C >= 0x2190 && C != 0x2013 && C != 0x2014) || C == 0xFE0F) continue;
		O.AppendChar(C);
	}
	return O.TrimStartAndEnd();
}

void ADinkMatch::NextChallenger()
{   // modes.js kocNextChallenger: a new computer player walks on (new look + name, the same height)
	KocN++; KocBeaten++;
	SetupPlayers();
	UE_LOG(LogTemp, Display, TEXT("DINK next challenger %d: %s"), KocN, Names.IsValidIndex(1) ? *Names[1] : TEXT("?"));
	if (Sim.players.size() > 1) { Look L = Sim.players[1].look; L.paddleShape = TCHAR_TO_UTF8(*Looks[1].PaddleShape); setAthleteLook(Sim.players[1], L); }
	Say(TEXT("NEXT CHALLENGER"), FString::Printf(TEXT("%s - challenger %d - %s"), *Names[1], KocN, Match.king == 0 ? TEXT("you hold the court") : *(Names[1] + TEXT(" holds the court"))), FLinearColor(1.f, 0.85f, 0.25f), 3.0);
}

void ADinkMatch::ApplyCourtScale()
{   // Mini Pickleball: the court's pieces (court.glb's materials) shrink in x / z about the centre, like CourtModel in maps.js
	LastCourtS = COURT_S; int32 N = 0;
	ON_SCOPE_EXIT { UE_LOG(LogTemp, Display, TEXT("DINK court scale %.2f (%d pieces)"), COURT_S, N); };
	ULevel* Lv = MapLevel ? MapLevel->GetLoadedLevel() : nullptr;
	if (!Lv) return;
	for (AActor* A : Lv->Actors)
	{
		if (!A) continue;
		TArray<UStaticMeshComponent*> Comps; A->GetComponents(Comps);
		for (UStaticMeshComponent* C : Comps)
		{
			// court.glb's pieces: their mesh or their imported material lives under /Dink/Court/ (the surface / net get runtime materials)
			UMaterialInterface* M = C->GetMaterial(0);
			const bool bCourt = (C->GetStaticMesh() && C->GetStaticMesh()->GetPathName().Contains(TEXT("/Dink/Court/"))) || (M && M->GetPathName().Contains(TEXT("/Dink/Court/")));
			if (!bCourt) continue;
			N++;
			if (!CourtBase.Contains(C)) CourtBase.Add(C, C->GetComponentTransform());
			FTransform T = CourtBase[C];
			const double Sc = COURT_S;
			FVector P = T.GetLocation(); P.X *= Sc; P.Y *= Sc; T.SetLocation(P);
			FVector S3 = T.GetScale3D(); S3.X *= Sc; S3.Y *= Sc; T.SetScale3D(S3);
			if (C->Mobility != EComponentMobility::Movable) C->SetMobility(EComponentMobility::Movable);
			C->SetWorldTransform(T);
		}
	}
}

void ADinkMatch::RankedRecord(int32& Elo, int32& Rank, int32& Games, bool& bPlacement, FString& Shield) const
{
	bool bOk = false; Json P = Json::parse(TCHAR_TO_UTF8(*RankedJson), &bOk); if (!bOk || !P.isObj()) P = Json::object();
	Json S = Json::obj({{"prof", P}});
	const Json R = myRanked(S, "1v1");
	Elo = R["elo"].toInt32(); Rank = FMath::Clamp(R["rank"].toInt32(), 0, RANK_COUNT - 1); Games = R["rankedGames"].toInt32();
	bPlacement = Games < PLACEMENT_GAMES;
	Shield = PlainText(UTF8_TO_TCHAR(shieldText(S, R, "1v1").c_str()));
}

// ------------------------------------------------------------------ the tutorial / ball machine / Target Practice
void ADinkMatch::TutStart(int32 Kind)
{
	if (!ModeSetsFormat()) bPrevDoubles = bDoubles;
	ModeId = TEXT("tutorial"); TutKind = FMath::Clamp(Kind, 0, 2); bDoubles = false;
	SaveSettings(); StartMatch();
}

void ADinkMatch::TutEnd()
{
	if (Tut) Tut->stop();
	Tut.Reset(); QuizAt = -1;
	if (Machine) Machine->SetVisibility(false);
	for (UStaticMeshComponent* C : TutMarks) if (C) C->SetVisibility(false);
	if (Athletes.IsValidIndex(1)) Athletes[1]->SetShown(true);
}

// every frame after the events (main.js: tutorialUpdate after tutorialEvent)
void ADinkMatch::TutFrame(float Dt)
{
	if (!IsTut() || Phase != EDinkPhase::Playing) return;
	if (QuizAt > 0 && RealT >= QuizAt) { QuizAt = -1; Tut->quizNext(FRnd); }
	Json S = ProfS(TargetBest);
	const int32 Step = Tut->step; const std::string Fb = Tut->fb; const double Score = Tut->target.score; const bool WasOver = Tut->target.over;
	Tut->update(FMath::Min(Dt, 0.1f) * SpeedMul, S, FRnd);
	if (Tut->target.over && !WasOver)
	{
		TargetBest = FMath::Max(TargetBest, int32(S["prof"]["targetBest"].toNumber()));
		UE_LOG(LogTemp, Display, TEXT("DINK target over score=%.0f hits=%d shots=%d best=%d"), Tut->target.score, Tut->target.hits, Tut->target.shots, TargetBest);
		SaveSettings();
	}
	if (FX) for (const std::string& N : Tut->sounds) FX->Cue(UTF8_TO_TCHAR(N.c_str()));
	Tut->sounds.clear();
	if (Tut->step != Step) UE_LOG(LogTemp, Display, TEXT("DINK tut step %d"), Tut->step);
	if (Tut->fb != Fb) UE_LOG(LogTemp, Display, TEXT("DINK tut fb: %s"), *HtmlText(UTF8_TO_TCHAR(Tut->fb.c_str())));
	if (Tut->target.score != Score) UE_LOG(LogTemp, Display, TEXT("DINK target score %.0f"), Tut->target.score);
	TutDraw();
}

// tutorial.js tutBuildProps / modes.js targetMake: the machine, the green box, the ring, the targets - flat pieces
// laid on the court (rings are short boxes round a circle)
void ADinkMatch::TutDraw()
{
	if (!Machine)
	{
		Machine = NewObject<UStaticMeshComponent>(this);
		if (UStaticMesh* MM = LoadObject<UStaticMesh>(nullptr, TEXT("/Game/Dink/Props/BallMachine/ballmachine/StaticMeshes/ballmachine.ballmachine"))) Machine->SetStaticMesh(MM);
		else Machine->SetStaticMesh(MCube);
		Machine->SetMobility(EComponentMobility::Movable);
		Machine->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Machine->RegisterComponent();
		Machine->AttachToComponent(Root, FAttachmentTransformRules::KeepWorldTransform);
		AddInstanceComponent(Machine);
	}
	Machine->SetVisibility(Tut->machineVisible);
	if (Tut->machineVisible)
	{
		Machine->SetWorldTransform(PropTransform(Tut->machinePos.x, 0, Tut->machinePos.z, Tut->machineYaw));
		if (Machine->GetStaticMesh() == MCube) Machine->SetWorldScale3D(FVector(0.6, 0.5, 0.9));
	}
	int32 N = 0;
	auto Mark = [&](UStaticMesh* Mesh, const FLinearColor& Col) -> UStaticMeshComponent*
	{
		if (N >= TutMarks.Num()) TutMarks.Add(Piece(Mesh, Col, false));
		UStaticMeshComponent* C = TutMarks[N++];
		if (C->GetStaticMesh() != Mesh) C->SetStaticMesh(Mesh);
		if (UMaterialInstanceDynamic* MI = Cast<UMaterialInstanceDynamic>(C->GetMaterial(0))) MI->SetVectorParameterValue(TEXT("Color"), Col);
		C->SetVisibility(true);
		return C;
	};
	auto Bar = [&](double X0, double Z0, double X1, double Z1, double W, double Y, const FLinearColor& Col)
	{   // a flat strip from (X0, Z0) to (X1, Z1), W wide
		UStaticMeshComponent* C = Mark(MCube, Col);
		const double L = FMath::Sqrt(FMath::Square(X1 - X0) + FMath::Square(Z1 - Z0));
		C->SetWorldLocation(U({(X0 + X1) / 2, Y, (Z0 + Z1) / 2}));
		C->SetWorldRotation(UDir({X1 - X0, 0, Z1 - Z0}).Rotation());
		C->SetWorldScale3D(FVector(FMath::Max(L, 0.01), W, 0.004));
	};
	auto RingAt = [&](double X, double Z, double R0, double R1, const FLinearColor& Col, int32 Segs, double Y)
	{
		const double R = (R0 + R1) / 2;
		for (int32 I = 0; I < Segs; I++)
		{
			const double A0 = 2 * UE_DOUBLE_PI * I / Segs, A1 = 2 * UE_DOUBLE_PI * (I + 1) / Segs, Ex = 0.04 / Segs;   // a hair longer: no gaps
			Bar(X + R * FMath::Cos(A0 - Ex), Z + R * FMath::Sin(A0 - Ex), X + R * FMath::Cos(A1 + Ex), Z + R * FMath::Sin(A1 + Ex), R1 - R0, Y, Col);
		}
	};
	auto Disc = [&](double X, double Z, double R, const FLinearColor& Col, double Y)
	{
		UStaticMeshComponent* C = Mark(MCyl, Col);
		C->SetWorldLocation(U({X, Y, Z})); C->SetWorldRotation(FRotator::ZeroRotator); C->SetWorldScale3D(FVector(2 * R, 2 * R, 0.004));
	};
	const FLinearColor Green = Hex(0x5ee08a);
	const float Pulse = 0.75f + 0.25f * FMath::Sin(float(RealT) * 5.5f);
	if (Tut->zoneRect)
	{   // the highlighted box: an outline (the browser's see-through green fill would hide the lines under it)
		const ZoneRect& R = *Tut->zoneRect; const double W = 0.09, Y = 0.014;
		const FLinearColor C = Green * Pulse;
		Bar(R.x0, R.z0, R.x1, R.z0, W, Y, C); Bar(R.x0, R.z1, R.x1, R.z1, W, Y, C);
		Bar(R.x0, R.z0, R.x0, R.z1, W, Y, C); Bar(R.x1, R.z0, R.x1, R.z1, W, Y, C);
	}
	if (Tut->ringVisible) RingAt(Tut->ringPos.x, Tut->ringPos.z, 0.37, 0.47, Green * Pulse, 28, 0.03);
	if (Tut->target.on)
	{
		static const uint32 COLS[3] = {0xff4d6d, 0xffb020, 0x25e0a6};
		for (size_t I = 0; I < Tut->target.list.size(); I++)
		{
			const Target& T = Tut->target.list[I];
			const double R = T.r * (0.4 + 0.6 * FMath::Min(1.0, T.pop)), Y = 0.016;
			const FLinearColor C = Hex(COLS[I % 3]);
			RingAt(T.x, T.z, R * 0.82, R, C, 28, Y);
			RingAt(T.x, T.z, R * 0.38, R * 0.5, FLinearColor::White, 20, Y);
			Disc(T.x, T.z, R * 0.2, C, Y);
		}
	}
	for (int32 I = N; I < TutMarks.Num(); I++) TutMarks[I]->SetVisibility(false);
}

FString ADinkMatch::HtmlText(const FString& H)
{
	FString Out; bool bTag = false;
	for (int32 I = 0; I < H.Len(); I++)
	{
		const TCHAR Ch = H[I];
		if (Ch == '<') { bTag = true; if (H.Mid(I, 4) == TEXT("<br>")) Out += TEXT(" "); continue; }
		if (Ch == '>') { bTag = false; continue; }
		if (!bTag) Out.AppendChar(Ch);
	}
	Out.ReplaceInline(TEXT("&amp;"), TEXT("&")); Out.ReplaceInline(TEXT("&lt;"), TEXT("<")); Out.ReplaceInline(TEXT("&gt;"), TEXT(">")); Out.ReplaceInline(TEXT("&#39;"), TEXT("'"));
	return PlainText(Out);
}

// the rain streaks fall and lean with the wind (weatherUpdate)
void ADinkMatch::WxStep(float Dt)
{
	if (!Rain || !Rain->IsVisible() || Drops.IsEmpty()) return;
	const double D = FMath::Min(Dt, 0.1f), K = 0.045;   // streak length: velocity x ~45 ms
	TArray<FTransform> Xf; Xf.SetNum(Drops.Num());
	for (int32 I = 0; I < Drops.Num(); I++)
	{
		FDrop& P = Drops[I];
		P.Y -= P.V * D; P.X += WxX * D; P.Z += WxZ * D;
		if (P.Y < 0) { P.Y = 14 + FMath::FRand() * 3; P.X = (FMath::FRand() - 0.5) * 34; P.Z = (FMath::FRand() - 0.5) * 40; }
		const V3 Dir{-WxX * K, P.V * K, -WxZ * K};
		const double L = FMath::Sqrt(Dir.x * Dir.x + Dir.y * Dir.y + Dir.z * Dir.z);
		Xf[I] = FTransform(UDir(Dir).Rotation(), U({P.X + Dir.x / 2, P.Y + Dir.y / 2, P.Z + Dir.z / 2}), FVector(L, 0.005, 0.005));
	}
	Rain->BatchUpdateInstancesTransforms(0, Xf, true, true);
}

// ------------------------------------------------------------------ replays
bool ADinkMatch::RepOn() const { return Rep.IsValid() && Rep->on.has_value(); }
bool ADinkMatch::RepCan() const { return Rep.IsValid() && !IsOnline() && !IsTut() && Rep->canNow("single", Phase == EDinkPhase::Playing); }
bool ADinkMatch::RepHas() const { return Rep.IsValid() && !IsOnline() && !IsTut() && !Rep->on && (Rep->last.has_value() || Rep->cur.size() > 10); }
std::vector<std::string> ADinkMatch::RepNames() const { std::vector<std::string> N; for (const FString& S : Names) N.push_back(TCHAR_TO_UTF8(*S)); return N; }

// the ball material for the item pictures (DinkItemPics.cpp: a picture of a ball design / trail)
UMaterialInstanceDynamic* DinkBallMaterial(UObject* Outer, UStaticMesh* BM, const FString& Color, const FString& Skin) { return BallMaterial(Outer, BM, Color, Skin); }
