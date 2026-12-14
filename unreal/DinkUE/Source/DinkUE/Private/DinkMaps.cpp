// Per-map look (the browser game's MAPS table in src/render/maps.js + makeCourtModel in src/render/models.js):
// the sun's direction / colour / strength, the sky light, fog, exposure, the photo sky, and the court's colours.
#include "DinkMatch.h"

#include "Components/DirectionalLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/PostProcessComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/Level.h"
#include "Engine/LevelStreamingDynamic.h"
#include "Engine/StaticMesh.h"
#include "Engine/Texture2D.h"
#include "Engine/TextureCube.h"
#include "GameFramework/Actor.h"
#include "Materials/MaterialInstanceDynamic.h"

#include "pickle/sim.h"

namespace
{
struct FMapLook
{
	const TCHAR* Id; const TCHAR* Name;
	double SunX, SunY, SunZ; uint32 SunColor; float SunI;
	uint32 Hemi; float HemiI;
	bool bFog; uint32 FogColor; float FogNear, FogFar;
	float Exposure, BgI; bool bSky; uint32 Bg;
	const TCHAR* Court0; const TCHAR* Court1;   // a map's own court colours (Wimbledon: grass), else the theme
};
// numbers from MAPS (src/render/maps.js)
const FMapLook LOOKS[] = {
	{TEXT("park"), TEXT("Park Court"), 0.6, 1.1, 0.5, 0xfff4e2, 2.8f, 0xcfe6ff, 0.55f, true, 0xc4d6e4, 70, 400, 0.82f, 0.5f, true, 0, nullptr, nullptr},
	{TEXT("beach"), TEXT("Beach Court"), 1, 0.34, -0.15, 0xffc392, 2.4f, 0xffd6b8, 0.5f, true, 0xcfb6a4, 90, 440, 0.82f, 0.3f, true, 0, nullptr, nullptr},
	{TEXT("rooftop"), TEXT("City Rooftop"), -0.85, 0.32, 0.45, 0xffb27a, 2.0f, 0xffc8a0, 0.45f, true, 0x40364a, 90, 400, 0.82f, 0.34f, true, 0, nullptr, nullptr},
	{TEXT("gym"), TEXT("Indoor Gym"), 0.1, 1, 0.15, 0xfff6ea, 1.45f, 0xfff2e0, 0.42f, false, 0, 0, 0, 0.72f, 1, false, 0x2a241e, nullptr, nullptr},
	{TEXT("stadium"), TEXT("Tournament Stadium"), 0.25, 1, 0.35, 0xfff1de, 2.4f, 0x8fa2c8, 0.35f, true, 0x0b1222, 80, 260, 1.0f, 0.9f, true, 0, nullptr, nullptr},
	{TEXT("wimbledon"), TEXT("Wimbledon"), 0.35, 1, 0.5, 0xfff4e4, 2.5f, 0xe2ebf2, 0.5f, false, 0, 0, 0, 0.8f, 1, false, 0xd5dde4, TEXT("#5c9a46"), TEXT("#4f8c3b")},
};
const FMapLook GREY = {TEXT("grey"), TEXT("Grey box"), 0.6, 1.1, 0.5, 0xfff4e2, 2.8f, 0xcfe6ff, 0.55f, true, 0xc4d6e4, 70, 400, 0.82f, 1, false, 0, nullptr, nullptr};

// src/settings.js THEMES: [court, surround]
struct FTheme { const TCHAR* Id; const TCHAR* C0; const TCHAR* C1; };
const FTheme THEMES[] = {{TEXT("bluegreen"), TEXT("#2b6cb0"), TEXT("#2f855a")}, {TEXT("redgray"), TEXT("#b83232"), TEXT("#6b7280")},
	{TEXT("greentan"), TEXT("#3f8f4f"), TEXT("#c9a66b")}, {TEXT("purpleblack"), TEXT("#6b46c1"), TEXT("#2a2a2a")}};

FLinearColor Srgb(uint32 C) { return FLinearColor(FColor((C >> 16) & 255, (C >> 8) & 255, C & 255)); }
FLinearColor Srgb(const TCHAR* Hex) { return FLinearColor(FColor::FromHex(Hex)); }

// three.js Color.offsetHSL (in the linear working space, like the browser game)
FLinearColor OffsetL(const FLinearColor& C, float DL)
{
	const float Mx = FMath::Max3(C.R, C.G, C.B), Mn = FMath::Min3(C.R, C.G, C.B);
	float H = 0, S = 0, L = (Mx + Mn) / 2;
	if (Mx != Mn)
	{
		const float D = Mx - Mn;
		S = L <= 0.5f ? D / (Mx + Mn) : D / (2 - Mx - Mn);
		if (Mx == C.R) H = (C.G - C.B) / D + (C.G < C.B ? 6 : 0);
		else if (Mx == C.G) H = (C.B - C.R) / D + 2;
		else H = (C.R - C.G) / D + 4;
		H /= 6;
	}
	L = FMath::Clamp(L + DL, 0.f, 1.f);
	auto Hue = [](float P, float Q, float T) {
		if (T < 0) T += 1; if (T > 1) T -= 1;
		if (T < 1.f / 6) return P + (Q - P) * 6 * T;
		if (T < 0.5f) return Q;
		if (T < 2.f / 3) return P + (Q - P) * 6 * (2.f / 3 - T);
		return P;
	};
	if (S == 0) return FLinearColor(L, L, L);
	const float Q = L <= 0.5f ? L * (1 + S) : L + S - L * S, P = 2 * L - Q;
	return FLinearColor(Hue(P, Q, H + 1.f / 3), Hue(P, Q, H), Hue(P, Q, H - 1.f / 3));
}

const FMapLook& LookOf(const FString& Id)
{
	for (const FMapLook& L : LOOKS) if (Id == L.Id) return L;
	return GREY;
}
}

TArray<FString> ADinkMatch::MapIds()
{
	TArray<FString> Out;
	for (const FMapLook& L : LOOKS) Out.Add(L.Id);
	return Out;
}

FString ADinkMatch::MapName(const FString& Id) { return Id == TEXT("random") ? FString(TEXT("Random")) : FString(LookOf(Id).Name); }

void ADinkMatch::StyleMap()
{
	bMapStyled = true;
	const FMapLook& L = LookOf(MapId);

	// sun: MAPS[].sun is the direction TOWARD the sun (game space); the light travels the other way
	const FVector ToSun = FVector(-L.SunZ, L.SunX, L.SunY).GetSafeNormal();
	Sun->SetWorldRotation((-ToSun).Rotation());
	Sun->SetLightColor(Srgb(L.SunColor));
	Sun->SetIntensity(L.SunI * 2.4f);

	// sky: the photo sky (as a cubemap) lights the scene and is drawn on a dome; indoor maps use the atmosphere
	UTextureCube* Cube = L.bSky ? LoadObject<UTextureCube>(nullptr, *(TEXT("/Game/Dink/Sky/sky_") + MapId)) : nullptr;
	if (Cube)
	{
		SkyLight->bRealTimeCapture = false;
		SkyLight->SourceType = ESkyLightSourceType::SLS_SpecifiedCubemap;
		SkyLight->SetCubemap(Cube);
	}
	else
	{
		SkyLight->SourceType = ESkyLightSourceType::SLS_CapturedScene;
		SkyLight->bRealTimeCapture = true;
	}
	SkyLight->SetIntensity(L.HemiI * 1.7f);   // was 2.2: the fill flattened the sun's shadows
	SkyLight->SetLightColor(Srgb(L.Hemi));
	SkyLight->RecaptureSky();
	if (!SkyDome)
	{
		UMaterialInterface* M = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_SkyDome.M_SkyDome"));
		if (M)
		{
			SkyDome = Piece(MSphere, FLinearColor::White, false);
			SkyDome->SetMaterial(0, UMaterialInstanceDynamic::Create(M, this));
			SkyDome->SetWorldScale3D(FVector(4000));   // 4 km across, centred on the court
			SkyDome->SetWorldLocation(FVector::ZeroVector);
		}
	}
	if (SkyDome)
	{
		SkyDome->SetVisibility(Cube != nullptr);
		if (UMaterialInstanceDynamic* MI = Cast<UMaterialInstanceDynamic>(SkyDome->GetMaterial(0)))
		{
			if (Cube) MI->SetTextureParameterValue(TEXT("Sky"), Cube);
			// sky photo brightness per map, tuned by eye against the browser game (its SKY_BG scales don't carry over:
			// the .hdr comes in as a cubemap at its own exposure)
			const float SkyI = MapId == TEXT("park") ? 0.4f : MapId == TEXT("beach") ? 0.35f : MapId == TEXT("rooftop") ? 0.45f : MapId == TEXT("stadium") ? 1.4f : 1.f;
			MI->SetScalarParameterValue(TEXT("Intensity"), SkyI);
		}
	}
	Atmosphere->SetVisibility(Cube == nullptr);

	// fog: MAPS[].fog = colour, near, far (metres)
	Fog->SetVisibility(L.bFog);
	if (L.bFog)
	{
		Fog->SetFogInscatteringColor(Srgb(L.FogColor));
		Fog->SetStartDistance(L.FogNear * 100.f);
		Fog->SetFogDensity(0.9f / FMath::Max(1.f, L.FogFar - L.FogNear));   // was 1.5: the haze greyed the far trees and sky
		Fog->SetFogHeightFalloff(0.08f);
		Fog->SetFogMaxOpacity(0.55f);   // far hills keep some colour
		Fog->FogCutoffDistance = 150000.f;   // not on the sky dome (2 km away): the photo sky stays clear
		Fog->MarkRenderStateDirty();
	}

	// exposure (MAPS[].exposure is three's tone-mapping exposure: a multiplier)
	PostFX->Settings.AutoExposureBias = 1.0f + FMath::Log2(L.Exposure / 0.82f);

	// MAPS[].grade + bloom (maps.js): saturation / contrast / tint / vignette per map, over the base grade (BeginPlay)
	{
		struct FGrade { const TCHAR* Id; float Sat, Con, R, G, B, Vig, Bloom; };
		static const FGrade GR[] = {
			{TEXT("park"), 1.12f, 1.06f, 1.f, 1.f, 1.f, 0.25f, 0.12f}, {TEXT("beach"), 1.12f, 1.06f, 1.04f, 0.98f, 0.94f, 0.3f, 0.28f},
			{TEXT("rooftop"), 1.1f, 1.08f, 1.04f, 0.98f, 0.96f, 0.4f, 0.42f}, {TEXT("stadium"), 1.08f, 1.08f, 0.98f, 1.f, 1.06f, 0.35f, 0.55f},
			{TEXT("gym"), 1.08f, 1.12f, 1.03f, 1.f, 0.96f, 0.35f, 0.08f}, {TEXT("wimbledon"), 1.1f, 1.06f, 1.f, 1.01f, 0.99f, 0.28f, 0.2f}};
		FGrade G = GR[0]; for (const FGrade& X : GR) if (MapId == X.Id) G = X;
		FPostProcessSettings& S = PostFX->Settings;
		// the browser grades after ACES, which is punchier than Unreal's curve: the base adds ~+10% saturation / +6% contrast
		S.ColorSaturation = FVector4(G.R, G.G, G.B, G.Sat * 1.1f);
		S.ColorContrast = FVector4(1.f, 1.f, 1.f, G.Con * 1.06f);
		S.bOverride_VignetteIntensity = true; S.VignetteIntensity = G.Vig;
		S.bOverride_BloomIntensity = true; S.BloomIntensity = 0.3f + G.Bloom;
	}

	// the court: the mask shader with this theme's colours, the run-off in the surround colour
	FString C0 = L.Court0 ? L.Court0 : THEMES[0].C0, C1 = L.Court1 ? L.Court1 : THEMES[0].C1;
	if (!L.Court0) for (const FTheme& T : THEMES) if (CourtTheme == T.Id) { C0 = T.C0; C1 = T.C1; }
	const FLinearColor Inner = Srgb(*C0), Kitchen = OffsetL(Inner, 0.08f);
	FLinearColor Outer = Srgb(*C1);
	if (MapId == TEXT("beach")) Outer = Srgb(TEXT("#d9c29a"));
	UMaterialInterface* CourtM = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_CourtSurface.M_CourtSurface"));
	UMaterialInterface* TintM = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_Tinted.M_Tinted"));
	UMaterialInterface* NetM = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Dink/Materials/M_Net.M_Net"));   // the net as a cut-out
	ULevel* Lv = MapLevel ? MapLevel->GetLoadedLevel() : nullptr;
	if (!Lv) return;
	int32 NCourt = 0;
	for (AActor* A : Lv->Actors)
	{
		if (!A) continue;
		TArray<UStaticMeshComponent*> Comps;
		A->GetComponents(Comps);
		for (UStaticMeshComponent* C : Comps)
		{
			UMaterialInterface* Cur = C->GetMaterial(0);
			const FString Nm = Cur ? Cur->GetName() : FString();
			const FString MeshNm = C->GetStaticMesh() ? C->GetStaticMesh()->GetName() : FString();
			if (MeshNm.Contains(TEXT("Ceiling")) || Nm.Contains(TEXT("Ceiling"))) C->SetCastShadow(false);   // roofs (Wimbledon's canopy) never shade the court (maps.js)
			// blended surfaces (Wimbledon's lawn overlays WimGrassStripes / WimGrassWear): Nanite can't draw translucency,
			// so these draw as ordinary meshes, a centimetre over the lawn and in maps.js's order (stripes, then wear)
			if (Cur && IsTranslucentBlendMode(Cur->GetBlendMode()) && !Nm.StartsWith(TEXT("NetCord")) && !C->bDisallowNanite)
			{
				C->bDisallowNanite = true;
				C->SetTranslucentSortPriority(Nm.StartsWith(TEXT("WimGrassWear")) ? 2 : 1);
				if (Nm.StartsWith(TEXT("WimGrass"))) { if (C->Mobility != EComponentMobility::Movable) C->SetMobility(EComponentMobility::Movable); C->AddWorldOffset(FVector(0, 0, Nm.StartsWith(TEXT("WimGrassWear")) ? 1.2 : 0.8)); }
				C->MarkRenderStateDirty();
			}
			if (Nm.StartsWith(TEXT("CourtSurface")) && CourtM)
			{
				UMaterialInstanceDynamic* MI = UMaterialInstanceDynamic::Create(CourtM, this);
				MI->SetVectorParameterValue(TEXT("Main"), Inner);
				MI->SetVectorParameterValue(TEXT("Kitchen"), Kitchen);
				MI->SetVectorParameterValue(TEXT("Line"), Srgb(0xd9d9d3));
				C->SetMaterial(0, MI);
				NCourt++;
			}
			else if (Nm.StartsWith(TEXT("NetCord")) && NetM)
			{
				for (int32 S = 0; S < C->GetNumMaterials(); S++)
					if (UMaterialInterface* Mi = C->GetMaterial(S)) if (Mi->GetName().StartsWith(TEXT("NetCord"))) C->SetMaterial(S, NetM);
				C->SetCastShadow(true);
			}
			else if (Nm.StartsWith(TEXT("Apron")))
			{
				if (MapId == TEXT("gym")) { C->SetVisibility(false); continue; }   // painted straight onto the wooden floor
				if (TintM)
				{
					UMaterialInstanceDynamic* MI = UMaterialInstanceDynamic::Create(TintM, this);
					MI->SetVectorParameterValue(TEXT("Tint"), Outer);
					C->SetMaterial(0, MI);
				}
			}
		}
	}
	LastCourtS = -1;   // re-apply the court size (pieces are scaled from their recorded full-size transforms)
	CaptureWxBase(); ApplyWeather();   // the match's weather over the map's own lighting
	UE_LOG(LogTemp, Display, TEXT("DINK styled %s (court surfaces %d, theme %s)"), *MapId, NCourt, *CourtTheme);
}
