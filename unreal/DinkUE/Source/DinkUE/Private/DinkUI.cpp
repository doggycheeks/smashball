#include "DinkUI.h"

#include "CanvasItem.h"
#include "CanvasTypes.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Engine/Texture2D.h"
#include "Fonts/FontMeasure.h"
#include "Fonts/SlateFontInfo.h"
#include "Framework/Application/SlateApplication.h"
#include "Misc/Paths.h"
#include "Rendering/SlateRenderer.h"
#include "TextureResource.h"

namespace DinkUI
{
// Canvas colours are linear (it writes sRGB): the CSS colours are converted like any sRGB colour
FLinearColor Hex(uint32 RGB, float A)
{
	FLinearColor C(FColor((RGB >> 16) & 255, (RGB >> 8) & 255, RGB & 255));
	C.A = A;
	return C;
}
FLinearColor WithA(const FLinearColor& C, float A) { FLinearColor O = C; O.A = A; return O; }

const FLinearColor Accent = Hex(0xd4ff3a), AccentD = Hex(0x86b316), Accent2 = Hex(0x19d3ff), Pop = Hex(0xff3d8b), Ink = Hex(0x150f4a),
	Dim = Hex(0xc3bdf0), White = FLinearColor::White, Good = Hex(0x5ef08a), Bad = Hex(0xff5a7a);

// ---------------------------------------------------------------- fonts
static UFont* FontHead = nullptr;
static UFont* FontBody = nullptr;

static UFont* MakeFont(std::initializer_list<TPair<const TCHAR*, const TCHAR*>> Faces)
{
	UFont* F = NewObject<UFont>(GetTransientPackage());
	F->AddToRoot();
	F->FontCacheType = EFontCacheType::Runtime;
	FTypeface& T = F->GetMutableInternalCompositeFont().DefaultTypeface;
	for (const auto& P : Faces)
	{
		const FString Path = FPaths::ProjectContentDir() / TEXT("DinkRaw/Fonts") / P.Value;
		if (!FPaths::FileExists(Path)) UE_LOG(LogTemp, Warning, TEXT("DINK font missing: %s (run Tools/import_ui.py)"), *Path);
		T.AppendFont(P.Key, Path, EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
	}
	return F;
}

static void InitFonts()
{
	if (FontHead) return;
	FontHead = MakeFont({{TEXT("Bold"), TEXT("BarlowCondensed-BoldItalic.ttf")}, {TEXT("ExtraBold"), TEXT("BarlowCondensed-ExtraBoldItalic.ttf")},
		{TEXT("Black"), TEXT("BarlowCondensed-BlackItalic.ttf")}});
	FontBody = MakeFont({{TEXT("Medium"), TEXT("Barlow-Medium.ttf")}, {TEXT("SemiBold"), TEXT("Barlow-SemiBold.ttf")}, {TEXT("Bold"), TEXT("Barlow-Bold.ttf")}});
}

static FSlateFontInfo Info(EF F, float Px)
{
	InitFonts();
	static const FName N[6] = {"Bold", "ExtraBold", "Black", "Medium", "SemiBold", "Bold"};
	const int32 I = int32(F);
	// Slate sizes are points at 96 dpi: pixels = points x 4 / 3 (CSS font sizes are pixels)
	return FSlateFontInfo(I < 3 ? FontHead : FontBody, FMath::Max(5, FMath::RoundToInt(Px * 0.75f)), N[I]);
}

FVector2D Measure(const FString& S, EF F, float Px, float Track)
{
	if (S.IsEmpty()) return FVector2D(0, Px);
	FVector2D Sz(S.Len() * Px * 0.5f, Px);
	if (FSlateApplication::IsInitialized()) Sz = FSlateApplication::Get().GetRenderer()->GetFontMeasureService()->Measure(S, Info(F, Px));
	Sz.X += Track * (S.Len() - 1);
	return Sz;
}

float Text(UCanvas* C, const FString& S, float X, float Y, EF F, float Px, const FLinearColor& Col, int32 Align, float Track, float Shadow, const FLinearColor& ShadowCol)
{
	if (!C || S.IsEmpty()) return 0;
	const FVector2D Sz = Measure(S, F, Px, Track);
	float X0 = Align == 1 ? X - Sz.X / 2 : Align == 2 ? X - Sz.X : X;
	const FSlateFontInfo Fi = Info(F, Px);
	auto Draw = [&](const FString& Str, float At)
	{
		FCanvasTextItem T(FVector2D(FMath::RoundToFloat(At), FMath::RoundToFloat(Y)), FText::FromString(Str), Fi, Col);
		if (Shadow > 0) T.EnableShadow(ShadowCol, FVector2D(0, Shadow));
		C->DrawItem(T);
	};
	if (Track <= 0) Draw(S, X0);
	else
		for (int32 I = 0; I < S.Len(); I++)
		{
			const FString Ch = S.Mid(I, 1);
			Draw(Ch, X0);
			X0 += Measure(Ch, F, Px).X + Track;
		}
	return Sz.X;
}

// ---------------------------------------------------------------- shapes (one batched triangle list per shape)
static FCanvasUVTri Tri(const FVector2D& A, const FLinearColor& CA, const FVector2D& B, const FLinearColor& CB, const FVector2D& Cc, const FLinearColor& CC)
{
	FCanvasUVTri T;
	T.V0_Pos = A; T.V1_Pos = B; T.V2_Pos = Cc;
	T.V0_Color = CA; T.V1_Color = CB; T.V2_Color = CC;
	T.V0_UV = T.V1_UV = T.V2_UV = FVector2D::ZeroVector;
	return T;
}

static void DrawTris(UCanvas* C, const TArray<FCanvasUVTri>& L)
{
	if (!C || L.IsEmpty()) return;
	FCanvasTriangleItem I(L, GWhiteTexture);
	I.BlendMode = SE_BLEND_Translucent;
	C->DrawItem(I);
}

void Poly(UCanvas* C, const TArray<FVector2D>& P, const TArray<FLinearColor>& Col)
{
	if (P.Num() < 3) return;
	FVector2D Mid(0, 0); FLinearColor MC(0, 0, 0, 0);
	for (int32 I = 0; I < P.Num(); I++) { Mid += P[I]; MC += Col[I]; }
	Mid /= P.Num(); MC /= float(P.Num());
	TArray<FCanvasUVTri> L;
	for (int32 I = 0; I < P.Num(); I++) { const int32 J = (I + 1) % P.Num(); L.Add(Tri(Mid, MC, P[I], Col[I], P[J], Col[J])); }
	DrawTris(C, L);
}

void Rect(UCanvas* C, float X, float Y, float W, float H, const FLinearColor& Col) { Grad(C, X, Y, W, H, Col, Col, Col, Col); }

void Grad(UCanvas* C, float X, float Y, float W, float H, const FLinearColor& TL, const FLinearColor& TR, const FLinearColor& BR, const FLinearColor& BL)
{
	TArray<FCanvasUVTri> L;
	const FVector2D A(X, Y), B(X + W, Y), Cc(X + W, Y + H), D(X, Y + H);
	L.Add(Tri(A, TL, B, TR, Cc, BR)); L.Add(Tri(A, TL, Cc, BR, D, BL));
	DrawTris(C, L);
}

static FLinearColor Bilerp(const FLinearColor& TL, const FLinearColor& TR, const FLinearColor& BR, const FLinearColor& BL, float U, float V)
{
	return FMath::Lerp(FMath::Lerp(TL, TR, U), FMath::Lerp(BL, BR, U), V);
}

void Round(UCanvas* C, float X, float Y, float W, float H, float R, const FLinearColor& TL, const FLinearColor& TR, const FLinearColor& BR, const FLinearColor& BL)
{
	R = FMath::Clamp(R, 0.f, FMath::Min(W, H) / 2);
	TArray<FVector2D> P; TArray<FLinearColor> Col;
	const FVector2D Ctr[4] = {{X + W - R, Y + R}, {X + W - R, Y + H - R}, {X + R, Y + H - R}, {X + R, Y + R}};
	const float A0[4] = {-90, 0, 90, 180};
	const int32 Seg = R > 6 ? 6 : 2;
	for (int32 K = 0; K < 4; K++)
		for (int32 S = 0; S <= Seg; S++)
		{
			const float A = FMath::DegreesToRadians(A0[K] + 90.f * S / Seg);
			const FVector2D Pt = Ctr[K] + FVector2D(FMath::Cos(A), FMath::Sin(A)) * R;
			P.Add(Pt); Col.Add(Bilerp(TL, TR, BR, BL, (Pt.X - X) / W, (Pt.Y - Y) / H));
		}
	Poly(C, P, Col);
}

void Skew(UCanvas* C, float X, float Y, float W, float H, float Deg, const FLinearColor& Top, const FLinearColor& Bottom, float R)
{
	const float S = H * FMath::Tan(FMath::DegreesToRadians(Deg)) / 2;
	if (R <= 0)
	{
		TArray<FVector2D> P = {{X + S, Y}, {X + W + S, Y}, {X + W - S, Y + H}, {X - S, Y + H}};
		Poly(C, P, {Top, Top, Bottom, Bottom});
		return;
	}
	// rounded corners: the rounded box, sheared
	TArray<FVector2D> P; TArray<FLinearColor> Col;
	R = FMath::Min(R, FMath::Min(W, H) / 2);
	const FVector2D Ctr[4] = {{X + W - R, Y + R}, {X + W - R, Y + H - R}, {X + R, Y + H - R}, {X + R, Y + R}};
	const float A0[4] = {-90, 0, 90, 180};
	for (int32 K = 0; K < 4; K++)
		for (int32 Sg = 0; Sg <= 5; Sg++)
		{
			const float A = FMath::DegreesToRadians(A0[K] + 90.f * Sg / 5);
			FVector2D Pt = Ctr[K] + FVector2D(FMath::Cos(A), FMath::Sin(A)) * R;
			const float V = (Pt.Y - Y) / H;
			Pt.X += S * (1 - 2 * V);
			P.Add(Pt); Col.Add(FMath::Lerp(Top, Bottom, V));
		}
	Poly(C, P, Col);
}

void Circle(UCanvas* C, float CX, float CY, float R, const FLinearColor& Inner, const FLinearColor& Outer, float RY)
{
	if (RY < 0) RY = R;
	TArray<FCanvasUVTri> L;
	const int32 N = 40;
	for (int32 I = 0; I < N; I++)
	{
		const float A = 2 * PI * I / N, B = 2 * PI * (I + 1) / N;
		L.Add(Tri(FVector2D(CX, CY), Inner, FVector2D(CX + FMath::Cos(A) * R, CY + FMath::Sin(A) * RY), Outer, FVector2D(CX + FMath::Cos(B) * R, CY + FMath::Sin(B) * RY), Outer));
	}
	DrawTris(C, L);
}

void Ring(UCanvas* C, float CX, float CY, float RX, float RY, float Wd, const FLinearColor& Col)
{
	TArray<FCanvasUVTri> L;
	const int32 N = 64;
	for (int32 I = 0; I < N; I++)
	{
		const float A = 2 * PI * I / N, B = 2 * PI * (I + 1) / N;
		const FVector2D O1(CX + FMath::Cos(A) * RX, CY + FMath::Sin(A) * RY), O2(CX + FMath::Cos(B) * RX, CY + FMath::Sin(B) * RY);
		const FVector2D I1(CX + FMath::Cos(A) * (RX - Wd), CY + FMath::Sin(A) * (RY - Wd)), I2(CX + FMath::Cos(B) * (RX - Wd), CY + FMath::Sin(B) * (RY - Wd));
		L.Add(Tri(O1, Col, O2, Col, I2, Col)); L.Add(Tri(O1, Col, I2, Col, I1, Col));
	}
	DrawTris(C, L);
}

void Tex(UCanvas* C, UTexture2D* T, float X, float Y, float W, float H, bool bOpaque)
{
	if (!C || !T || !T->GetResource()) return;
	FCanvasTileItem I(FVector2D(X, Y), T->GetResource(), FVector2D(W, H), FLinearColor::White);
	I.BlendMode = bOpaque ? SE_BLEND_Opaque : SE_BLEND_Translucent;
	C->DrawItem(I);
}

// ---------------------------------------------------------------- the backdrop (index.html .backdrop), painted in sRGB
UTexture2D* Backdrop(int32 W, int32 H)
{
	static UTexture2D* Cached = nullptr;
	static FIntPoint CachedSz(0, 0);
	W = FMath::Clamp(W, 64, 2560); H = FMath::Clamp(H, 64, 1600);
	if (Cached && CachedSz == FIntPoint(W, H)) return Cached;

	struct FV { float R, G, B; };
	auto C3 = [](uint32 X) { return FV{((X >> 16) & 255) / 255.f, ((X >> 8) & 255) / 255.f, (X & 255) / 255.f}; };
	auto Over = [](FV& D, const FV& S, float A) { A = FMath::Clamp(A, 0.f, 1.f); D.R += (S.R - D.R) * A; D.G += (S.G - D.G) * A; D.B += (S.B - D.B) * A; };
	// a CSS linear-gradient position (0..1) along an angle (0deg = up, 90deg = right)
	auto LinT = [W, H](float Deg, float X, float Y)
	{
		const float A = FMath::DegreesToRadians(Deg), DX = FMath::Sin(A), DY = -FMath::Cos(A);
		const float L = FMath::Abs(W * DX) + FMath::Abs(H * DY);
		return ((X - W / 2.f) * DX + (Y - H / 2.f) * DY) / L + 0.5f;
	};
	auto Band = [](float T, float A, float B, float Px) { return FMath::Clamp((T - A) * Px + 0.5f, 0.f, 1.f) - FMath::Clamp((T - B) * Px + 0.5f, 0.f, 1.f); };
	const FV Stops[4] = {C3(0x2443e0), C3(0x3a2bd0), C3(0x5a1fb8), C3(0x7d1a9e)};
	const float At[4] = {0, 0.35f, 0.7f, 1};
	struct FRad { float CX, CY, RX, RY, A, End; FV Col; };
	const FRad Rads[3] = {   // bottom of the CSS list first (it is drawn first)
		{-0.05f, 0.15f, 0.5f, 0.6f, 0.65f, 0.7f, C3(0x3c5aff)},
		{1.0f, -0.05f, 0.55f, 0.65f, 0.45f, 0.65f, C3(0x19d3ff)},
		{0.5f, 1.2f, 0.75f, 0.55f, 0.55f, 0.7f, C3(0xff3d8b)}};
	const float Dot = 20.f * H / 1000.f;   // the halftone grid (20 CSS px)
	const float L104 = FMath::Abs(W * FMath::Sin(FMath::DegreesToRadians(104.f))) + FMath::Abs(H * FMath::Cos(FMath::DegreesToRadians(104.f)));

	TArray<FColor> Px; Px.SetNumUninitialized(W * H);
	for (int32 Y = 0; Y < H; Y++)
		for (int32 X = 0; X < W; X++)
		{
			const float FX = X + 0.5f, FY = Y + 0.5f;
			const float T = FMath::Clamp(LinT(160.f, FX, FY), 0.f, 1.f);
			int32 K = 0; while (K < 2 && T > At[K + 1]) K++;
			const float U = (T - At[K]) / (At[K + 1] - At[K]);
			FV D{FMath::Lerp(Stops[K].R, Stops[K + 1].R, U), FMath::Lerp(Stops[K].G, Stops[K + 1].G, U), FMath::Lerp(Stops[K].B, Stops[K + 1].B, U)};
			for (const FRad& R : Rads)
			{
				const float DX = (FX / W - R.CX) / R.RX, DY = (FY / H - R.CY) / R.RY;
				Over(D, R.Col, R.A * (1 - FMath::Sqrt(DX * DX + DY * DY) / R.End));
			}
			// ::before: white dots (1.2 -> 1.8 px) every 20 px, masked in toward the bottom right
			const float M = FMath::Clamp((LinT(115.f, FX, FY) - 0.4f) / 0.55f, 0.f, 1.f);
			if (M > 0)
			{
				const float S = Dot / 20.f;
				const float DX = FMath::Fmod(FX, Dot) - Dot / 2, DY = FMath::Fmod(FY, Dot) - Dot / 2;
				const float Dd = FMath::Sqrt(DX * DX + DY * DY);
				Over(D, FV{1, 1, 1}, 0.2f * M * FMath::Clamp((1.8f * S - Dd) / (0.6f * S), 0.f, 1.f));
			}
			// ::after: court-line stripes at 104 deg
			const float T104 = LinT(104.f, FX, FY);
			Over(D, FV{1, 1, 1}, 0.08f * Band(T104, 0.66f, 0.71f, L104) + 0.06f * Band(T104, 0.73f, 0.742f, L104));
			Over(D, C3(0xd4ff3a), 0.08f * Band(T104, 0.09f, 0.095f, L104));
			Px[Y * W + X] = FColor(uint8(FMath::Clamp(D.R, 0.f, 1.f) * 255.f + 0.5f), uint8(FMath::Clamp(D.G, 0.f, 1.f) * 255.f + 0.5f), uint8(FMath::Clamp(D.B, 0.f, 1.f) * 255.f + 0.5f), 255);
		}

	UTexture2D* T = UTexture2D::CreateTransient(W, H, PF_B8G8R8A8);
	if (!T) return Cached;
	T->SRGB = true;
	T->Filter = TF_Bilinear;
	void* Data = T->GetPlatformData()->Mips[0].BulkData.Lock(LOCK_READ_WRITE);
	FMemory::Memcpy(Data, Px.GetData(), Px.Num() * sizeof(FColor));
	T->GetPlatformData()->Mips[0].BulkData.Unlock();
	T->UpdateResource();
	if (Cached) Cached->RemoveFromRoot();
	T->AddToRoot();
	Cached = T; CachedSz = FIntPoint(W, H);
	return T;
}
}
