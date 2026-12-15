#include "DinkItemPics.h"
#include "DinkAthlete.h"
#include "Components/SceneCaptureComponent2D.h"
#include "Components/StaticMeshComponent.h"
#include "Components/PointLightComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/TextureRenderTarget2D.h"
#include "GameFramework/Actor.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/Material.h"
#include "MaterialShared.h"
#include "RHIGlobals.h"
#include "pickle/swing.h"
#include "pickle/game/aura.h"

UMaterialInstanceDynamic* DinkBallMaterial(UObject* Outer, UStaticMesh* BM, const FString& Color, const FString& Skin);   // DinkMatch.cpp

namespace
{
constexpr double SX = 40, SY = 150;     // the studio: 40 m beside the lobby stage (STAGE_Y 150 m above the court)
constexpr int32 PIC_PX = 256, PIC_LRU = 120;
constexpr double FOV = 30, BODY_S = 0.92;
constexpr int32 WAIT_MIN = 2, WAIT_MAX = 600;   // frames between setting a picture up and filming it (Ready)
FVector U(const FVector3d& G) { return FVector(-G.Z * 100.0, G.X * 100.0, G.Y * 100.0); }   // game metres -> Unreal cm
FVector StudioU(const FVector3d& G) { return U(G + FVector3d(SX, SY, 0)); }                         // studio-relative
// itempics.js PIC_WIN_T: how long after a point-win effect goes off its frame is taken (fireworks need their rockets to burst)
double WinT(const FString& S)
{
	static const TMap<FString, double> T = {{TEXT("confetti"), 0.5}, {TEXT("sparks"), 0.45}, {TEXT("stars"), 0.3}, {TEXT("fireworks"), 1.0},
		{TEXT("lightning"), 0.08}, {TEXT("royal"), 0.6}, {TEXT("bubbles"), 0.9}, {TEXT("coins"), 0.9}, {TEXT("shockwave"), 0.18}};
	const double* V = T.Find(S); return V ? *V : 0.4;
}
// the Shop's item ids -> the look field they set (ADinkMatch::ItemField, here without the "can we draw it" check)
int32 FieldOf(const FString& Kind)
{
	return Kind == TEXT("hair") ? DinkCust::Hair : Kind == TEXT("head") ? DinkCust::Headwear : Kind == TEXT("glasses") ? DinkCust::Glasses
		: Kind == TEXT("neck") ? DinkCust::Chain : Kind == TEXT("ears") ? DinkCust::Ears : Kind == TEXT("watch") ? DinkCust::Watch
		: Kind == TEXT("trail") ? DinkCust::BallTrail : Kind == TEXT("winfx") ? DinkCust::WinFx : Kind == TEXT("walkfx") ? DinkCust::WalkFx
		: Kind == TEXT("aura") ? DinkCust::Aura : Kind == TEXT("paddle") ? DinkCust::PaddlePattern : Kind == TEXT("ball") ? DinkCust::BallSkin
		: Kind == TEXT("design") ? DinkCust::TopDesign : Kind == TEXT("bdesign") ? DinkCust::BottomDesign
		: Kind == TEXT("shoes") ? DinkCust::ShoeModel : Kind == TEXT("finish") ? DinkCust::ShoeFinish : -1;
}
}

FDinkItemPics::FDinkItemPics() {}
FDinkItemPics::~FDinkItemPics() { if (Ath) Ath->Destroy(); }

void FDinkItemPics::AddReferencedObjects(FReferenceCollector& C)
{
	C.AddReferencedObject(Cap); C.AddReferencedObject(Ball); C.AddReferencedObject(Key); C.AddReferencedObject(Rim);
	C.AddReferencedObject(StageMat); C.AddReferencedObject(Spare);
	for (TPair<FString, FPic>& P : Cache) { C.AddReferencedObject(P.Value.RT); C.AddReferencedObject(P.Value.M); }
}

void FDinkItemPics::Build(AActor* InOwner, USceneComponent* InParent)
{
	Owner = InOwner; Parent = InParent;
	StageMat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_Stage.M_Stage"));
	if (!StageMat) { UE_LOG(LogTemp, Warning, TEXT("DINK item pictures: no M_Stage (run Tools/import_ui.py)")); return; }
	Cap = NewObject<USceneCaptureComponent2D>(Owner, TEXT("PicCap"));
	Cap->SetupAttachment(Parent);
	Cap->RegisterComponent();
	Owner->AddInstanceComponent(Cap);
	Cap->PrimitiveRenderMode = ESceneCapturePrimitiveRenderMode::PRM_UseShowOnlyList;
	Cap->CaptureSource = ESceneCaptureSource::SCS_FinalColorLDR;
	Cap->bCaptureEveryFrame = false;
	Cap->bCaptureOnMovement = false;
	Cap->FOVAngle = FOV;
	Cap->ShowFlags.SetFog(false);
	Cap->ShowFlags.SetAtmosphere(false);
	Cap->ShowFlags.SetMotionBlur(false);
	Cap->ShowFlags.SetTemporalAA(false);   // (one shot, no history: plain edges, smoothed by the mips when drawn smaller)
	// a key light front-left and a cool rim behind (itempics.js picInit: the athlete faces -z); about the light the lobby
	// stage gives its athlete at the head (~5 lux key), so the pictures match it
	auto Light = [this](float I, const FLinearColor& Col, const FVector3d& At)
	{
		UPointLightComponent* L = NewObject<UPointLightComponent>(Owner);
		L->SetIntensityUnits(ELightUnits::Candelas); L->SetIntensity(I); L->SetLightColor(Col);
		L->SetAttenuationRadius(1500); L->SetCastShadows(false);
		L->RegisterComponent(); Owner->AddInstanceComponent(L);
		L->SetWorldLocation(StudioU(At));
		return L;
	};
	Key = Light(110.f, FLinearColor(1.f, 0.95f, 0.88f), FVector3d(-1.8, 3.2, -3.6));
	Rim = Light(100.f, FLinearColor(0.6f, 0.77f, 1.f), FVector3d(2.5, 3.5, 3.5));
	Ball = NewObject<UStaticMeshComponent>(Owner);
	UStaticMesh* BM = LoadObject<UStaticMesh>(nullptr, TEXT("/Game/Dink/Props/Ball/ball/StaticMeshes/ball.ball"));
	Ball->SetStaticMesh(BM ? BM : LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Sphere.Sphere")));
	Ball->SetMobility(EComponentMobility::Movable);
	Ball->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Ball->SetVisibility(false);
	Ball->RegisterComponent();
	Ball->AttachToComponent(Parent, FAttachmentTransformRules::KeepWorldTransform);
	Owner->AddInstanceComponent(Ball);
	Fx.Build(Owner, Parent);
	Fx.SetOffset(StudioU(FVector3d::ZeroVector));
	bBuilt = true;
}

FString FDinkItemPics::LookKey(const FDinkLook& L)
{
	FString K;
	for (int32 F = 0; F < DinkCust::NumFields; F++) { K += DinkCust::Get(L, F); K += TEXT("|"); }
	return K + FString::SanitizeFloat(L.Height);
}

UMaterialInterface* FDinkItemPics::Get(const FString& Id, const FDinkLook& Look, double Now)
{
	if (!bBuilt) return nullptr;
	FString Kind, V;
	if (!Id.Split(TEXT(":"), &Kind, &V) || FieldOf(Kind) < 0) return nullptr;
	// the look fields that change this picture (itempics.js itemPicKey): the paddle's colours for a pattern, the ball
	// colour for a ball / trail, the whole look otherwise
	const FString Pk = Id + TEXT("#") + (Kind == TEXT("paddle") ? Look.PaddleColor + Look.PatColor + Look.PaddleShape + Look.EdgeColor + Look.GripColor
		: Kind == TEXT("ball") || Kind == TEXT("trail") ? Look.BallColor : LookKey(Look));
	if (FPic* P = Cache.Find(Pk)) { P->Used = ++Clock; return P->M; }
	FJob& J = Jobs.FindOrAdd(Pk);
	if (J.Pk.IsEmpty()) { J.Pk = Pk; J.Id = Id; J.Look = Look; Queue.Add(Pk); }
	J.Asked = Now;
	return nullptr;
}

void FDinkItemPics::Aim(const FVector3d& Tgt, FVector3d Dir, double Span)
{
	const double D = Span / 2 / FMath::Tan(FMath::DegreesToRadians(FOV / 2));
	const FVector3d P = Tgt + Dir.GetSafeNormal() * D;
	const FVector From = StudioU(P), To = StudioU(Tgt);
	Cap->SetWorldLocationAndRotation(From, (To - From).Rotation());
}

bool FDinkItemPics::Bone(const char* Name, FVector3d& Out) const
{
	if (!Ath || !Ath->BonePos(Name, Out)) { Out = FVector3d(0, 1, 0); return false; }
	Out -= FVector3d(SX, SY, 0);
	return true;
}

bool FDinkItemPics::Setup(const FJob& J)
{
	FString Kind, V;
	J.Id.Split(TEXT(":"), &Kind, &V);
	const int32 F = FieldOf(Kind);
	if (F < 0) return false;
	// the look for the picture (itempics.js picSetup): the item put on; a pattern without a rank finish over it; hair
	// without a hat (it would hide the style)
	FDinkLook L = J.Look;
	DinkCust::Set(L, F, V);
	if (Kind == TEXT("paddle")) L.PaddleFinish.Empty();
	if (Kind == TEXT("hair")) L.Headwear = TEXT("none");
	const bool bBody = Kind != TEXT("paddle") && Kind != TEXT("ball") && Kind != TEXT("trail");
	TArray<UPrimitiveComponent*> Show;

	if (bBody || Kind == TEXT("paddle"))
	{
		const FString K = LookKey(L);
		if (!Ath || K != AthKey)
		{
			if (Ath) Ath->Destroy();
			Ath = MakeShared<FDinkAthlete>();
			if (!Ath->Build(Owner, Parent, L)) { Ath.Reset(); return false; }
			AthKey = K;
		}
		Ath->SetShown(true);
		// the menu idle, settled (itempics.js picPose)
		pickle::Athlete PA = pickle::makeAthlete(0, L.Sim(), 0);
		PA.pos = PA.prev = pickle::V3{SX, SY, 0}; PA.alt = SY; PA.vel = pickle::V3{0, 0, 0};
		rig::Ctx Ctx; Ctx.state = "menu";
		for (int32 I = 0; I < 6; I++) Ath->Pose(PA, 0, pickle::V3{SX, SY - 40, 0}, 1.0 / 3, Ctx);
		const double H = L.Height * BODY_S;
		if (Kind == TEXT("paddle"))
		{   // the showcase paddle on its own, face-on with a little tilt (itempics.js picFit(p, true))
			const FVector3d At(3, 1.2, 0);
			Ath->ShowPaddle(true, At + FVector3d(SX, SY, 0), 0);
			Ath->ShowPaddleParts(Show);
			const double Len = 2 * PA.dims.b + PA.dims.handle;   // (the dims already follow the height)
			Aim(At - FVector3d(0, PA.dims.handle * 0.5, 0), FVector3d(0.35, 0.25, -1), Len * 1.12);
		}
		else
		{
			Ath->ShowPaddle(false, FVector3d::ZeroVector, 0);
			Ath->Parts(Show);
			FVector3d Hd, A, B;
			Bone("head", Hd);
			if (Kind == TEXT("hair") || Kind == TEXT("head")) Aim(Hd + FVector3d(0, 0.06 * H, 0), FVector3d(-0.45, 0.25, -1), 0.5 * H);
			else if (Kind == TEXT("glasses")) Aim(Hd + FVector3d(0, 0.02 * H, 0), FVector3d(-0.3, 0.08, -1), 0.3 * H);
			else if (Kind == TEXT("ears")) Aim(Hd, FVector3d(-1, 0.1, -0.55), 0.3 * H);
			else if (Kind == TEXT("neck")) { Bone("neck", A); Bone("chest", B); Aim(FMath::Lerp(A, B, 0.55), FVector3d(-0.25, 0.2, -1), 0.36 * H); }
			else if (Kind == TEXT("watch")) { Bone("hand.L", A); Bone("forearm.L", B); Aim(FMath::Lerp(A, B, 0.3), FVector3d(-1, 0.25, -0.7), 0.26 * H); }
			else if (Kind == TEXT("design")) { Bone("chest", A); Bone("hips", B); Aim(FMath::Lerp(A, B, 0.3), FVector3d(-0.3, 0.06, -1), 0.72 * H); }
			else if (Kind == TEXT("bdesign")) { Bone("hips", A); Bone("shin.R", B); Aim(FMath::Lerp(A, B, 0.45), FVector3d(-0.3, 0.05, -1), 0.5 * H); }
			else if (Kind == TEXT("shoes") || Kind == TEXT("finish"))
			{
				Bone("foot.R", A); Bone("toe.R", B);
				FVector3d Ft = FMath::Lerp(A, B, 0.5); Ft.Y = FMath::Max(Ft.Y, 0.05);
				Aim(Ft, Kind == TEXT("shoes") ? FVector3d(0.8, 0.45, -0.75) : FVector3d(1, 0.3, -0.25), 0.3 * H);
			}
			else
			{   // walkout / aura / point-win: the whole body in a frozen frame of the effect
				const bool bWin = Kind == TEXT("winfx");
				Aim(FVector3d(0, (bWin ? 1.15 : 0.98) * H, 0), FVector3d(-0.35, 0.12, -1), (bWin ? 2.7 : 2.25) * H);
				const FVector CamP = Cap->GetComponentLocation(); const FRotator CamR = Cap->GetComponentRotation();
				const double St = 1.0 / 30;
				if (bWin) { Fx.WinFx(0, 0, V, true); for (double T = 0; T < WinT(V); T += St) { Fx.Update(St); Fx.Draw(CamP, CamR); } }
				else if (Kind == TEXT("walkfx"))
				{
					const FLinearColor Shirt = FLinearColor::FromSRGBColor(FColor::FromHex(L.Shirt));
					for (double T = 0; T < 0.9; T += St) { Fx.Walk(St, V, 0, 0, Shirt); Fx.Update(St); Fx.Draw(CamP, CamR); }
				}
				else for (double T = 0; T < 1.2; T += St) { Fx.AuraAt(0, V, 0, 0, pickle::AURA_HIGH, St, false); Fx.Update(St); Fx.Draw(CamP, CamR); }
				Fx.Components(Show);
			}
		}
	}
	else
	{
		if (Ath) Ath->SetShown(false);
		const FString BL = L.BallColor + TEXT("|") + (Kind == TEXT("ball") ? V : FString());
		if (BL != BallLook && Ball->GetStaticMesh() && Ball->GetStaticMesh()->GetName() == TEXT("ball"))
			{ BallLook = BL; Ball->SetMaterial(0, DinkBallMaterial(Owner, Ball->GetStaticMesh(), L.BallColor, Kind == TEXT("ball") ? V : FString())); }
		Ball->SetVisibility(true);
		Show.Add(Ball);
		const double BD = 0.074;   // the ball's diameter (BALL_R x 2)
		const bool bModel = Ball->GetStaticMesh() && Ball->GetStaticMesh()->GetName() == TEXT("ball");
		const double S0 = bModel ? 1.0 : BD;   // (the basic sphere is 1 m across)
		if (Kind == TEXT("ball"))
		{   // the ball turned a little, a bit closer than a tight fit (itempics.js: a sphere)
			const FVector3d At(-3, 1.2, 0);
			Ball->SetWorldScale3D(FVector(S0));
			Ball->SetWorldLocationAndRotation(StudioU(At), FRotator(FMath::RadiansToDegrees(0.5), FMath::RadiansToDegrees(0.7), 0));
			Aim(At, FVector3d(0, 0, -1), BD * 1.12 * 0.8);
		}
		else
		{   // the ball near the right edge, its trail streaming back over the frame
			Ball->SetWorldScale3D(FVector(S0 * 1.6));
			const FVector3d P0(-1.1, 0.55, -6), P1(0.45, 1.0, -6);
			Aim(FVector3d(-0.15, 0.84, -6), FVector3d(0.05, 0.08, -1), 1.35);
			const FVector CamP = Cap->GetComponentLocation(); const FRotator CamR = Cap->GetComponentRotation();
			const double St = 1.0 / 30;
			FVector3d B = P0;
			Fx.TrailReset();
			for (double T = St; T <= 0.3 + 1e-6; T += St)
			{
				const double Uu = FMath::Min(1.0, T / 0.3);
				B = FMath::Lerp(P0, P1, Uu); B.Y += 0.18 * FMath::Sin(UE_DOUBLE_PI * Uu);
				Fx.TrailStep(St, B, 16, V, true, true);
				Fx.Update(St); Fx.Draw(CamP, CamR);
			}
			Ball->SetWorldLocation(StudioU(B));
			Fx.Components(Show);
		}
	}
	Cap->ClearShowOnlyComponents();
	Shown.Reset();
	for (UPrimitiveComponent* P : Show) { Cap->ShowOnlyComponent(P); Shown.Add(P); }
	return true;
}

// every material on what the capture films has its shaders: until then the renderer draws the engine's grey grid
// material instead (a fresh garment / shoe material in the editor), and that picture would stay in the cache. (In a
// packaged game the shaders are cooked, so that check is editor-only.) Everywhere: a new part isn't drawn at all until its
// pipeline states are precached (UE5 PSO precaching; the first picture of a session came out empty in the packaged app).
bool FDinkItemPics::Ready() const
{
	for (const TWeakObjectPtr<UPrimitiveComponent>& W : Shown)
		if (UPrimitiveComponent* P = W.Get(); P && P->CheckPSOPrecachingAndBoostPriority()) return false;
#if WITH_EDITOR
	for (const TWeakObjectPtr<UPrimitiveComponent>& W : Shown)
		if (const UPrimitiveComponent* P = W.Get())
			for (int32 I = 0; I < P->GetNumMaterials(); I++)
				if (UMaterialInterface* M = P->GetMaterial(I))
				{
					const FMaterialResource* R = M->GetMaterialResource(GMaxRHIShaderPlatform);
					if (R && !R->IsCompilationFinished()) return false;
					if (UMaterial* B = M->GetMaterial(); B && B->IsCompilingOrHadCompileError(GMaxRHIShaderPlatform)) return false;
				}
#endif
	return true;
}

void FDinkItemPics::Teardown()
{
	if (Ath) { Ath->SetShown(false); Ath->ShowPaddle(false, FVector3d::ZeroVector, 0); }
	if (Ball) Ball->SetVisibility(false);
	Fx.Clear();
	Fx.AuraHide(0);
	Fx.Draw(Cap->GetComponentLocation(), Cap->GetComponentRotation());   // (writes the emptied pools)
}

void FDinkItemPics::Pump(double Now)
{
	if (!bBuilt) return;
	// 1) the job set up a few frames ago: film it into its own target once its materials are ready
	if (!Pending.IsEmpty())
	{   // (more than WAIT_MIN frames in a row ready: the draw data is only made after precaching ends)
		Settled = Ready() ? Settled + 1 : 0;
		if (Settled <= WAIT_MIN && ++Wait < WAIT_MAX) return;
	}
	if (!Pending.IsEmpty())
	{
		const FString Pk = Pending; Pending.Empty();
		UTextureRenderTarget2D* RT = Spare;
		Spare = nullptr;
		if (!RT)
		{
			RT = NewObject<UTextureRenderTarget2D>(Owner);
			RT->RenderTargetFormat = RTF_RGBA8_SRGB;
			RT->ClearColor = FLinearColor::Transparent;
			RT->bAutoGenerateMips = true;
			RT->InitAutoFormat(PIC_PX, PIC_PX);
		}
		Cap->TextureTarget = RT;
		Cap->CaptureScene();
		UMaterialInstanceDynamic* M = UMaterialInstanceDynamic::Create(StageMat, Owner);
		M->SetTextureParameterValue(TEXT("Tex"), RT);
		FPic& P = Cache.Add(Pk);
		P.RT = RT; P.M = M; P.Used = ++Clock;
		Jobs.Remove(Pk);
		Teardown();
		if (Cache.Num() > PIC_LRU)
		{   // the least recently drawn picture goes; its target is reused
			FString Old; uint64 Best = MAX_uint64;
			for (const TPair<FString, FPic>& C : Cache) if (C.Key != Pk && C.Value.Used < Best) { Best = C.Value.Used; Old = C.Key; }
			if (!Old.IsEmpty()) { Spare = Cache[Old].RT; Cache.Remove(Old); }
		}
		return;   // (the next one is set up next frame)
	}
	// 2) the next job still on screen
	while (Queue.Num())
	{
		const FString Pk = Queue[0]; Queue.RemoveAt(0);
		FJob* J = Jobs.Find(Pk);
		if (!J) continue;
		if (Now - J->Asked > 0.5 || Cache.Contains(Pk)) { Jobs.Remove(Pk); continue; }   // (its tile left the screen: asked again if it comes back)
		if (Setup(*J)) { Pending = Pk; Wait = 0; Settled = 0; return; }
		Jobs.Remove(Pk);
	}
}
