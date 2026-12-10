#include "DinkHUD.h"

#include "DinkMatch.h"
#include "CanvasItem.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "CanvasTypes.h"
#include "EngineUtils.h"
#include "Fonts/FontMeasure.h"
#include "Fonts/SlateFontInfo.h"
#include "Framework/Application/SlateApplication.h"
#include "GameFramework/PlayerController.h"
#include "Rendering/SlateRenderer.h"
#include "Styling/CoreStyle.h"

#include "pickle/sim.h"

using namespace pickle;

namespace
{
// the browser game's theme (index.html): lime accent, ink text on it, court-blue / navy panels
const FLinearColor Lime(0.66f, 1.f, 0.05f), Ink(0.01f, 0.012f, 0.03f), White = FLinearColor::White,
	Dim(0.78f, 0.82f, 0.9f, 0.85f), Faint(0.6f, 0.65f, 0.75f, 0.7f), Navy(0.008f, 0.014f, 0.04f), Lose(1.f, 0.32f, 0.32f);

FSlateFontInfo FontPx(float Px, bool bBold)
{
	// Slate font sizes are points at 96 dpi: pixels = points x 4 / 3
	// the engine's Roboto font asset (a runtime-cached composite font, the same one GEngine's medium font uses): with
	// the font object set the canvas rasterizes it at this size (a bare FCoreStyle font drew nothing on the canvas)
	static TWeakObjectPtr<const UFont> Roboto;
	if (!Roboto.IsValid()) Roboto = GEngine ? GEngine->GetMediumFont() : nullptr;
	const int32 Pt = FMath::Max(6, FMath::RoundToInt(Px * 0.75f));
	if (Roboto.IsValid()) return FSlateFontInfo(Roboto.Get(), Pt, bBold ? FName("Bold") : FName("Regular"));
	return FCoreStyle::GetDefaultFontStyle(bBold ? "Bold" : "Regular", Pt);
}
}

FVector2D ADinkHUD::Measure(const FString& S, float Px, bool bBold) const
{
	if (!FSlateApplication::IsInitialized()) return FVector2D(S.Len() * Px * 0.5f, Px);
	return FSlateApplication::Get().GetRenderer()->GetFontMeasureService()->Measure(S, FontPx(Px, bBold));
}

float ADinkHUD::Text(const FString& S, float X, float Y, float Px, FLinearColor Col, int32 Align, bool bBold, bool bShadow)
{
	if (S.IsEmpty() || !Canvas) return 0;
	const FVector2D Sz = Measure(S, Px, bBold);
	const float Px0 = Align == 1 ? X - Sz.X / 2 : Align == 2 ? X - Sz.X : X;
	FCanvasTextItem T(FVector2D(FMath::RoundToFloat(Px0), FMath::RoundToFloat(Y)), FText::FromString(S), FontPx(Px, bBold), Col);
	if (bShadow) T.EnableShadow(FLinearColor(0, 0, 0, 0.55f), FVector2D(FMath::Max(1.f, Px / 22), FMath::Max(1.f, Px / 22)));
	Canvas->DrawItem(T);
	return Sz.X;
}

void ADinkHUD::Box(float X, float Y, float W, float H, FLinearColor Col) { DrawRect(Col, X, Y, W, H); }

bool ADinkHUD::Button(float X, float Y, float W, float H, int32 Act)
{
	const FBox2D R(FVector2D(X, Y), FVector2D(X + W, Y + H));
	Buttons.Add({R, Act});
	return R.IsInside(Mouse);
}

int32 ADinkHUD::ButtonAt(const FVector2D& P) const
{
	for (const FButton& B : Buttons) if (B.R.IsInside(P)) return B.Act;
	return DinkAct::None;
}

// The title / results menu: a solid panel down the left (the court stays visible on the right), the logo or the
// result, the computer level as four buttons, one row per setting (click it or press its key), Play.
void ADinkHUD::DrawMenu(ADinkMatch* M, float SW, float SH, float K)
{
	const float PW = FMath::Min(SW, 820 * K), Fade = 260 * K;
	// the panel, fading out to the right
	Box(0, 0, PW, SH, FLinearColor(Navy.R, Navy.G, Navy.B, 0.985f));
	{
		const FLinearColor C0(Navy.R, Navy.G, Navy.B, 0.985f), C1(Navy.R, Navy.G, Navy.B, 0.f);
		auto Tri = [](FVector2D A, FLinearColor CA, FVector2D B, FLinearColor CB, FVector2D C, FLinearColor CC)
		{
			FCanvasUVTri T; T.V0_Pos = A; T.V1_Pos = B; T.V2_Pos = C; T.V0_Color = CA; T.V1_Color = CB; T.V2_Color = CC;
			T.V0_UV = T.V1_UV = T.V2_UV = FVector2D::ZeroVector; return T;
		};
		FCanvasTriangleItem G(Tri(FVector2D(PW, 0), C0, FVector2D(PW + Fade, 0), C1, FVector2D(PW + Fade, SH), C1), GWhiteTexture);
		G.TriangleList.Add(Tri(FVector2D(PW, 0), C0, FVector2D(PW + Fade, SH), C1, FVector2D(PW, SH), C0));
		G.BlendMode = SE_BLEND_Translucent;
		Canvas->DrawItem(G);
	}
	const float X = 90 * K, W = 640 * K;
	Box(X - 28 * K, 92 * K, 6 * K, 150 * K, Lime);   // the accent bar beside the logo / result

	float Y = 78 * K;
	if (M->Phase == EDinkPhase::Title)
	{
		const float LW = Text(TEXT("DINK!"), X, Y, 112 * K, Lime, 0, true, false);
		Text(TEXT("Pickleball"), X + LW + 18 * K, Y + 52 * K, 46 * K, White, 0, true, false);
		Text(TEXT("Unreal preview - you against the computer"), X + 2 * K, Y + 136 * K, 24 * K, Dim, 0, false, false);
	}
	else
	{
		const bool Won = M->Winner == 0;
		Text(Won ? TEXT("You win!") : TEXT("You lose"), X, Y + 4 * K, 96 * K, Won ? Lime : Lose, 0, true, false);
		const FString Score = Match.bestOf > 1
			? FString::Printf(TEXT("%s %d - %d %s in games"), *M->TeamName(0), Match.games[0], Match.games[1], *M->TeamName(1))
			: FString::Printf(TEXT("%s %d - %d %s"), *M->TeamName(0), Match.score[0], Match.score[1], *M->TeamName(1));
		Text(Score, X + 2 * K, Y + 132 * K, 28 * K, White, 0, false, false);
	}

	// computer level: four buttons (keys 1-4)
	Y = 300 * K;
	Text(TEXT("Computer level"), X, Y, 22 * K, Faint, 0, false, false);
	Y += 34 * K;
	const float G = 8 * K, BW = (W - 3 * G) / 4, BH = 62 * K;
	for (int32 I = 0; I < 4; I++)
	{
		const float BX = X + I * (BW + G);
		const bool On = I == M->DiffIndex, Hover = Button(BX, Y, BW, BH, DinkAct::Diff0 + I);
		Box(BX, Y, BW, BH, On ? Lime : FLinearColor(1, 1, 1, Hover ? 0.16f : 0.07f));
		Text(ADinkMatch::DiffName(I), BX + BW / 2, Y + 17 * K, 25 * K, On ? Ink : White, 1, true, false);
		Text(FString::FromInt(I + 1), BX + 8 * K, Y + 5 * K, 15 * K, On ? FLinearColor(Ink.R, Ink.G, Ink.B, 0.6f) : Faint, 0, false, false);
	}
	Y += BH + 26 * K;

	// one row per setting: [key] label ........ value
	const FString MapV = M->MapChoice == TEXT("random")
		? FString::Printf(TEXT("Random (%s)"), *ADinkMatch::MapName(M->MapId)) : ADinkMatch::MapName(M->MapChoice);
	struct FRow { const TCHAR* Key; const TCHAR* Label; FString Value; int32 Act; };
	const FRow Rows[] = {
		{TEXT("M"), TEXT("Venue"), MapV, DinkAct::Map},
		{TEXT("C"), TEXT("Court colours"), ADinkMatch::CourtName(M->CourtTheme), DinkAct::Court},
		{TEXT("F"), TEXT("Format"), M->bDoubles ? FString(TEXT("Doubles (with a partner)")) : FString(TEXT("Singles")), DinkAct::Format},
		{TEXT("B"), TEXT("Match"), M->BestOf > 1 ? FString(TEXT("Best of 3 games")) : FString(TEXT("One game to 11")), DinkAct::Match},
		{TEXT("G"), TEXT("Graphics"), ADinkMatch::GraphicsName(M->Graphics), DinkAct::Graphics},
		{TEXT("V"), TEXT("Sound"), ADinkMatch::SoundName(M->SoundLevel), DinkAct::Sound},
	};
	const float RH = 56 * K;
	for (const FRow& R : Rows)
	{
		const bool Hover = Button(X, Y, W, RH, R.Act);
		Box(X, Y, W, RH, FLinearColor(1, 1, 1, Hover ? 0.13f : 0.05f));
		const float C = 34 * K;
		Box(X + 12 * K, Y + (RH - C) / 2, C, C, FLinearColor(1, 1, 1, 0.88f));
		Text(R.Key, X + 12 * K + C / 2, Y + (RH - C) / 2 + 5 * K, 20 * K, Ink, 1, true, false);
		Text(R.Label, X + 62 * K, Y + 15 * K, 22 * K, Dim, 0, false, false);
		Text(R.Value, X + W - 18 * K, Y + 13 * K, 25 * K, White, 2, true, false);
		Y += RH + 7 * K;
	}

	// play
	Y += 16 * K;
	const float PH = 84 * K;
	const bool Hover = Button(X, Y, W, PH, DinkAct::Play);
	Box(X, Y + 6 * K, W, PH, FLinearColor(0.32f, 0.5f, 0.02f));   // the button's 3D bottom edge (index.html .btn)
	Box(X, Y, W, PH, Hover ? FLinearColor(0.8f, 1.f, 0.3f) : Lime);
	Text(M->Phase == EDinkPhase::Title ? TEXT("Play") : TEXT("Play again"), X + W / 2, Y + 19 * K, 40 * K, Ink, 1, true, false);
	Text(TEXT("Enter"), X + W - 20 * K, Y + 31 * K, 19 * K, FLinearColor(Ink.R, Ink.G, Ink.B, 0.55f), 2, false, false);
	Y += PH + 28 * K;

	Text(TEXT("Move with WASD and aim with the mouse."), X, Y, 19 * K, Faint, 0, false, false);
	Text(TEXT("Hold and release click or Space to hit: the longer, the harder."), X, Y + 27 * K, 19 * K, Faint, 0, false, false);
	Text(TEXT("Right-click = power shot, Q / E = curve, Esc = menu (here: quit)."), X, Y + 54 * K, 19 * K, Faint, 0, false, false);
}

void ADinkHUD::DrawHUD()
{
	Super::DrawHUD();
	Buttons.Reset();
	if (!MatchActor.IsValid())
		{ TActorIterator<ADinkMatch> It(GetWorld()); if (It) MatchActor = *It; }
	ADinkMatch* M = MatchActor.Get();
	if (!M || !Canvas) return;
	const float SW = Canvas->ClipX, SH = Canvas->ClipY, K = FMath::Min(SH / 1080.f, SW / 1500.f);   // sizes for a 1080p screen
	{ float MX = -1, MY = -1; if (PlayerOwner && PlayerOwner->GetMousePosition(MX, MY)) Mouse = FVector2D(MX, MY); }

	if (M->Phase == EDinkPhase::Title || M->Phase == EDinkPhase::Over) { DrawMenu(M, SW, SH, K); return; }

	// scoreboard (who serves: the lime square)
	const float BX = 30 * K, BY = 30 * K, BW = 540 * K, RH = 54 * K;
	Box(BX, BY, BW, RH * 2 + 10 * K, FLinearColor(Navy.R, Navy.G, Navy.B, 0.85f));
	Box(BX, BY, 5 * K, RH * 2 + 10 * K, Lime);
	for (int S = 0; S < 2; S++)
	{
		const float Y = BY + 5 * K + S * RH;
		if (Match.server == S) Box(BX + 18 * K, Y + RH / 2 - 7 * K, 14 * K, 14 * K, Lime);
		Text(S == 0 ? M->TeamName(0) : FString::Printf(TEXT("%s (%s)"), *M->TeamName(1), ADinkMatch::DiffName(M->DiffIndex)), BX + 46 * K, Y + 14 * K, 24 * K, White, 0, true, false);
		if (Match.bestOf > 1) Text(FString::FromInt(Match.games[S]), BX + BW - 96 * K, Y + 16 * K, 22 * K, Faint, 1, false, false);
		Text(FString::FromInt(Match.score[S]), BX + BW - 36 * K, Y + 6 * K, 36 * K, S == 0 ? Lime : White, 1, true, false);
	}
	Text(Match.bestOf > 1 ? FString::Printf(TEXT("Game %d of up to %d, to %d - games in grey"), Match.games[0] + Match.games[1] + 1, Match.bestOf, Match.target)
		: FString::Printf(TEXT("Game to %d"), Match.target), BX, BY + RH * 2 + 20 * K, 19 * K, Dim);

	// callout
	if (M->RealT < M->Msg.Until)
	{
		Text(M->Msg.Title, SW / 2, SH * 0.15f, 64 * K, M->Msg.Color, 1, true);
		Text(M->Msg.Sub, SW / 2, SH * 0.15f + 84 * K, 26 * K, White, 1);
	}

	// charge bar (rally) / serve bar with its green zone (SERVE_ZONE 0.55-0.7 of the fill)
	if (M->Charging())
	{
		const float W = 420 * K, H = 26 * K, X = SW / 2 - W / 2, Y = SH * 0.82f;
		const float L = FMath::Clamp(M->ChargeLevel(), 0.f, 1.f);
		Box(X - 4 * K, Y - 4 * K, W + 8 * K, H + 8 * K, FLinearColor(0, 0, 0, 0.6f));
		if (M->ChargeServe())
		{
			Box(X + W * float(SERVE_ZONE[0]), Y, W * float(SERVE_ZONE[1] - SERVE_ZONE[0]), H, FLinearColor(0.2f, 0.85f, 0.35f, 0.55f));
			Box(X, Y, W * L, H, L >= SERVE_ZONE[0] && L <= SERVE_ZONE[1] ? FLinearColor(0.3f, 1.f, 0.4f) : FLinearColor(0.3f, 0.85f, 1.f));
			Text(TEXT("Serve - let go in the green"), SW / 2, Y - 38 * K, 22 * K, White, 1, true);
		}
		else
		{
			Box(X, Y, W * L, H, FLinearColor::LerpUsingHSV(Lime, FLinearColor(1.f, 0.35f, 0.5f), L));
			Text(L >= 1 ? TEXT("Full power") : TEXT("Charge"), SW / 2, Y - 38 * K, 22 * K, White, 1, true);
		}
	}
	Text(TEXT("WASD move - mouse aim - hold / release click or Space to hit - right-click power - Q / E curve - Esc menu"),
		SW / 2, SH - 40 * K, 18 * K, Dim, 1);
}
