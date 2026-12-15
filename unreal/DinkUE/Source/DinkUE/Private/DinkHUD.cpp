#include "DinkHUD.h"

#include "DinkMatch.h"
#include "DinkUI.h"
#include "DinkWhatsNew.h"
#include "DinkItemPics.h"
#include "CanvasItem.h"
#include "Engine/Canvas.h"
#include "Engine/TextureRenderTarget2D.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "TextureResource.h"

#include "pickle/sim.h"
#include "pickle/game/profile.h"
#include "pickle/game/survival.h"
#include "pickle/game/career.h"
#include "pickle/game/ranking.h"
#include "pickle/game/tutorial.h"
#include "pickle/game/replay.h"
#include "pickle/game/packs.h"
#include "pickle/game/shop.h"

using namespace DinkUI;

namespace
{
const FLinearColor Shade = Hex(0x0a0432, 0.45f);   // rgba(10,4,50,.45): the theme's drop shadows / 3D edges
const FLinearColor Well = Hex(0x0c0830, 0.5f);     // --well
FString Up(const FString& S) { return S.ToUpper(); }
// packs.js LOCK_SVG: a small padlock, centred on (X, Y), S tall
void Padlock(UCanvas* C, float X, float Y, float S, const FLinearColor& Col)
{
	Ring(C, X, Y - S * 0.12f, S * 0.24f, S * 0.27f, S * 0.11f, Col);
	Round(C, X - S * 0.36f, Y - S * 0.06f, S * 0.72f, S * 0.54f, S * 0.12f, Col);
}
// the level of the match being played (career / Survival pick their own, not the quick match setting)
FString MatchDiff()
{
	const std::string& D = pickle::Sim.cfg.diff;
	return D == "easy" ? TEXT("Rookie") : D == "medium" ? TEXT("Amateur") : D == "hard" ? TEXT("Pro") : D == "legend" ? TEXT("Legend") : TEXT("Legend+");
}

// the browser's venue names (settings.js OPTS.map)
FString VenueName(const FString& Id)
{
	if (Id == TEXT("park")) return TEXT("Sunnyside Park \u00b7 Day");
	if (Id == TEXT("rooftop")) return TEXT("Downtown Rooftop \u00b7 Sunset");
	if (Id == TEXT("stadium")) return TEXT("Tournament Stadium \u00b7 Night");
	if (Id == TEXT("beach")) return TEXT("Beach Court \u00b7 Golden Hour");
	if (Id == TEXT("gym")) return TEXT("Indoor Gym");
	if (Id == TEXT("wimbledon")) return TEXT("Wimbledon \u00b7 Grass");
	return TEXT("Random");
}

// words onto lines no wider than MaxW
TArray<FString> WrapText(const FString& S, EF F, float Px, float MaxW)
{
	TArray<FString> Words, Lines; S.ParseIntoArray(Words, TEXT(" "));
	FString Cur;
	for (const FString& W : Words)
	{
		const FString T = Cur.IsEmpty() ? W : Cur + TEXT(" ") + W;
		if (!Cur.IsEmpty() && Measure(T, F, Px).X > MaxW) { Lines.Add(Cur); Cur = W; } else Cur = T;
	}
	if (!Cur.IsEmpty()) Lines.Add(Cur);
	return Lines;
}

const TCHAR* TABS[5] = {TEXT("Multiplayer"), TEXT("Practice"), TEXT("Customize"), TEXT("Shop"), TEXT("Career stats")};
const TCHAR* TAB_ABOUT[5] = {
	TEXT("Quick match and ranked against other players, lobbies for up to four, friend codes, friends and spectating."),
	TEXT("The tutorial, free practice with the ball machine, a rally practice match and Target Practice."),
	TEXT("Your athlete: body, hair, outfit, shoes, paddle, ball, effects, signature move and personality."),
	TEXT("Spend the coins you win on cosmetics: four daily deals and the full catalogue."),
	TEXT("Your record, ranked 1v1 / 2v2, career trophies, match history and your account.")};
}

bool ADinkHUD::Button(float X, float Y, float W, float H, int32 Act)
{
	const FBox2D R(FVector2D(X, Y), FVector2D(X + W, Y + H));
	Buttons.Add({R, Act});
	return R.IsInside(Mouse);
}

int32 ADinkHUD::ButtonAt(const FVector2D& P) const
{
	for (int32 I = Buttons.Num() - 1; I >= 0; I--) if (Buttons[I].R.IsInside(P)) return Buttons[I].Act;   // the last drawn is on top
	return DinkAct::None;
}

// ------------------------------------------------------------------ the top bar (index.html #topNav + #profCard)
void ADinkHUD::TopBar(ADinkMatch* M)
{
	const float H = 68 * K;
	Button(0, 0, SW, H, DinkAct::None);   // (a page scrolled under the bar: its hidden buttons don't take the clicks)
	const float BA = M->Phase == EDinkPhase::Title && M->PageScroll > 0 ? 0.3f : 0.f;
	Grad(Canvas, 0, 0, SW, H, Hex(0x0e0840, 0.72f + BA * 0.8f), Hex(0x0e0840, 0.72f + BA * 0.8f), Hex(0x0e0840, 0.38f + BA * 1.6f), Hex(0x0e0840, 0.38f + BA * 1.6f));
	DinkUI::Rect(Canvas, 0, H - 1, SW, 1, WithA(White, 0.1f));

	// logo: the ball, DINK!, PICKLEBALL (clicks go to the lobby)
	const float LX = 24 * K;
	Button(LX, 10 * K, 190 * K, 48 * K, DinkAct::Go + int32(EDinkScreen::Home));
	Circle(Canvas, LX + 13 * K, 37 * K, 13 * K, Hex(0x2e3a10, 0.45f), Hex(0x2e3a10, 0.f));
	Circle(Canvas, LX + 13 * K, 34 * K, 13 * K, Hex(0xe6ff7a), Accent);
	Circle(Canvas, LX + 9 * K, 30 * K, 5 * K, WithA(White, 0.7f), WithA(White, 0.f));
	const float DW = Text(Canvas, TEXT("DINK!"), LX + 35 * K, 18 * K, EF::HeadBlack, 30 * K, Accent, 0, 0.5f * K, 3 * K);
	Text(Canvas, TEXT("PICKLEBALL"), LX + 35 * K + DW + 9 * K, 31 * K, EF::HeadX, 13 * K, White, 0, 2.5f * K);

	// tabs: Lobby, the five not built yet, the gear (Settings)
	float X = 240 * K;
	const bool Lobby = M->Phase == EDinkPhase::Title;
	struct FTab { FString Label; int32 Act; bool On; };
	TArray<FTab> Tabs;
	Tabs.Add({TEXT("LOBBY"), DinkAct::Go + int32(EDinkScreen::Home), Lobby && M->Screen == EDinkScreen::Home});
	for (int32 I = 0; I < 5; I++) Tabs.Add({Up(TABS[I]), DinkAct::Tab + I, Lobby && (I == 0 ? (M->Screen == EDinkScreen::Multi || M->Screen == EDinkScreen::Local) : I == 2 ? M->Screen == EDinkScreen::Customize : I == 1 ? M->Screen == EDinkScreen::Practice : I == 4 ? M->Screen == EDinkScreen::Stats : I == 3 ? M->Screen == EDinkScreen::Shop : M->Screen == EDinkScreen::Soon && M->SoonTab == I)});
	const float Px = 20 * K, PadX = 18 * K, TH = 40 * K, TY = 14 * K;
	for (const FTab& Tb : Tabs)
	{
		const float W = Measure(Tb.Label, EF::HeadX, Px, 0.6f * K).X + 2 * PadX;
		const bool Hv = Button(X, TY, W, TH, Tb.Act);
		if (Tb.On) { Skew(Canvas, X, TY + 4 * K, W, TH, 12, AccentD, AccentD, 6 * K); Skew(Canvas, X, TY, W, TH, 12, Accent, Accent, 6 * K); }
		else if (Hv) Skew(Canvas, X, TY, W, TH, 12, WithA(White, 0.12f), WithA(White, 0.12f), 6 * K);
		Text(Canvas, Tb.Label, X + W / 2, TY + 9 * K, EF::HeadX, Px, Tb.On ? Ink : WithA(White, Hv ? 1.f : 0.78f), 1, 0.6f * K);
		X += W + 4 * K;
	}
	// the gear
	{
		const float W = 46 * K, CX = X + W / 2, CY = TY + TH / 2;
		const bool On = Lobby && M->Screen == EDinkScreen::Settings, Hv = Button(X, TY, W, TH, DinkAct::Go + int32(EDinkScreen::Settings));
		if (On) { Skew(Canvas, X, TY + 4 * K, W, TH, 12, AccentD, AccentD, 6 * K); Skew(Canvas, X, TY, W, TH, 12, Accent, Accent, 6 * K); }
		else if (Hv) Skew(Canvas, X, TY, W, TH, 12, WithA(White, 0.12f), WithA(White, 0.12f), 6 * K);
		const FLinearColor G = On ? Ink : WithA(White, Hv ? 1.f : 0.85f);
		for (int32 I = 0; I < 8; I++)
		{
			const float A = I * PI / 4, Ca = FMath::Cos(A), Sa = FMath::Sin(A), R0 = 6 * K, R1 = 10.5f * K, Hw = 2.2f * K;
			Poly(Canvas, {{CX + Ca * R0 - Sa * Hw, CY + Sa * R0 + Ca * Hw}, {CX + Ca * R1 - Sa * Hw, CY + Sa * R1 + Ca * Hw}, {CX + Ca * R1 + Sa * Hw, CY + Sa * R1 - Ca * Hw},
				{CX + Ca * R0 + Sa * Hw, CY + Sa * R0 - Ca * Hw}}, {G, G, G, G});
		}
		Ring(Canvas, CX, CY, 7.5f * K, 7.5f * K, 3.2f * K, G);
	}

	// profile card (a new player's numbers: the Unreal version has no progress yet) and the coin pill
	const float PW = FMath::Min(290 * K, SW * 0.3f), PX = SW - 20 * K - PW, PY = 8 * K, PH = 52 * K;
	Round(Canvas, PX, PY + 4 * K, PW, PH, 14 * K, Shade);
	Round(Canvas, PX, PY, PW, PH, 14 * K, WithA(White, 0.16f), WithA(White, 0.16f), WithA(White, 0.07f), WithA(White, 0.07f));
	Round(Canvas, PX + 6 * K, PY + 6 * K, 40 * K, 40 * K, 10 * K, Hex(0x5ec4ad));
	Circle(Canvas, PX + 26 * K, PY + 26 * K, 11 * K, Accent, Hex(0xa8d630));
	Text(Canvas, TEXT("PLAYER"), PX + 58 * K, PY + 6 * K, EF::HeadBlack, 19 * K, White, 0, 0.4f * K);
	const pickle::Level Lv = pickle::levelOf(M->Xp);
	const float IW = Text(Canvas, FString::Printf(TEXT("Level %d \u00b7 "), Lv.level), PX + 58 * K, PY + 27 * K, EF::BodySemi, 11.5f * K, Dim);
	const float BW = Text(Canvas, TEXT("Bronze"), PX + 58 * K + IW, PY + 27 * K, EF::BodySemi, 11.5f * K, Hex(0xe0975a));
	Text(Canvas, TEXT(" \u00b7 500 ELO"), PX + 58 * K + IW + BW, PY + 27 * K, EF::BodySemi, 11.5f * K, Dim);
	Round(Canvas, PX + 58 * K, PY + 44 * K, PW - 76 * K, 5 * K, 2.5f * K, Well);
	Round(Canvas, PX + 58 * K, PY + 44 * K, FMath::Max(5 * K, (PW - 76 * K) * float(FMath::Clamp(Lv.into / FMath::Max(1.0, Lv.need), 0.0, 1.0))), 5 * K, 2.5f * K, Accent);
	const float CW = (52 + 9 * FString::FromInt(M->Coins).Len()) * K, CXp = PX - 14 * K - CW;
	Round(Canvas, CXp, 17 * K, CW, 34 * K, 17 * K, Hex(0x0a0432, 0.45f));
	Circle(Canvas, CXp + 18 * K, 34 * K, 10 * K, Hex(0xfff6b8), Hex(0xc98a10));
	Text(Canvas, FString::FromInt(M->Coins), CXp + 34 * K, 24 * K, EF::BodyBold, 16 * K, White);
}

// ------------------------------------------------------------------ the lobby (index.html #sHome)
void ADinkHUD::Home(ADinkMatch* M)
{
	// the stage: spotlight beam, glowing floor disc, your athlete (the stage capture)
	const float CX = SW / 2, Top = 68 * K;
	{
		const float BW = FMath::Min(460 * K, SW * 0.37f), BH = SH - Top + 20 * K;
		const FLinearColor B0 = WithA(White, 0.2f), B1 = WithA(White, 0.04f), B2 = WithA(White, 0.f);
		const float Y0 = Top - 30 * K, Y1 = Y0 + BH * 0.7f, Y2 = Y0 + BH;
		auto Xat = [&](float Y, float S) { const float V = (Y - Y0) / BH; return CX + S * BW * (0.12f + 0.38f * V); };
		Poly(Canvas, {{Xat(Y0, -1), Y0}, {Xat(Y0, 1), Y0}, {Xat(Y1, 1), Y1}, {Xat(Y1, -1), Y1}}, {B0, B0, B1, B1});
		Poly(Canvas, {{Xat(Y1, -1), Y1}, {Xat(Y1, 1), Y1}, {Xat(Y2, 1), Y2}, {Xat(Y2, -1), Y2}}, {B1, B1, B2, B2});
	}
	Stage(M);

	// the cards down the left (index.html .hCard: gradient, 3D edge, sheen stripe)
	pickle::Json Car = pickle::Json::obj({{"done", pickle::Json::array()}, {"trophies", pickle::Json::array()}});
	for (const FString& D : M->CareerDone) Car["done"].push(pickle::Json(std::string(TCHAR_TO_UTF8(*D))));
	int32 CurT = 0; while (CurT < int32(pickle::TOURS.size()) - 1 && pickle::tourDone(Car, CurT)) CurT++;
	const int32 CurI = pickle::tourNext(Car, CurT);
	struct FCard { uint32 G0, G1; FString Kick, Big, Small, Small2; int32 Icon; float Bar; int32 Segs; };
	const FCard Cards[] = {
		{0xffd23d, 0xff8a1f, TEXT("DAILY COINS"), M->CoinDay == ADinkMatch::Today() ? TEXT("CLAIMED") : TEXT("CLAIM 50"),
			M->CoinDay == ADinkMatch::Today() ? TEXT("Come back tomorrow for 50 more") : TEXT("Free coins every day: click to claim"), TEXT(""), 1, -1, 0},
		{0xff4f9a, 0x7b2cf0, TEXT("RANKED \u00b7 500 ELO"), TEXT("BRONZE"), TEXT("Placement: 10 games left"), TEXT(""), 2, 0.f, 0},
		{0xffb020, 0xff4d5a, FString::Printf(TEXT("CAREER \u00b7 TOUR %d OF 5"), CurT + 1), FString(UTF8_TO_TCHAR(pickle::TOURS[CurT].name)).ToUpper(),
			CurI >= 0 ? FString::Printf(TEXT("Next: %s vs %s"), UTF8_TO_TCHAR(pickle::TOURS[CurT].matches[CurI].round), UTF8_TO_TCHAR(pickle::TOURS[CurT].matches[CurI].opp)) : FString(TEXT("Every tour won: champion!")),
			TEXT(""), 0, -1, int32(pickle::TOURS[CurT].matches.size())},
		{0x17c4ff, 0x2a52e8, FString::Printf(TEXT("WHAT'S NEW \u00b7 v%s"), *ADinkMatch::Version()), FString(DinkNews()[0].Title).ToUpper(), TEXT("See what's new in this version"), TEXT(""), 0, -1, 0},
		{0x2bd68f, 0x0b8f86, TEXT("ONLINE PLAY"), TEXT("FRIENDS"), TEXT("See who's playing and watch their matches"), TEXT(""), 3, -1, 0}};
	float Y = 92 * K;
	const float X = 40 * K, W = FMath::Min(330 * K, SW * 0.24f);
	int32 Ci = 0;
	for (const FCard& C : Cards)
	{
		const bool Two = !C.Small2.IsEmpty(), Bar = C.Bar >= 0 || C.Segs > 0;
		const float H = (Two ? 112 : 92) * K + (Bar ? 16 * K : 0);
		const bool Hv = Button(X, Y, W, H, Ci == 0 ? DinkAct::Daily : Ci == 2 ? DinkAct::Go + int32(EDinkScreen::Career) : Ci == 3 ? DinkAct::News : DinkAct::Soon + Ci); Ci++;
		const float Ly = Hv ? -3 * K : 0;
		Round(Canvas, X, Y + 5 * K + Ly * 0.3f, W, H, 16 * K, Shade);
		const FLinearColor A = Hex(C.G0), B = Hex(C.G1), Mid = FMath::Lerp(A, B, 0.5f);
		Round(Canvas, X, Y + Ly, W, H, 16 * K, A, Mid, B, Mid);
		// the sheen stripe (104 deg, 62-68% of the width)
		const float S = H * FMath::Tan(FMath::DegreesToRadians(14.f)) / 2;
		Poly(Canvas, {{X + W * 0.62f + S, Y + Ly}, {X + W * 0.68f + S, Y + Ly}, {X + W * 0.68f - S, Y + Ly + H}, {X + W * 0.62f - S, Y + Ly + H}},
			{WithA(White, 0.13f), WithA(White, 0.13f), WithA(White, 0.13f), WithA(White, 0.13f)});
		float TX = X + 16 * K;
		if (C.Icon)
		{
			const float IX = X + 47 * K, IY = Y + Ly + H / 2;
			if (C.Icon == 1) { Circle(Canvas, IX, IY, 24 * K, Hex(0xfff6b8), Hex(0xd99a12)); Ring(Canvas, IX, IY, 24 * K, 24 * K, 1.5f * K, Hex(0xa86a06)); }
			else if (C.Icon == 2) { Circle(Canvas, IX, IY, 27 * K, Hex(0x6b3c1c), Hex(0x3a1d0c)); Circle(Canvas, IX, IY, 21 * K, Hex(0xf0b47a), Hex(0xa8663a));
				for (int32 D = 0; D < 9; D++) Circle(Canvas, IX + FMath::Cos(D * 2.4f) * 11 * K * FMath::Sqrt(D / 9.f + 0.1f), IY + FMath::Sin(D * 2.4f) * 11 * K * FMath::Sqrt(D / 9.f + 0.1f), 2.2f * K, Hex(0x5a3014, 0.8f), Hex(0x5a3014, 0.6f)); }
			else { Circle(Canvas, IX, IY, 7 * K, Hex(0xb9ffd8), Hex(0xb9ffd8, 0.f)); }
			if (C.Icon != 3) TX = X + 92 * K;
		}
		float TY = Y + Ly + 16 * K;
		if (C.Icon == 3) Circle(Canvas, TX + 4 * K, TY + 8 * K, 4.5f * K, Hex(0xb9ffd8), Hex(0xb9ffd8, 0.6f));
		Text(Canvas, C.Kick, TX + (C.Icon == 3 ? 14 * K : 0), TY, EF::HeadX, 13 * K, WithA(White, 0.85f), 0, 1.2f * K);
		TY += 18 * K;
		Text(Canvas, C.Big, TX, TY, EF::HeadBlack, 28 * K, White, 0, 0, 2 * K, Hex(0x0a0432, 0.35f));
		TY += 34 * K;
		Text(Canvas, C.Small, TX, TY, EF::BodySemi, 13 * K, WithA(White, 0.9f));
		if (Two) { TY += 17 * K; Text(Canvas, C.Small2, TX, TY, EF::BodySemi, 13 * K, WithA(White, 0.9f)); }
		if (C.Bar >= 0) { Round(Canvas, TX, TY + 24 * K, X + W - 16 * K - TX, 7 * K, 3.5f * K, Hex(0x0a0432, 0.4f)); }
		if (C.Segs > 0)
		{
			const float SW2 = (X + W - 16 * K - TX - (C.Segs - 1) * 5 * K) / C.Segs;
			for (int32 I = 0; I < C.Segs; I++) Round(Canvas, TX + I * (SW2 + 5 * K), TY + 24 * K, SW2, 5 * K, 2.5f * K, pickle::careerWon(Car, CurT, I) ? Accent : Hex(0x0a0432, 0.35f));
		}
		Y += H + 12 * K;
	}

	// PLAY (index.html .hpPlay: skewed lime slab with a 3D edge and a sheen that sweeps across now and then)
	const float PW = FMath::Min(360 * K, SW * 0.26f), PH = 106 * K, PX = SW - 40 * K - PW, PY = SH - 40 * K - PH;
	const bool Hv = Button(PX - 10 * K, PY, PW + 20 * K, PH + 8 * K, DinkAct::Go + int32(EDinkScreen::Play));
	const float L = Hv ? -3 * K : 0;
	Skew(Canvas, PX, PY + 8 * K + L * 0.4f, PW, PH, 10, AccentD, AccentD, 14 * K);
	Skew(Canvas, PX, PY + L, PW, PH * 0.52f, 10, Hex(0xefff8a), Accent, 14 * K);
	Skew(Canvas, PX - PH * 0.52f * 0.0f, PY + L + PH * 0.5f, PW, PH * 0.5f, 10, Accent, Hex(0xb6e01e), 0);
	{
		// the sheen: a light band crossing every 4.5 s
		const float Ph = FMath::Fmod(Time, 4.5f) / 4.5f;
		if (Ph > 0.7f)
		{
			const float U = (Ph - 0.7f) / 0.3f, BX = PX - 60 * K + U * (PW + 120 * K), S = PH * FMath::Tan(FMath::DegreesToRadians(24.f)) / 2;
			const float X0 = FMath::Clamp(BX, PX + 10 * K, PX + PW - 10 * K), X1 = FMath::Clamp(BX + 30 * K, PX + 10 * K, PX + PW - 10 * K);
			if (X1 > X0) Poly(Canvas, {{X0 + S, PY + L}, {X1 + S, PY + L}, {X1 - S, PY + L + PH}, {X0 - S, PY + L + PH}},
				{WithA(White, 0.5f), WithA(White, 0.5f), WithA(White, 0.f), WithA(White, 0.f)});
		}
	}
	Text(Canvas, TEXT("PLAY"), PX + PW / 2, PY + L + 6 * K, EF::HeadBlack, 84 * K, Ink, 1, 2 * K);

	{   // the version label (index.html #version): a click opens What's new
		const FString VL = FString::Printf(TEXT("UNREAL PREVIEW v%s \u00b7 DINK! PICKLEBALL \u00b7 WHAT'S NEW"), *ADinkMatch::Version());
		const FVector2D VS = Measure(VL, EF::HeadX, 13 * K, 1 * K);
		const bool Hv = Button(12 * K, SH - 34 * K, VS.X + 12 * K, 26 * K, DinkAct::News);
		Text(Canvas, VL, 18 * K, SH - 28 * K, EF::HeadX, 13 * K, Hv ? Accent : WithA(White, 0.7f), 0, 1 * K);
	}
}

// the floor disc under your athlete and the athlete itself (the stage capture, drawn through M_Stage)
void ADinkHUD::Stage(ADinkMatch* M)
{
	const float CX = M->StageRect.GetSize().X > 0 ? float(M->StageRect.GetCenter().X) : SW / 2, DY = SH * 0.867f, RX = FMath::Min(220 * K, SW * 0.14f), RY = RX / 3.6f * 2;
	Circle(Canvas, CX, DY, RX * 1.35f, WithA(Accent2, 0.3f), WithA(Accent2, 0.f), RY * 1.45f);
	Circle(Canvas, CX, DY, RX, WithA(White, 0.5f), WithA(Accent, 0.18f), RY);
	Ring(Canvas, CX, DY, RX + 10 * K, RY + 10 * K, 7 * K, WithA(Accent, 0.12f));
	Ring(Canvas, CX, DY, RX + 3 * K, RY + 3 * K, 3 * K, WithA(Accent, 0.6f));
	if (M->StageRT && M->StageRT->GetResource() && M->StageRect.GetSize().X > 0)
	{
		const FBox2D& R = M->StageRect;
		if (M->StageMat)   // the capture's alpha is 1 - coverage: M_Stage flips it
		{
			FCanvasTileItem It(R.Min, M->StageMat->GetRenderProxy(), R.GetSize());
			Canvas->DrawItem(It);
		}
	}

}

// ------------------------------------------------------------------ page parts (index.html .back, .pageTitle, h3, .seg)
float ADinkHUD::ScrollPage(ADinkMatch* M, int32 Key)
{
	if (ScrollFor >= 0 && Key != ScrollFor) M->PageScroll = 0;
	ScrollFor = Key;
	return M->PageScroll * K;
}

void ADinkHUD::ScrollEnd(ADinkMatch* M, float Bottom, float X, float W)
{
	M->PageScrollMax = FMath::Max(0.f, (Bottom + M->PageScroll * K - (SH - 28 * K)) / K);
	M->PageScroll = FMath::Clamp(M->PageScroll, 0.f, M->PageScrollMax);
	if (M->PageScroll >= M->PageScrollMax - 1) return;
	// more below: a fade at the bottom + a small pill
	Grad(Canvas, X - 10 * K, SH - 90 * K, W + 20 * K, 90 * K, Hex(0x2a1a8a, 0.f), Hex(0x2a1a8a, 0.f), Hex(0x2a1a8a, 0.85f), Hex(0x2a1a8a, 0.85f));
	const FString L = TEXT("SCROLL FOR MORE");
	const float PW = Measure(L, EF::HeadX, 13 * K, 1 * K).X + 46 * K, PH = 28 * K, PX = X + W / 2 - PW / 2, PY = SH - 44 * K;
	Round(Canvas, PX, PY, PW, PH, 14 * K, Hex(0x0e0840, 0.8f));
	const float AX = PX + 20 * K, AY = PY + PH / 2 + 2 * K;
	Poly(Canvas, {{AX - 6 * K, AY - 4 * K}, {AX + 6 * K, AY - 4 * K}, {AX, AY + 3 * K}}, {Accent, Accent, Accent});
	Text(Canvas, L, AX + 14 * K, PY + 7 * K, EF::HeadX, 13 * K, White, 0, 1 * K);
}

float ADinkHUD::PageHead(const FString& Title, int32 BackAct, float YOff)
{
	const float X = 72 * K, Y = 90 * K - YOff, W = 84 * K, H = 30 * K;
	const bool Hv = Button(X - 4 * K, Y, W + 8 * K, H, BackAct);
	Skew(Canvas, X, Y, W, H, 12, WithA(White, Hv ? 0.24f : 0.14f), WithA(White, Hv ? 0.24f : 0.14f), 5 * K);
	// the arrow
	const float AX = X + 16 * K, AY = Y + H / 2;
	Poly(Canvas, {{AX - 6 * K, AY}, {AX - 1 * K, AY - 5 * K}, {AX - 1 * K, AY + 5 * K}}, {White, White, White});
	DinkUI::Rect(Canvas, AX - 2 * K, AY - 1.2f * K, 8 * K, 2.4f * K, White);
	Text(Canvas, TEXT("BACK"), AX + 12 * K, Y + 6 * K, EF::HeadX, 15 * K, White, 0, 1.5f * K);
	const float TW = Text(Canvas, Up(Title), X, Y + 46 * K, EF::HeadBlack, 72 * K, White, 0, 0.5f * K, 5 * K, Hex(0x0a0432, 0.4f));
	(void)TW;
	const float UY = Y + 124 * K, UW = 130 * K, S = 8 * K * FMath::Tan(FMath::DegreesToRadians(20.f)) / 2;
	Poly(Canvas, {{X + S, UY}, {X + UW + S, UY}, {X + UW - S, UY + 8 * K}, {X - S, UY + 8 * K}}, {Accent, Accent2, Accent2, Accent});
	return UY + 46 * K;
}

void ADinkHUD::Section(const FString& Label, float X, float Y) { Text(Canvas, Up(Label), X, Y, EF::HeadX, 16 * K, Accent2, 0, 1 * K); }

float ADinkHUD::Seg(float X, float Y, const TArray<FString>& Items, int32 On, int32 Act0, float MaxW, const TArray<bool>* Locked, int32 Try, bool bCompact)
{
	const float Px = (bCompact ? 17 : 22) * K, PadX = (bCompact ? 17 : 26) * K, BH = (bCompact ? 36 : 46) * K, Gap = 4 * K, Pad = (bCompact ? 5 : 7) * K;
	const float LockW = Px * 0.95f;
	auto IsLocked = [&](int32 I) { return Locked && Locked->IsValidIndex(I) && (*Locked)[I]; };
	// lay out the rows first (the venue picker wraps)
	TArray<float> Wd;
	for (int32 I = 0; I < Items.Num(); I++) Wd.Add(Measure(Up(Items[I]), EF::HeadX, Px, 0.4f * K).X + 2 * PadX + (IsLocked(I) ? LockW : 0));
	float Cx = 0, Rows = 1, RowW = 0, MaxRow = 0;
	TArray<FVector2D> At;
	for (int32 I = 0; I < Items.Num(); I++)
	{
		if (Cx > 0 && Cx + Wd[I] > MaxW - 2 * Pad) { MaxRow = FMath::Max(MaxRow, Cx - Gap); Cx = 0; Rows++; }
		At.Add(FVector2D(Cx, (Rows - 1) * (BH + 6 * K))); Cx += Wd[I] + Gap; RowW = Cx - Gap;
	}
	MaxRow = FMath::Max(MaxRow, RowW);
	const float WW = MaxRow + 2 * Pad + 6 * K, WH = Rows * BH + (Rows - 1) * 6 * K + 2 * Pad;
	Round(Canvas, X, Y, WW, WH, 14 * K, Well);
	for (int32 I = 0; I < Items.Num(); I++)
	{
		const float BX = X + Pad + 6 * K + At[I].X, BY = Y + Pad + At[I].Y;
		const bool Sel = I == On, Hv = Button(BX, BY, Wd[I], BH, Act0 + I), Lk = IsLocked(I), Tr = I == Try;
		if (Sel) { Skew(Canvas, BX, BY + 4 * K, Wd[I], BH, 12, AccentD, AccentD, 7 * K); Skew(Canvas, BX, BY, Wd[I], BH, 12, Accent, Accent, 7 * K); }
		else if (Tr) { Skew(Canvas, BX, BY, Wd[I], BH, 12, Pop, Pop, 7 * K); Skew(Canvas, BX + 2.5f * K, BY + 2.5f * K, Wd[I] - 5 * K, BH - 5 * K, 12, Hex(0x2a1460), Hex(0x2a1460), 5 * K); }
		else if (Hv) Skew(Canvas, BX, BY, Wd[I], BH, 12, WithA(White, 0.1f), WithA(White, 0.1f), 7 * K);
		const FLinearColor TC = Sel ? Ink : Tr || Hv ? White : Lk ? WithA(Dim, 0.6f) : Dim;
		const float TX = BX + (Wd[I] + (Lk ? LockW : 0)) / 2;
		if (Lk) Padlock(Canvas, BX + PadX + LockW * 0.3f, BY + BH / 2 + 1 * K, Px * 0.8f, Tr ? Pop : TC);
		Text(Canvas, Up(Items[I]), TX, BY + (BH - Px) / 2 - 1 * K, EF::HeadX, Px, TC, 1, 0.4f * K);
	}
	return WH;
}

void ADinkHUD::BigButton(float X, float Y, float W, float H, const FString& Label, int32 Act, float Px)
{
	const bool Hv = Button(X - 6 * K, Y, W + 12 * K, H + 6 * K, Act);
	const float L = Hv ? -2 * K : 0;
	Skew(Canvas, X, Y + 6 * K, W, H, 10, AccentD, AccentD, 9 * K);
	Skew(Canvas, X, Y + L, W, H, 10, Hex(0xe8ff7a), Hex(0xbfe82a), 9 * K);
	Text(Canvas, Up(Label), X + W / 2, Y + L + (H - Px * 1.2f) / 2, EF::HeadBlack, Px, Ink, 1, 0.5f * K);
}

// ------------------------------------------------------------------ Play (index.html #sPlay .bigMenu)
void ADinkHUD::PlayScreen(ADinkMatch* M)
{
	const float Y = PageHead(TEXT("Play"), DinkAct::Back);
	struct FTile { uint32 G0, G1; FString Title, Title2, Sub, Sub2; int32 Act; };
	const FTile Tiles[4] = {
		{0x17c4ff, 0x2563eb, TEXT("QUICK"), TEXT("MATCH"), TEXT("Singles or doubles against the"), TEXT("computer"), DinkAct::Go + int32(EDinkScreen::Quick)},
		{0xff4f9a, 0x8b2cf0, TEXT(""), TEXT("RANKED"), TEXT("Climb from Bronze to Pickle"), TEXT("King \u00b7 ELO rated"), DinkAct::RankedOpen},
		{0xffb020, 0xff4d5a, TEXT(""), TEXT("CAREER"), TEXT("Five tours, named rivals,"), TEXT("trophies and gear"), DinkAct::Go + int32(EDinkScreen::Career)},
		{0x25e0a6, 0x0e8fb8, TEXT("GAME"), TEXT("MODES"), TEXT("King of the Court, Survival,"), TEXT("Rally scoring and more"), DinkAct::Go + int32(EDinkScreen::Modes)}};
	const float TW = FMath::Min(280 * K, (SW - 144 * K - 60 * K) / 4), TH = FMath::Min(342 * K, SH - Y - 40 * K), Gap = 20 * K;
	for (int32 I = 0; I < 4; I++)
	{
		const FTile& T = Tiles[I];
		const float X = 72 * K + I * (TW + Gap);
		const bool Hv = Button(X, Y, TW, TH, T.Act);
		const float L = Hv ? -4 * K : 0;
		Round(Canvas, X, Y + 6 * K, TW, TH, 18 * K, Shade);
		const FLinearColor A = Hex(T.G0), B = Hex(T.G1), Mid = FMath::Lerp(A, B, 0.5f);
		Round(Canvas, X, Y + L, TW, TH, 18 * K, A, Mid, B, Mid);
		// the ball watermark (::before) and the sheen stripe (::after)
		const float BR = FMath::Min(TW * 0.55f, 150 * K), BX = X + TW - BR * 0.6f, BY = Y + L + BR * 0.62f;
		Circle(Canvas, BX, BY, BR, WithA(White, 0.2f), WithA(White, 0.14f));
		for (int32 Gy = 0; Gy < 4; Gy++)
			for (int32 Gx = 0; Gx < 5; Gx++)
			{
				const float DX = X + TW * 0.3f + Gx * 60 * K, DY = Y + L + 10 * K + Gy * 60 * K;
				if (DX < X + TW - 6 * K && FVector2D::Distance(FVector2D(DX, DY), FVector2D(BX, BY)) < BR - 4 * K) Circle(Canvas, DX, DY, 5 * K, Hex(0x000000, 0.2f), Hex(0x000000, 0.18f));
			}
		const float S = TH * FMath::Tan(FMath::DegreesToRadians(14.f)) / 2;
		Poly(Canvas, {{X + TW * 0.58f + S, Y + L}, {X + TW * 0.64f + S, Y + L}, {X + TW * 0.64f - S, Y + L + TH}, {X + TW * 0.58f - S, Y + L + TH}},
			{WithA(White, 0.14f), WithA(White, 0.14f), WithA(White, 0.14f), WithA(White, 0.14f)});
		float TY = Y + L + TH - 172 * K * (TH / (342 * K));
		if (!T.Title.IsEmpty()) Text(Canvas, T.Title, X + 26 * K, TY, EF::HeadBlack, 56 * K, White, 0, 0, 3 * K);
		Text(Canvas, T.Title2, X + 26 * K, TY + 54 * K, EF::HeadBlack, 56 * K, White, 0, 0, 3 * K);
		Text(Canvas, T.Sub, X + 26 * K, TY + 120 * K, EF::BodySemi, 16 * K, WithA(White, 0.92f));
		Text(Canvas, T.Sub2, X + 26 * K, TY + 141 * K, EF::BodySemi, 16 * K, WithA(White, 0.92f));
	}
}

// ------------------------------------------------------------------ Quick match (index.html #sQuick)
void ADinkHUD::Quick(ADinkMatch* M)
{
	float Y = PageHead(TEXT("Quick match"), DinkAct::Back);
	const float X = 72 * K, MaxW = SW - 2 * X;
	// tighter on short windows
	Section(TEXT("Format"), X, Y); Y += 24 * K;
	Y += Seg(X, Y, {TEXT("Singles"), TEXT("Doubles")}, M->bDoubles ? 1 : 0, DinkAct::Format) + 20 * K;
	Section(TEXT("Opponent difficulty"), X, Y); Y += 24 * K;
	Y += Seg(X, Y, {ADinkMatch::DiffName(0), ADinkMatch::DiffName(1), ADinkMatch::DiffName(2), ADinkMatch::DiffName(3)}, M->DiffIndex, DinkAct::Diff0) + 20 * K;
	Section(TEXT("Venue"), X, Y); Y += 24 * K;
	TArray<FString> Ids = ADinkMatch::MapIds(); Ids.Insert(TEXT("random"), 0);
	TArray<FString> Names; for (const FString& Id : Ids) Names.Add(VenueName(Id));
	Y += Seg(X, Y, Names, FMath::Max(0, Ids.IndexOfByKey(M->MapChoice)), DinkAct::Map, MaxW) + 20 * K;
	Section(TEXT("Length"), X, Y); Y += 24 * K;
	Y += Seg(X, Y, {TEXT("One game to 11"), TEXT("Best of 3 games")}, M->BestOf > 1 ? 1 : 0, DinkAct::Length) + 18 * K;
	Text(Canvas, TEXT("In doubles you get a computer partner of the same level."), X, Y, EF::Body, 16 * K, Dim);
	Y += 34 * K;
	BigButton(X, FMath::Min(Y, SH - 80 * K), 260 * K, 58 * K, TEXT("Start match"), DinkAct::Start, 30 * K);
}

// ------------------------------------------------------------------ Settings (the gear)
void ADinkHUD::Settings(ADinkMatch* M)
{
	float Y = PageHead(TEXT("Settings"), DinkAct::Back);
	const float X = 72 * K;
	Section(TEXT("Graphics"), X, Y); Y += 24 * K;
	Y += Seg(X, Y, {TEXT("High"), TEXT("Medium"), TEXT("Low")}, M->Graphics, DinkAct::Graphics) + 8 * K;
	Text(Canvas, TEXT("High: every pixel of the window and the sharpest shadows. Medium and Low draw fewer pixels and simpler effects (faster)."), X, Y, EF::Body, 15 * K, Dim);
	Y += 20 * K;
	Text(Canvas, TEXT("In a match the resolution also drops a little by itself when frames come late, and comes back when there's room."), X, Y, EF::Body, 15 * K, Dim);
	Y += 36 * K;
	Section(TEXT("Show FPS"), X, Y); Y += 24 * K;
	Y += Seg(X, Y, {TEXT("Off"), TEXT("On")}, M->bShowFps ? 1 : 0, DinkAct::Fps) + 8 * K;
	Text(Canvas, TEXT("Frame rate, time per frame and the slowest frame of the last second."), X, Y, EF::Body, 15 * K, Dim);
	Y += 36 * K;
	Section(TEXT("Rank effects"), X, Y); Y += 24 * K;
	Y += Seg(X, Y, {TEXT("On"), TEXT("Off")}, M->bRankFx ? 0 : 1, DinkAct::RankFx) + 8 * K;
	Text(Canvas, TEXT("Smoke wisps and glints on rank reward paddles and the Pickle King crown (off on Low quality)."), X, Y, EF::Body, 15 * K, Dim);
	Y += 36 * K;
	Section(TEXT("Sound"), X, Y); Y += 24 * K;
	Y += Seg(X, Y, {TEXT("On"), TEXT("Quiet"), TEXT("Off")}, M->SoundLevel, DinkAct::Sound) + 20 * K;
	Section(TEXT("Court colours"), X, Y); Y += 24 * K;
	static const TCHAR* Th[4] = {TEXT("bluegreen"), TEXT("redgray"), TEXT("greentan"), TEXT("purpleblack")};
	int32 On = 0; for (int32 I = 0; I < 4; I++) if (M->CourtTheme == Th[I]) On = I;
	Y += Seg(X, Y, {ADinkMatch::CourtName(Th[0]), ADinkMatch::CourtName(Th[1]), ADinkMatch::CourtName(Th[2]), ADinkMatch::CourtName(Th[3])}, On, DinkAct::Court) + 34 * K;
	const float W = 200 * K, H = 46 * K;
	const bool Hv = Button(X, Y, W, H, DinkAct::Quit);
	Skew(Canvas, X, Y, W, H, 12, WithA(Bad, Hv ? 0.95f : 0.75f), WithA(Bad, Hv ? 0.85f : 0.65f), 8 * K);
	Text(Canvas, TEXT("QUIT GAME"), X + W / 2, Y + 11 * K, EF::HeadX, 22 * K, White, 1, 0.6f * K);
}

// ------------------------------------------------------------------ Customize (index.html #sCustom): categories, then each
// field as style buttons or colour swatches; your athlete on the stage to the right changes as you pick
void ADinkHUD::Customize(ADinkMatch* M)
{
	Stage(M);
	float Y = PageHead(TEXT("Customize"), DinkAct::Back, ScrollPage(M, 100 + M->CustCategory)) - 18 * K;
	const float X = 72 * K, MaxW = (M->StageRect.GetSize().X > 0 ? float(M->StageRect.Min.X) : SW * 0.6f) - X - 10 * K;
	Y += Seg(X, Y, DinkCust::Categories(), M->CustCategory, DinkAct::CustCat, MaxW) + 22 * K;
	const bool Compact = DinkCust::FieldsOf(M->CustCategory).Num() > 4;
	float ToggleX = 0, ToggleH = 0;   // compact tabs put the on / off fields side by side
	for (const int32 F : DinkCust::FieldsOf(M->CustCategory))
	{
		if (!DinkCust::Shown(M->MyLook, F)) continue;
		if (Compact && DinkCust::Values(F).Num() == 2)
		{
			TArray<FString> L = {DinkCust::Label(F, 0), DinkCust::Label(F, 1)};
			Section(DinkCust::FieldName(F), X + ToggleX, Y);
			ToggleH = FMath::Max(ToggleH, 21 * K + Seg(X + ToggleX, Y + 21 * K, L, DinkCust::Values(F).IndexOfByKey(DinkCust::Get(M->MyLook, F)), DinkAct::CustSet + F * 100, MaxW, nullptr, -1, true));
			ToggleX += 220 * K;
			continue;
		}
		if (ToggleX > 0) { Y += ToggleH + 8 * K; ToggleX = ToggleH = 0; }
		Section(DinkCust::FieldName(F), X, Y); Y += (Compact ? 21 : 24) * K;
		const TArray<FString>& V = DinkCust::Values(F);
		const int32 On = V.IndexOfByKey(DinkCust::Get(M->MyLook, F));
		if (!DinkCust::IsColor(F))
		{
			TArray<FString> L; TArray<bool> Lk; bool Any = false;
			for (int32 I = 0; I < V.Num(); I++) { L.Add(DinkCust::Label(F, I)); Lk.Add(!M->Owns(F, V[I])); Any |= Lk.Last(); }
			const int32 Try = M->bTrying && M->TryF == F ? V.IndexOfByKey(M->TryV) : -1;
			Y += Seg(X, Y, L, On, DinkAct::CustSet + F * 100, MaxW, Any ? &Lk : nullptr, Try, Compact) + (Compact ? 8 : 18) * K;
			continue;
		}
		// colour swatches in a well (menu.js swatches: career reward colours only once won, locked pack colours last
		// with a padlock - a click tries them on)
		const float R = 17 * K, Step = 44 * K, Pad = 9 * K;
		TArray<int32> Vis;
		for (int32 I = 0; I < V.Num(); I++) if (!M->CustHidden(F, V[I]) && M->Owns(F, V[I])) Vis.Add(I);
		for (int32 I = 0; I < V.Num(); I++) if (!M->CustHidden(F, V[I]) && !M->Owns(F, V[I])) Vis.Add(I);
		const int32 PerRow = FMath::Max(1, int32((MaxW - 2 * Pad) / Step));
		const int32 Rows = (Vis.Num() + PerRow - 1) / PerRow;
		const int32 Try = M->bTrying && M->TryF == F ? V.IndexOfByKey(M->TryV) : -1;
		Round(Canvas, X, Y, FMath::Min(Vis.Num(), PerRow) * Step + 2 * Pad, Rows * Step + 2 * Pad - 4 * K, 14 * K, Well);
		for (int32 N = 0; N < Vis.Num(); N++)
		{
			const int32 I = Vis[N];
			const float CX = X + Pad + (N % PerRow) * Step + Step / 2, CY = Y + Pad + (N / PerRow) * Step + Step / 2 - 2 * K;
			const bool Hv = Button(CX - Step / 2, CY - Step / 2, Step, Step, DinkAct::CustSet + F * 100 + I);
			const bool Lk = !M->Owns(F, V[I]);
			const FLinearColor C = FLinearColor(FColor::FromHex(V[I]));
			if (I == On) Ring(Canvas, CX, CY, R + 4 * K, R + 4 * K, 3 * K, Accent);
			else if (I == Try) Ring(Canvas, CX, CY, R + 4 * K, R + 4 * K, 3 * K, Pop);
			else if (Hv) Ring(Canvas, CX, CY, R + 3 * K, R + 3 * K, 2 * K, WithA(White, 0.6f));
			Circle(Canvas, CX, CY, R, Lk ? WithA(C, 0.65f) : C, Lk ? WithA(C, 0.65f) : C);
			Ring(Canvas, CX, CY, R, R, 1.5f * K, Hex(0x0a0432, 0.35f));
			if (Lk) Padlock(Canvas, CX, CY + 1 * K, 15 * K, White);
		}
		Y += Rows * Step + 2 * Pad + 14 * K;
	}
	if (ToggleX > 0) Y += ToggleH + 14 * K;
	if (M->bTrying) { Text(Canvas, TEXT("Trying on: locked items come from the Shop or ranked packs. Pick one you own to go back."), X, Y, EF::BodySemi, 15 * K, Pop); Y += 26 * K; }
	if (M->CustCategory == DinkCust::SigCategory()) { Text(Canvas, DinkCust::SigAbout(M->MyLook.Sig), X, Y, EF::BodySemi, 16 * K, White); Y += 26 * K;
		Text(Canvas, TEXT("Good hits and won points fill the meter; press F when it's full."), X, Y, EF::Body, 15 * K, Dim); Y += 30 * K; }
	if (M->CustCategory == DinkCust::SigCategory() + 1)
		{ Text(Canvas, TEXT("Your title shows under your name in the walkout intro. Locked ones are earned from your record."), X, Y, EF::Body, 15 * K, Dim); Y += 30 * K; }
	Text(Canvas, TEXT("Saved as you pick: your athlete wears it in every match."), X, Y + 4 * K, EF::Body, 15 * K, Dim);
	ScrollEnd(M, Y + 26 * K, X, MaxW);
}

// ------------------------------------------------------------------ Shop (src/ui/shop.js #sShop): today's 4 deals (25% off,
// new ones at local midnight), then every item the app can draw by category. A click tries the item on the stage athlete;
// the panel over the stage buys it (Buy -> Confirm within 3 s) or equips what you own.
namespace
{
FString Coins(int32 N)   // shopNum: 1,350
{
	FString S = FString::FromInt(FMath::Abs(N)), Out;
	for (int32 I = 0; I < S.Len(); I++) { if (I > 0 && (S.Len() - I) % 3 == 0) Out += TEXT(","); Out += S[I]; }
	return N < 0 ? TEXT("-") + Out : Out;
}
FString ShopKind(const FString& Id)   // shop.js SHOP_KIND
{
	const FString K = Id.Left(Id.Find(TEXT(":")));
	return K == TEXT("hair") ? TEXT("Hair") : K == TEXT("head") ? TEXT("Headwear") : K == TEXT("glasses") ? TEXT("Glasses")
		: K == TEXT("neck") ? TEXT("Necklace") : K == TEXT("ears") ? TEXT("Earrings") : K == TEXT("watch") ? TEXT("Watch")
		: K == TEXT("trail") ? TEXT("Ball trail") : K == TEXT("winfx") ? TEXT("Point-win effect") : K == TEXT("walkfx") ? TEXT("Walkout effect")
		: K == TEXT("aura") ? TEXT("Aura") : K == TEXT("design") ? TEXT("Top design") : K == TEXT("bdesign") ? TEXT("Bottom design")
		: K == TEXT("paddle") ? TEXT("Paddle pattern") : K == TEXT("ball") ? TEXT("Ball design") : K == TEXT("shoes") ? TEXT("Shoes")
		: K == TEXT("finish") ? TEXT("Shoe finish") : K;
}
int32 ItemIndex(const FString& Id)
{
	const auto& L = pickle::packItems();
	for (int32 I = 0; I < int32(L.size()); I++) if (Id == UTF8_TO_TCHAR(L[I].id)) return I;
	return -1;
}
int32 RarIdx(const char* R) { for (int32 I = 0; I < 4; I++) if (FCStringAnsi::Strcmp(R, pickle::RARITIES[I]) == 0) return I; return 4; }
FLinearColor RarCol(const char* Rar) { return FLinearColor(FColor::FromHex(UTF8_TO_TCHAR(pickle::rarity(Rar).col))); }
}

void ADinkHUD::ShopScreen(ADinkMatch* M)
{
	Stage(M);
	float Y = PageHead(TEXT("Shop"), DinkAct::Back, ScrollPage(M, 200 + M->ShopCat)) - 18 * K;
	const float X = 72 * K, MaxW = (M->StageRect.GetSize().X > 0 ? float(M->StageRect.Min.X) : SW * 0.6f) - X - 10 * K, G = 12 * K;
	const TArray<FString>& Deals = M->ShopDeals();
	pickle::Json DealJ = pickle::Json::array(); for (const FString& D : Deals) DealJ.push(pickle::Json(std::string(TCHAR_TO_UTF8(*D))));

	// one item: a card (the deals) or a tile (the catalogue), each with the item's picture on top (shop.js .shopArt:
	// itempics.js itemPic on your own look; a rarity-tinted disc until it's made)
	auto Item = [&](const FString& Id, float IX, float IY, float W, float H, bool bCard)
	{
		const pickle::PackItem* It = pickle::packItem(TCHAR_TO_UTF8(*Id));
		const int32 Idx = ItemIndex(Id);
		if (!It || Idx < 0) return;
		const FLinearColor RC = RarCol(It->rarity);
		const bool Sel = M->ShopSel == Id, Hv = Button(IX, IY, W, H, DinkAct::ShopItem + Idx), Own = M->OwnsItem(Id);
		const float Lift = Hv ? -2 * K : 0;   // (.shopIt:hover: up 2 px)
		IY += Lift;
		if (Sel) Round(Canvas, IX - 3 * K, IY - 3 * K, W + 6 * K, H + 6 * K, 15 * K, White);
		Round(Canvas, IX, IY + 5 * K, W, H, 13 * K, Shade);
		if (bCard) Round(Canvas, IX - 2 * K, IY - 2 * K, W + 4 * K, H + 4 * K, 15 * K, RC);   // (.shopDeal: a 2 px border in the rarity colour)
		Round(Canvas, IX, IY, W, H, 13 * K, Hex(0x241a6e, Hv || Sel ? 1.f : 0.92f), Hex(0x241a6e, Hv || Sel ? 1.f : 0.92f), Hex(0x170f4a), Hex(0x170f4a));
		if (!bCard) Round(Canvas, IX, IY + H - 4 * K, W, 4 * K, 2 * K, RC);   // (.shopIt: a 3 px bottom edge in the rarity colour)
		// the picture
		const float Pad = bCard ? 12 * K : 9 * K, AX = IX + Pad, AY = IY + Pad, AW = W - 2 * Pad, AH = bCard ? FMath::Clamp(AW * 0.72f, 104 * K, 150 * K) : 88 * K;
		if (bCard)
		{
			Round(Canvas, AX, AY, AW, AH, 10 * K, Hex(0x000000, 0.25f));
			Circle(Canvas, AX + AW / 2, AY + AH * 0.62f, FMath::Min(AW, AH) * 0.62f, WithA(RC, 0.42f), WithA(RC, 0.f));
		}
		else Round(Canvas, AX, AY, AW, AH, 10 * K, Hex(0x000000, 0.18f));
		const float PS = FMath::Min(AW, AH), PX0 = AX + (AW - PS) / 2, PY0 = AY + (AH - PS) / 2;
		UMaterialInterface* Pic = M->Pics && IY + H > 0 && IY < SH ? M->Pics->Get(Id, M->MyLook, M->RealT) : nullptr;
		if (Pic) { FCanvasTileItem T(FVector2D(PX0, PY0), Pic->GetRenderProxy(), FVector2D(PS, PS)); Canvas->DrawItem(T); }
		else Circle(Canvas, AX + AW / 2, AY + AH / 2, PS * 0.42f, WithA(RC, 0.33f), WithA(RC, 0.f));   // (itempics.js picPlaceholder)
		if (bCard)
		{   // (.shopOff: the deal badge on the picture's top-left)
			Round(Canvas, AX + 8 * K, AY + 8 * K, 46 * K, 22 * K, 5 * K, Pop);
			Text(Canvas, TEXT("-25%"), AX + 31 * K, AY + 10 * K, EF::HeadBlack, 15 * K, White, 1);
		}
		const pickle::Json Pr = pickle::shopPrice(TCHAR_TO_UTF8(*Id), DealJ);
		const float PX = IX + Pad;
		const FString Name = UTF8_TO_TCHAR(It->name);
		float TY = AY + AH + (bCard ? 9 : 6) * K;
		if (bCard)
		{
			Text(Canvas, Up(FString(UTF8_TO_TCHAR(pickle::rarity(It->rarity).name)) + TEXT(" \u00b7 ") + ShopKind(Id)), PX, TY, EF::HeadX, 12 * K, RC, 0, 0.6f * K);
			TY += 18 * K;
			Text(Canvas, Name, PX, TY, EF::BodyBold, 19 * K, White); TY += 26 * K;
		}
		else { Text(Canvas, Name, PX, TY, EF::BodyBold, 15 * K, White); TY += 21 * K; }
		const float LY = TY;
		if (Own) Text(Canvas, M->ItemEquipped(Id) ? TEXT("EQUIPPED") : TEXT("OWNED"), PX, LY, EF::HeadX, 14 * K, Good, 0, 0.6f * K);
		else if (!Pr.isNull())
		{
			Circle(Canvas, PX + 8 * K, LY + 9 * K, 8 * K, Hex(0xfff6b8), Hex(0xc98a10));
			float TX = PX + 22 * K + Text(Canvas, Coins(int32(Pr["price"].d())), PX + 22 * K, LY, EF::BodyBold, (bCard ? 17 : 15) * K, White);
			if (Pr["deal"].truthy())
			{
				const FString B = Coins(int32(Pr["base"].d()));
				const float BW = Text(Canvas, B, TX + 8 * K, LY + 1 * K, EF::Body, 14 * K, Dim);
				DinkUI::Rect(Canvas, TX + 7 * K, LY + 10 * K, BW + 2 * K, 1.5f * K, Dim);
			}
		}
	};

	// today's deals
	Section(TEXT("Today's deals"), X, Y);
	{
		const FDateTime Now = FDateTime::Now();
		const FTimespan Left = (FDateTime(Now.GetYear(), Now.GetMonth(), Now.GetDay()) + FTimespan::FromDays(1)) - Now;
		Text(Canvas, FString::Printf(TEXT("New deals in %d h %d min"), int32(Left.GetTotalHours()), Left.GetMinutes()), X + MaxW, Y, EF::BodySemi, 14 * K, Dim, 2);
	}
	Y += 26 * K;
	const float CW = (MaxW - 3 * G) / 4, CH = FMath::Clamp(CW * 0.72f, 104 * K, 150 * K) + 24 * K + 80 * K;
	for (int32 I = 0; I < Deals.Num(); I++) Item(Deals[I], X + I * (CW + G), Y, CW, CH, true);
	if (Deals.Num() == 0) Text(Canvas, TEXT("You own everything on sale here. New items come to the app soon."), X, Y + 10 * K, EF::Body, 15 * K, Dim);
	Y += CH + 26 * K;

	// every item for sale, by category (shop.js SHOP_CATS the app can draw: hair & headwear, clothes & shoes, accessories, paddle & ball, effects)
	Section(TEXT("All items"), X, Y); Y += 24 * K;
	Y += Seg(X, Y, {TEXT("Hair & headwear"), TEXT("Clothes & shoes"), TEXT("Accessories"), TEXT("Paddle & ball"), TEXT("Effects")}, M->ShopCat, DinkAct::ShopCat, MaxW, nullptr, -1, true) + 14 * K;
	TArray<const pickle::PackItem*> List;
	for (const pickle::PackItem& It : pickle::packItems())
	{
		const FString Id = UTF8_TO_TCHAR(It.id);
		if (!ADinkMatch::ShopShows(Id)) continue;
		const bool Hair = Id.StartsWith(TEXT("hair:")) || Id.StartsWith(TEXT("head:"));
		const bool Fx = Id.StartsWith(TEXT("trail:")) || Id.StartsWith(TEXT("winfx:")) || Id.StartsWith(TEXT("walkfx:")) || Id.StartsWith(TEXT("aura:"));
		const bool Gear = Id.StartsWith(TEXT("paddle:")) || Id.StartsWith(TEXT("ball:"));
		const bool Clothes = Id.StartsWith(TEXT("design:")) || Id.StartsWith(TEXT("bdesign:")) || Id.StartsWith(TEXT("shoes:")) || Id.StartsWith(TEXT("finish:"));
		if ((Hair ? 0 : Clothes ? 1 : Gear ? 3 : Fx ? 4 : 2) == M->ShopCat) List.Add(&It);
	}
	List.StableSort([](const pickle::PackItem& A, const pickle::PackItem& B) { return RarIdx(A.rarity) < RarIdx(B.rarity); });
	const float TW = (MaxW - 3 * G) / 4, TH = 9 * K + 88 * K + 6 * K + 21 * K + 22 * K + 8 * K;
	for (int32 I = 0; I < List.Num(); I++) Item(UTF8_TO_TCHAR(List[I]->id), X + (I % 4) * (TW + G), Y + (I / 4) * (TH + G), TW, TH, false);
	Y += ((List.Num() + 3) / 4) * (TH + G) + 6 * K;
	for (const FString& Ln : WrapText(TEXT("Coins come from won matches (more against harder computers) and the daily claim in the Lobby."), EF::Body, 14 * K, MaxW))
		{ Text(Canvas, Ln, X, Y, EF::Body, 14 * K, Dim); Y += 20 * K; }
	ScrollEnd(M, Y, X, MaxW);

	// the buy panel over the stage (shop.js renderShopBuy)
	if (M->StageRect.GetSize().X <= 0) return;
	const float PX0 = float(M->StageRect.Min.X) + 10 * K, PW = float(M->StageRect.GetSize().X) - 20 * K, PY = 84 * K, PH = 92 * K;
	Round(Canvas, PX0, PY, PW, PH, 14 * K, Well);
	const pickle::PackItem* It = M->ShopSel.IsEmpty() ? nullptr : pickle::packItem(TCHAR_TO_UTF8(*M->ShopSel));
	if (!It) { Text(Canvas, TEXT("Pick an item to try it on"), PX0 + PW / 2, PY + PH / 2 - 10 * K, EF::BodySemi, 16 * K, Dim, 1); return; }
	const FLinearColor RC = RarCol(It->rarity);
	Text(Canvas, Up(FString(UTF8_TO_TCHAR(pickle::rarity(It->rarity).name)) + TEXT(" \u00b7 ") + ShopKind(M->ShopSel)), PX0 + 18 * K, PY + 16 * K, EF::HeadX, 13 * K, RC, 0, 0.6f * K);
	Text(Canvas, UTF8_TO_TCHAR(It->name), PX0 + 18 * K, PY + 36 * K, EF::HeadX, 26 * K, White, 0, 0.4f * K);
	const bool Own = M->OwnsItem(M->ShopSel), Eq = Own && M->ItemEquipped(M->ShopSel), Conf = M->RealT < M->ShopConfirmUntil;
	const pickle::Json Pr = pickle::shopPrice(TCHAR_TO_UTF8(*M->ShopSel), DealJ);
	const int32 Price = Pr.isNull() ? 0 : int32(Pr["price"].d());
	const FString L = Eq ? TEXT("EQUIPPED") : Own ? TEXT("EQUIP") : Conf ? TEXT("CONFIRM?") : TEXT("BUY  ") + Coins(Price);
	const float BW = FMath::Max(150 * K, Measure(L, EF::HeadX, 20 * K).X + 60 * K), BH = 46 * K, BX = PX0 + PW - BW - 16 * K, BY = PY + (PH - BH) / 2;
	const bool Hv = !Eq && Button(BX, BY, BW, BH, DinkAct::ShopBuy);
	const FLinearColor Fill = Eq ? WithA(White, 0.12f) : Conf ? Pop : Accent;
	if (!Eq) Skew(Canvas, BX, BY + 5 * K, BW, BH, 12, Conf ? Hex(0x9e1f5c) : AccentD, Conf ? Hex(0x9e1f5c) : AccentD, 8 * K);
	Skew(Canvas, BX, BY - (Hv ? 2 * K : 0), BW, BH, 12, Fill, Fill, 8 * K);
	Text(Canvas, L, BX + BW / 2, BY + 12 * K - (Hv ? 2 * K : 0), EF::HeadX, 20 * K, Eq ? Dim : Conf ? White : Ink, 1, 0.5f * K);
	if (!Own && !Conf && Price > M->Coins) Text(Canvas, FString::Printf(TEXT("%s more coins needed"), *Coins(Price - M->Coins)), PX0 + 18 * K, PY + 68 * K, EF::BodySemi, 13 * K, Bad);
	else if (Conf) Text(Canvas, TEXT("Click again to buy"), PX0 + 18 * K, PY + 68 * K, EF::BodySemi, 13 * K, Pop);
}

// ------------------------------------------------------------------ Game modes (src/ui/modes.js #sModes)
void ADinkHUD::Modes(ADinkMatch* M)
{
	const float Y = PageHead(TEXT("Game modes"), DinkAct::Back);
	struct FTile { uint32 G0, G1; FString T1, T2, S1, S2; };
	const FTile Tiles[5] = {
		{0x17c4ff, 0x2563eb, TEXT("RALLY"), TEXT("SCORING"), TEXT("Every rally scores, to 15,"), FString::Printf(TEXT("win by 2 \u00b7 vs %s"), ADinkMatch::DiffName(M->DiffIndex))},
		{0xff4f9a, 0x8b2cf0, TEXT(""), TEXT("SURVIVAL"), FString(TEXT("A tougher computer every round")),
			M->SurvBest > 0 ? FString::Printf(TEXT("Lose once and it's over \u00b7 best %d"), M->SurvBest) : FString(TEXT("Lose once and it's over"))},
		{0xffb020, 0xff4d5a, TEXT("KING OF"), TEXT("THE COURT"), TEXT("Take the court, win rallies as king"), M->KocBest > 0 ? FString::Printf(TEXT("for crowns \u00b7 best: %d beaten"), M->KocBest) : FString(TEXT("for crowns \u00b7 first to 7"))},
		{0x25e0a6, 0x0e8fb8, TEXT(""), TEXT("MINI"), TEXT("A smaller court, a faster game,"), TEXT("rally scoring to 7")},
		{0x9b6bff, 0x2a52e8, TEXT("TARGET"), TEXT("PRACTICE"), TEXT("60 s of ball-machine feeds: land"), M->TargetBest > 0 ? FString::Printf(TEXT("shots in the targets \u00b7 best %d"), M->TargetBest) : FString(TEXT("your shots in the targets"))}};
	const float Gap = 20 * K, TW = FMath::Min(280 * K, (SW - 144 * K - 4 * Gap) / 5), TH = FMath::Min(300 * K, SH - Y - 40 * K);
	for (int32 I = 0; I < 5; I++)
	{
		const FTile& T = Tiles[I];
		const float X = 72 * K + I * (TW + Gap);
		const bool Hv = Button(X, Y, TW, TH, I == 4 ? DinkAct::Tut + 2 : DinkAct::ModeGo + I);
		const float L = Hv ? -4 * K : 0;
		Round(Canvas, X, Y + 6 * K, TW, TH, 18 * K, Shade);
		const FLinearColor A = Hex(T.G0), B = Hex(T.G1), Mid = FMath::Lerp(A, B, 0.5f);
		Round(Canvas, X, Y + L, TW, TH, 18 * K, A, Mid, B, Mid);
		Circle(Canvas, X + TW - 95 * K, Y + L + 95 * K, 72 * K, WithA(White, 0.2f), WithA(White, 0.12f));
		const float TY = Y + L + TH - 160 * K;
		float Px = T.T2.Len() > 8 ? 40 * K : 48 * K;
		Px = FMath::Min(Px, Px * (TW - 40 * K) / FMath::Max(1.f, float(Measure(T.T2, EF::HeadBlack, Px, 0).X)));   // fit the tile
		if (!T.T1.IsEmpty()) Text(Canvas, T.T1, X + 22 * K, TY + 4 * K, EF::HeadBlack, Px, White, 0, 0, 3 * K);
		Text(Canvas, T.T2, X + 22 * K, TY + 50 * K, EF::HeadBlack, Px, White, 0, 0, 3 * K);
		Text(Canvas, T.S1, X + 22 * K, TY + 112 * K, EF::BodySemi, 14 * K, WithA(White, 0.92f));
		Text(Canvas, T.S2, X + 22 * K, TY + 131 * K, EF::BodySemi, 14 * K, WithA(White, 0.92f));
	}
}

// ------------------------------------------------------------------ Career (index.html #sCareer): the five tours
void ADinkHUD::CareerScreen(ADinkMatch* M)
{
	const float Y = PageHead(TEXT("Career"), DinkAct::Back);
	pickle::Json Car = pickle::Json::obj({{"done", pickle::Json::array()}, {"trophies", pickle::Json::array()}});
	for (const FString& D : M->CareerDone) Car["done"].push(pickle::Json(std::string(TCHAR_TO_UTF8(*D))));
	const uint32 G[5][2] = {{0x2bd68f, 0x0b8f86}, {0xffb020, 0xff4d5a}, {0x17c4ff, 0x2a52e8}, {0x9b6bff, 0x5b2bd8}, {0xff4f9a, 0x8b2cf0}};
	const int32 N = int32(pickle::TOURS.size());
	const float X0 = 72 * K, Gap = 16 * K, TW = (SW - 2 * X0 - Gap * (N - 1)) / N, TH = FMath::Min(420 * K, SH - Y - 50 * K);
	for (int32 T = 0; T < N; T++)
	{
		const pickle::Tour& Tr = pickle::TOURS[T];
		const bool Open = pickle::tourOpen(Car, T), Done = pickle::tourDone(Car, T);
		const float X = X0 + T * (TW + Gap);
		const bool Hv = Button(X, Y, TW, TH, DinkAct::CareerGo + T) && Open;
		const float L = Hv ? -4 * K : 0;
		Round(Canvas, X, Y + 6 * K, TW, TH, 18 * K, Shade);
		const FLinearColor A = Open ? Hex(G[T][0]) : Hex(0x4a4470), B = Open ? Hex(G[T][1]) : Hex(0x2a2450), Mid = FMath::Lerp(A, B, 0.5f);
		Round(Canvas, X, Y + L, TW, TH, 18 * K, A, Mid, B, Mid);
		float TY = Y + L + 18 * K;
		Text(Canvas, FString::Printf(TEXT("TOUR %d \u00b7 %s"), T + 1, *ADinkMatch::MapName(UTF8_TO_TCHAR(Tr.venue)).ToUpper()), X + 18 * K, TY, EF::HeadX, 13 * K, WithA(White, 0.85f), 0, 1 * K);
		TY += 22 * K;
		// the name, wrapped onto two lines if it's long
		FString Nm = FString(UTF8_TO_TCHAR(Tr.name)).ToUpper(), L2;
		if (Measure(Nm, EF::HeadBlack, 30 * K).X > TW - 36 * K) { int32 Sp; if (Nm.FindLastChar(' ', Sp)) { L2 = Nm.Mid(Sp + 1); Nm = Nm.Left(Sp); } }
		Text(Canvas, Nm, X + 18 * K, TY, EF::HeadBlack, 30 * K, White, 0, 0, 2 * K); TY += 34 * K;
		if (!L2.IsEmpty()) { Text(Canvas, L2, X + 18 * K, TY, EF::HeadBlack, 30 * K, White, 0, 0, 2 * K); TY += 34 * K; }
		TY += 6 * K;
		for (int32 I = 0; I < int32(Tr.matches.size()); I++)
		{
			const pickle::CareerMatch& Mt = Tr.matches[I];
			const bool W = pickle::careerWon(Car, T, I);
			Round(Canvas, X + 14 * K, TY, TW - 28 * K, 50 * K, 10 * K, Hex(0x0a0432, W ? 0.25f : 0.4f));
			Text(Canvas, FString(UTF8_TO_TCHAR(Mt.round)).ToUpper() + (Mt.bestOf > 1 ? TEXT(" \u00b7 BEST OF 3") : TEXT("")), X + 26 * K, TY + 6 * K, EF::HeadX, 12 * K, W ? Accent : WithA(White, 0.75f), 0, 0.8f * K);
			Text(Canvas, FString(UTF8_TO_TCHAR(Mt.opp)), X + 26 * K, TY + 24 * K, EF::BodyBold, 15 * K, White);
			if (W) Text(Canvas, TEXT("WON"), X + TW - 26 * K, TY + 16 * K, EF::HeadBlack, 16 * K, Accent, 2);
			TY += 56 * K;
		}
		Text(Canvas, TEXT("Reward: ") + FString(UTF8_TO_TCHAR(Tr.reward.label)), X + 18 * K, FMath::Min(TY + 4 * K, Y + L + TH - 64 * K), EF::BodySemi, 13 * K, WithA(White, 0.9f));
		const FString Btn = !Open ? TEXT("LOCKED") : Done ? TEXT("TROPHY WON \u00b7 REPLAY FINAL") : TEXT("PLAY NEXT MATCH");
		Round(Canvas, X + 14 * K, Y + L + TH - 40 * K, TW - 28 * K, 28 * K, 8 * K, Open ? (Done ? Hex(0xffd23d) : Accent) : Hex(0x0a0432, 0.4f));
		Text(Canvas, Btn, X + TW / 2, Y + L + TH - 36 * K, EF::HeadBlack, 14 * K, Open ? Ink : WithA(White, 0.6f), 1, 0.8f * K);
	}
	Text(Canvas, FString::Printf(TEXT("Trophies: %d of %d \u00b7 a loss replays the match"), M->Trophies.Num(), N), X0, Y + TH + 22 * K, EF::Body, 15 * K, Dim);
}

// ------------------------------------------------------------------ Practice (index.html #sPractice)
void ADinkHUD::PracticeScreen(ADinkMatch* M)
{
	const float Y = PageHead(TEXT("Practice"), DinkAct::Back);
	const float TW = FMath::Min(330 * K, (SW - 144 * K - 40 * K) / 3), TH = FMath::Min(280 * K, SH - Y - 50 * K);
	struct FTile { uint32 G0, G1; FString T1, T2, S1, S2; int32 Act; bool bSoon; };
	const FTile Tiles[3] = {
		{0xffb020, 0xff4d5a, TEXT(""), TEXT("TUTORIAL"), TEXT("Move, hit, aim, serve, dink, volley,"), TEXT("drive, curve and score calls"), DinkAct::Tut + 0, false},
		{0x17c4ff, 0x2563eb, TEXT("FREE"), TEXT("PRACTICE"), TEXT("The ball machine on repeat: mixed,"), TEXT("groundstrokes, dinks, volleys, serves"), DinkAct::Tut + 1, false},
		{0x25e0a6, 0x0e8fb8, TEXT("RALLY"), TEXT("PRACTICE"), TEXT("A match with no score: the serve"), FString::Printf(TEXT("alternates \u00b7 vs %s \u00b7 Esc to stop"), ADinkMatch::DiffName(M->DiffIndex)), DinkAct::PracGo, false},
	};
	for (int32 I = 0; I < 3; I++)
	{
		const FTile& T = Tiles[I];
		const float X = 72 * K + I * (TW + 20 * K);
		const bool Hv = Button(X, Y, TW, TH, T.Act);
		const float L = Hv ? -4 * K : 0;
		Round(Canvas, X, Y + 6 * K, TW, TH, 18 * K, Shade);
		const FLinearColor A = Hex(T.G0), B = Hex(T.G1), Mid = FMath::Lerp(A, B, 0.5f);
		Round(Canvas, X, Y + L, TW, TH, 18 * K, A, Mid, B, Mid);
		Circle(Canvas, X + TW - 95 * K, Y + L + 95 * K, 72 * K, WithA(White, 0.2f), WithA(White, 0.12f));
		const float TY = Y + L + TH - 160 * K;
		if (!T.T1.IsEmpty()) Text(Canvas, T.T1, X + 26 * K, TY, EF::HeadBlack, 52 * K, White, 0, 0, 3 * K);
		Text(Canvas, T.T2, X + 26 * K, TY + 50 * K, EF::HeadBlack, 52 * K, White, 0, 0, 3 * K);
		Text(Canvas, T.S1, X + 26 * K, TY + 112 * K, EF::BodySemi, 15 * K, WithA(White, 0.92f));
		Text(Canvas, T.S2, X + 26 * K, TY + 132 * K, EF::BodySemi, 15 * K, WithA(White, 0.92f));
		if (T.bSoon) { Round(Canvas, X + 16 * K, Y + L + 16 * K, 66 * K, 22 * K, 6 * K, Accent); Text(Canvas, TEXT("SOON"), X + 49 * K, Y + L + 18 * K, EF::HeadBlack, 15 * K, Ink, 1, 1 * K); }
	}
}

// ------------------------------------------------------------------ Career stats (index.html #sAccount, renderProfileTab)
void ADinkHUD::StatsScreen(ADinkMatch* M)
{
	const float Y = PageHead(TEXT("Career stats"), DinkAct::Back);
	const pickle::Level Lv = pickle::levelOf(M->Xp);
	struct FStat { FString Big, Small; };
	const TArray<FStat> St = {
		{FString::FromInt(M->Played), TEXT("Matches played")},
		{FString::FromInt(M->Won), TEXT("Matches won")},
		{M->Played ? FString::Printf(TEXT("%d%%"), FMath::RoundToInt(100.f * M->Won / M->Played)) : FString(TEXT("-")), TEXT("Win rate")},
		{FString::FromInt(Lv.level), FString::Printf(TEXT("Level \u00b7 %.0f XP"), M->Xp)},
		{FString::FromInt(M->Coins), TEXT("Coins")},
		{FString::Printf(TEXT("%d / %d"), M->Trophies.Num(), int32(pickle::TOURS.size())), TEXT("Career trophies")},
		{FString::FromInt(M->CareerDone.Num()), TEXT("Career matches won")},
		{M->SurvBest ? FString::Printf(TEXT("Round %d"), M->SurvBest) : FString(TEXT("-")), TEXT("Best Survival run")}};
	const int32 Cols = 4; const float X0 = 72 * K, Gap = 16 * K, TW = FMath::Min(260 * K, (SW - 2 * X0 - Gap * (Cols - 1)) / Cols), TH = 120 * K;
	for (int32 I = 0; I < St.Num(); I++)
	{
		const float X = X0 + (I % Cols) * (TW + Gap), TY = Y + (I / Cols) * (TH + Gap);
		Round(Canvas, X, TY + 5 * K, TW, TH, 16 * K, Shade);
		Round(Canvas, X, TY, TW, TH, 16 * K, Hex(0x4034be, 0.75f), Hex(0x4034be, 0.75f), Hex(0x1e166e, 0.85f), Hex(0x1e166e, 0.85f));
		Text(Canvas, St[I].Big, X + 20 * K, TY + 16 * K, EF::HeadBlack, 46 * K, I == 3 ? Accent : White, 0, 0, 3 * K);
		Text(Canvas, St[I].Small, X + 20 * K, TY + 78 * K, EF::BodySemi, 15 * K, Dim);
	}
	Text(Canvas, TEXT("Ranked, match history and your account are coming to the Unreal version."), X0, Y + 2 * (TH + Gap) + 10 * K, EF::Body, 15 * K, Dim);
}

// ------------------------------------------------------------------ Multiplayer: a friend code (index.html #sMulti, net.js)
void ADinkHUD::MultiScreen(ADinkMatch* M)
{
	const float Y = PageHead(TEXT("Multiplayer"), DinkAct::Back);
	const float X0 = 72 * K, Gap = 20 * K, TW = FMath::Min(400 * K, (SW - 2 * X0 - 2 * Gap) / 3), TH = 300 * K;
	const bool Hosting = M->Net.IsValid() && M->NetRole == TEXT("host"), Joining = M->Net.IsValid() && M->NetRole == TEXT("guest");
	auto Card = [&](float X, uint32 G0, uint32 G1)
	{
		Round(Canvas, X, Y + 6 * K, TW, TH, 18 * K, Shade);
		const FLinearColor A = Hex(G0), B = Hex(G1), Mid = FMath::Lerp(A, B, 0.5f);
		Round(Canvas, X, Y, TW, TH, 18 * K, A, Mid, B, Mid);
	};
	// host: make a code, your friend types it (the website or this app)
	{
		const float X = X0;
		Card(X, 0x25e0a6, 0x0e8fb8);
		Text(Canvas, TEXT("HOST A GAME"), X + 26 * K, Y + 24 * K, EF::HeadBlack, 40 * K, White, 0, 0, 3 * K);
		Text(Canvas, TEXT("Get a code and give it to your friend"), X + 26 * K, Y + 74 * K, EF::BodySemi, 15 * K, WithA(White, 0.92f));
		if (Hosting)
		{
			Round(Canvas, X + 26 * K, Y + 108 * K, TW - 52 * K, 86 * K, 14 * K, Hex(0x0a0432, 0.55f));
			Text(Canvas, M->NetCode, X + TW / 2, Y + 118 * K, EF::HeadBlack, 62 * K, Accent, 1, 8 * K);
			BigButton(X + 26 * K, Y + TH - 76 * K, 170 * K, 46 * K, TEXT("Cancel"), DinkAct::NetCancel, 22 * K);
		}
		else BigButton(X + 26 * K, Y + TH - 76 * K, 200 * K, 46 * K, TEXT("Host a code"), DinkAct::NetHostA, 22 * K);
	}
	// join: type the code
	{
		const float X = X0 + TW + Gap;
		Card(X, 0x8b5cf6, 0x4c1d95);
		Text(Canvas, TEXT("JOIN A FRIEND"), X + 26 * K, Y + 24 * K, EF::HeadBlack, 40 * K, White, 0, 0, 3 * K);
		Text(Canvas, TEXT("Type the 6-character code they see"), X + 26 * K, Y + 74 * K, EF::BodySemi, 15 * K, WithA(White, 0.92f));
		Round(Canvas, X + 26 * K, Y + 108 * K, TW - 52 * K, 86 * K, 14 * K, Hex(0x0a0432, 0.55f));
		FString Shown = M->JoinText;
		for (int32 I = Shown.Len(); I < 6; I++) Shown.AppendChar(TEXT('_'));
		Text(Canvas, Shown, X + TW / 2, Y + 118 * K, EF::HeadBlack, 62 * K, M->JoinText.IsEmpty() ? WithA(White, 0.35f) : White, 1, 8 * K);
		if (Joining) BigButton(X + 26 * K, Y + TH - 76 * K, 170 * K, 46 * K, TEXT("Cancel"), DinkAct::NetCancel, 22 * K);
		else BigButton(X + 26 * K, Y + TH - 76 * K, 170 * K, 46 * K, TEXT("Join"), DinkAct::NetJoinA, 22 * K);
	}
	// local: two players on this computer (index.html's Local 2 players button)
	{
		const float X = X0 + 2 * (TW + Gap);
		Card(X, 0xff5aa0, 0xb0216a);
		Text(Canvas, TEXT("LOCAL 2 PLAYERS"), X + 26 * K, Y + 24 * K, EF::HeadBlack, 40 * K, White, 0, 0, 3 * K);
		const TArray<FString> Ls = WrapText(TEXT("One keyboard (or two gamepads): split-screen singles, or doubles as a team against the computer"), EF::BodySemi, 15 * K, TW - 52 * K);
		for (int32 I = 0; I < Ls.Num(); I++) Text(Canvas, Ls[I], X + 26 * K, Y + 74 * K + I * 21 * K, EF::BodySemi, 15 * K, WithA(White, 0.92f));
		BigButton(X + 26 * K, Y + TH - 76 * K, 170 * K, 46 * K, TEXT("Set up"), DinkAct::LocalOpen, 22 * K);
	}
	float TY = Y + TH + 26 * K;
	if (!M->NetStatus.IsEmpty()) { Text(Canvas, M->NetStatus, X0, TY, EF::BodyBold, 18 * K, Accent); TY += 32 * K; }
	Text(Canvas, TEXT("Plays with the website too: the same codes work at dink-pickelball.onrender.com (Multiplayer, signed in)."), X0, TY, EF::Body, 15 * K, Dim);
	Text(Canvas, TEXT("The host's settings are used: map, difficulty name, best of 1 or 3, weather."), X0, TY + 22 * K, EF::Body, 15 * K, Dim);
}

// ------------------------------------------------------------------ Local 2 players (index.html #sLocal)
void ADinkHUD::LocalScreen(ADinkMatch* M)
{
	float Y = PageHead(TEXT("Local 2 players"), DinkAct::Back);
	const float X = 72 * K;
	Section(TEXT("Format"), X, Y); Y += 24 * K;
	Y += Seg(X, Y, {TEXT("Singles: P1 vs P2"), TEXT("Doubles: P1 + P2 vs the computer")}, M->bLocalDoubles ? 1 : 0, DinkAct::LocalFmt) + 20 * K;
	Section(TEXT("Computer team (doubles)"), X, Y); Y += 24 * K;
	Y += Seg(X, Y, {ADinkMatch::DiffName(0), ADinkMatch::DiffName(1), ADinkMatch::DiffName(2), ADinkMatch::DiffName(3)}, M->DiffIndex, DinkAct::Diff0) + 26 * K;
	// the two players' keys (index.html .keys)
	const float CW = FMath::Min(560 * K, (SW - 2 * X - 20 * K) / 2), CH = 150 * K;
	const TCHAR* Who[2] = {TEXT("PLAYER 1"), TEXT("PLAYER 2")};
	const TCHAR* Ln[2][3] = {{TEXT("Move: W A S D  \u00b7  Hit: hold / release Space"), TEXT("Power: Left Shift  \u00b7  Curve: Q / E  \u00b7  Signature: F"), TEXT("Or the first gamepad")},
		{TEXT("Move: the arrows  \u00b7  Hit: hold / release Enter"), TEXT("Power: Right Shift  \u00b7  Curve: , / .  \u00b7  Signature: '"), TEXT("Or the second gamepad")}};
	for (int32 P = 0; P < 2; P++)
	{
		const float CX = X + P * (CW + 20 * K);
		Round(Canvas, CX, Y, CW, CH, 14 * K, Well);
		Text(Canvas, Who[P], CX + 20 * K, Y + 16 * K, EF::HeadX, 22 * K, P ? Pop : Accent, 0, 1 * K);
		for (int32 I = 0; I < 3; I++) Text(Canvas, Ln[P][I], CX + 20 * K, Y + 52 * K + I * 28 * K, I == 2 ? EF::Body : EF::BodySemi, 16 * K, I == 2 ? Dim : White);
	}
	Y += CH + 18 * K;
	Text(Canvas, TEXT("Singles: split screen, one against the other. Doubles: you two are a team against two computer players."), X, Y, EF::Body, 16 * K, Dim);
	Text(Canvas, FString::Printf(TEXT("Venue and length: your Quick match choices (%s, %s). You aim with your movement keys: left / right steer, up = deep, down = short."),
		*VenueName(M->MapChoice), M->BestOf > 1 ? TEXT("best of 3") : TEXT("one game to 11")), X, Y + 24 * K, EF::Body, 16 * K, Dim);
	Y += 64 * K;
	BigButton(X, FMath::Min(Y, SH - 80 * K), 260 * K, 58 * K, TEXT("Start"), DinkAct::LocalGo, 30 * K);
}

// ------------------------------------------------------------------ Ranked (index.html #sRanked, src/ui/ranked.js)
void ADinkHUD::RankedScreen(ADinkMatch* M)
{
	const float Y = PageHead(TEXT("Ranked"), DinkAct::Back);
	int32 Elo = 0, Rank = 0, Games = 0; bool bPlace = false; FString Shield;
	M->RankedRecord(Elo, Rank, Games, bPlace, Shield);
	const pickle::RankDef& R = pickle::RANKS[Rank];
	const FLinearColor RC = FLinearColor::FromSRGBColor(FColor::FromHex(UTF8_TO_TCHAR(R.col)));
	// the badge card
	const float X0 = 72 * K, CW = FMath::Min(520 * K, SW * 0.45f), CH = 330 * K;
	Round(Canvas, X0, Y + 6 * K, CW, CH, 18 * K, Shade);
	Round(Canvas, X0, Y, CW, CH, 18 * K, Hex(0x4034be, 0.8f), Hex(0x4034be, 0.8f), Hex(0x1e166e, 0.9f), Hex(0x1e166e, 0.9f));
	Circle(Canvas, X0 + 100 * K, Y + 100 * K, 66 * K, RC, FMath::Lerp(RC, FLinearColor::Black, 0.35f));
	Circle(Canvas, X0 + 100 * K, Y + 100 * K, 44 * K, WithA(White, 0.22f), WithA(White, 0.08f));
	Text(Canvas, FString::FromInt(Rank + 1), X0 + 100 * K, Y + 72 * K, EF::HeadBlack, 48 * K, White, 1);
	Text(Canvas, FString(UTF8_TO_TCHAR(R.name)).ToUpper(), X0 + 190 * K, Y + 46 * K, EF::HeadBlack, 46 * K, White, 0, 0, 3 * K);
	Text(Canvas, bPlace ? FString::Printf(TEXT("Placement: %d of %d games"), Games, pickle::PLACEMENT_GAMES) : FString::Printf(TEXT("%d ELO"), Elo),
		X0 + 192 * K, Y + 104 * K, EF::HeadX, 22 * K, Accent, 0, 0.5f * K);
	// progress to the next rank (or placement progress)
	{
		const float PX = X0 + 26 * K, PY = Y + 196 * K, PW = CW - 52 * K, PH = 14 * K;
		float F = 1; FString Lbl;
		if (bPlace) { F = float(Games) / pickle::PLACEMENT_GAMES; Lbl = TEXT("Your ELO and rank are set after the placement games"); }
		else if (Rank + 1 < pickle::RANK_COUNT)
		{
			const pickle::RankDef& N = pickle::RANKS[Rank + 1];
			F = FMath::Clamp(float(Elo - R.min) / float(N.min - R.min), 0.f, 1.f);
			Lbl = FString::Printf(TEXT("%d ELO to %s"), N.min - Elo, UTF8_TO_TCHAR(N.name));
		}
		else Lbl = TEXT("Top rank - the best player of all is the Pickle King");
		Round(Canvas, PX, PY, PW, PH, PH / 2, Hex(0x0a0432, 0.6f));
		if (F > 0.01f) Round(Canvas, PX, PY, FMath::Max(PH, PW * F), PH, PH / 2, Accent);
		Text(Canvas, Lbl, PX, PY + 24 * K, EF::BodySemi, 15 * K, Dim);
		if (!Shield.IsEmpty()) Text(Canvas, Shield, PX, PY + 48 * K, EF::BodySemi, 15 * K, Accent2);
	}
	BigButton(X0 + 26 * K, Y + CH - 70 * K, 300 * K, 48 * K, TEXT("Play ranked vs computer"), DinkAct::RankedGo, 22 * K);
	// the ladder
	const float LX = X0 + CW + 28 * K, LW = FMath::Min(360 * K, SW - LX - 72 * K), RH = 44 * K;
	Text(Canvas, TEXT("THE LADDER"), LX, Y, EF::HeadX, 16 * K, Accent2, 0, 1.5f * K);
	for (int32 I = pickle::RANK_COUNT - 1, Row = 0; I >= 0; I--, Row++)
	{
		const float RY = Y + 28 * K + Row * (RH + 6 * K);
		const bool Mine = I == Rank && !bPlace;
		Round(Canvas, LX, RY, LW, RH, 10 * K, Mine ? WithA(Accent, 0.22f) : Hex(0x0a0432, 0.45f));
		Circle(Canvas, LX + 24 * K, RY + RH / 2, 11 * K, FLinearColor::FromSRGBColor(FColor::FromHex(UTF8_TO_TCHAR(pickle::RANKS[I].col))), FLinearColor::FromSRGBColor(FColor::FromHex(UTF8_TO_TCHAR(pickle::RANKS[I].col))));
		Text(Canvas, UTF8_TO_TCHAR(pickle::RANKS[I].name), LX + 46 * K, RY + 10 * K, EF::HeadX, 20 * K, White);
		Text(Canvas, FString::Printf(TEXT("%d+"), pickle::RANKS[I].min), LX + LW - 16 * K, RY + 12 * K, EF::BodySemi, 15 * K, Dim, 2);
	}
	const float NY = FMath::Max(Y + CH, Y + 28 * K + pickle::RANK_COUNT * (RH + 6 * K)) + 22 * K;
	Text(Canvas, TEXT("10 placement games set your start. A win against a stronger computer pays more; a loss costs half a win."), X0, NY, EF::Body, 15 * K, Dim);
	Text(Canvas, TEXT("Online ranked, seasons' rewards, packs and the Pickle King board are coming to the Unreal version."), X0, NY + 22 * K, EF::Body, 15 * K, Dim);
}

// ------------------------------------------------------------------ the tabs not built yet
void ADinkHUD::Soon(ADinkMatch* M)
{
	const int32 I = FMath::Clamp(M->SoonTab, 0, 4);
	const float Y = PageHead(TABS[I], DinkAct::Back), X = 72 * K, W = FMath::Min(720 * K, SW - 2 * X), H = 150 * K;
	Round(Canvas, X, Y + 6 * K, W, H, 18 * K, Shade);
	Round(Canvas, X, Y, W, H, 18 * K, Hex(0x4034be, 0.72f), Hex(0x4034be, 0.72f), Hex(0x1e166e, 0.84f), Hex(0x1e166e, 0.84f));
	Round(Canvas, X + 22 * K, Y + 22 * K, 150 * K, 26 * K, 7 * K, Accent);
	Text(Canvas, TEXT("COMING SOON"), X + 97 * K, Y + 24 * K, EF::HeadBlack, 18 * K, Ink, 1, 1 * K);
	Text(Canvas, TEXT("Coming to the Unreal version"), X + 22 * K, Y + 60 * K, EF::HeadX, 30 * K, White);
	Text(Canvas, TAB_ABOUT[I], X + 22 * K, Y + 104 * K, EF::Body, 16 * K, Dim);
}

// ------------------------------------------------------------------ results (index.html #results)
void ADinkHUD::Results(ADinkMatch* M)
{
	DinkUI::Rect(Canvas, 0, 0, SW, SH, Hex(0x0a0432, 0.55f));
	const bool Won = M->Winner == M->MySide() || M->IsLocal();   // (local: someone here won - the happy banner, main.js)
	const int32 NL = M->ModeId == TEXT("ranked") ? FMath::Min(M->RankedLines.Num() - 1, 5) : M->ModeId == TEXT("koc") ? 1 : 0;
	const float W = FMath::Min(620 * K, SW * 0.94f), H = (410 + 22 * FMath::Max(NL, 0)) * K, X = SW / 2 - W / 2, Y = SH / 2 - H / 2;
	Round(Canvas, X, Y + 8 * K, W, H, 18 * K, Hex(0x0c043c, 0.35f));
	Round(Canvas, X, Y, W, H, 18 * K, Hex(0x4034be, 0.92f), Hex(0x4034be, 0.92f), Hex(0x1e166e, 0.96f), Hex(0x1e166e, 0.96f));
	// the sunburst behind the title (repeating conic rays, fading out)
	{
		const FLinearColor C = Won ? WithA(Accent, 0.16f) : WithA(Pop, 0.13f), C0 = WithA(C, 0.f);
		const FVector2D O(SW / 2, Y);
		for (int32 R = 0; R < 18; R++)
		{
			const float A0 = FMath::DegreesToRadians(R * 20.f), A1 = A0 + FMath::DegreesToRadians(7.f), Rr = 260 * K;
			FVector2D P0 = O + FVector2D(FMath::Cos(A0), FMath::Sin(A0)) * Rr, P1 = O + FVector2D(FMath::Cos(A1), FMath::Sin(A1)) * Rr;
			P0.Y = FMath::Max(P0.Y, Y); P1.Y = FMath::Max(P1.Y, Y);
			Poly(Canvas, {O, P0, P1}, {C, C0, C0});
		}
	}
	float TY = Y + 26 * K;
	Text(Canvas, M->ModeId == TEXT("career") && M->PlayedT >= 0 ? FString::Printf(TEXT("%s \u00b7 %s"), *FString(UTF8_TO_TCHAR(pickle::TOURS[M->PlayedT].name)).ToUpper(), *FString(UTF8_TO_TCHAR(pickle::TOURS[M->PlayedT].matches[M->PlayedI].round)).ToUpper())
		: M->ModeId == TEXT("survival") ? FString::Printf(TEXT("SURVIVAL \u00b7 ROUND %d"), M->SurvPlayed) : M->ModeId == TEXT("rally") ? FString(TEXT("RALLY SCORING"))
		: M->ModeId == TEXT("koc") ? FString(TEXT("KING OF THE COURT")) : M->ModeId == TEXT("mini") ? FString(TEXT("MINI PICKLEBALL"))
		: M->ModeId == TEXT("ranked") ? FString::Printf(TEXT("RANKED 1V1 \u00b7 VS %s"), *MatchDiff().ToUpper())
		: M->IsLocal() ? FString(TEXT("LOCAL 2 PLAYERS \u00b7 GREAT GAME!"))
		: pickle::Match.bestOf > 1 ? FString(TEXT("MATCH OVER \u00b7 BEST OF 3")) : FString(TEXT("MATCH OVER")), SW / 2, TY, EF::HeadX, 15 * K, Accent2, 1, 1.5f * K);
	TY += 26 * K;
	const FString Title = M->IsLocal() ? M->TeamName(M->Winner).ToUpper() + (M->bDoubles ? TEXT(" WIN!") : TEXT(" WINS!")) : Won ? FString(TEXT("YOU WIN!")) : M->TeamName(1 - M->MySide()).ToUpper() + (M->bDoubles ? TEXT(" WIN") : TEXT(" WINS"));
	Text(Canvas, Title, SW / 2, TY, EF::HeadBlack, 74 * K, Won ? Hex(0xf0ffc0) : Hex(0xffd0e2), 1, 0, 5 * K);
	TY += 94 * K;
	const FString Score = pickle::Match.bestOf > 1 ? FString::Printf(TEXT("Games %d - %d"), pickle::Match.games[0], pickle::Match.games[1]) : FString::Printf(TEXT("%d - %d"), pickle::Match.score[0], pickle::Match.score[1]);
	Round(Canvas, X + 26 * K, TY, W - 52 * K, 64 * K, 14 * K, Well);
	Text(Canvas, Score, SW / 2, TY + 8 * K, EF::HeadBlack, 40 * K, White, 1);
	Text(Canvas, FString::Printf(TEXT("%s vs %s (%s)"), *M->TeamName(0), *M->TeamName(1), M->IsOnline() ? TEXT("online") : M->IsLocal() && !M->bDoubles ? TEXT("local") : *MatchDiff()), SW / 2, TY + 74 * K, EF::BodySemi, 15 * K, Dim, 1);
	TY += 100 * K;
	FString Rw = FString::Printf(TEXT("+%d XP"), M->LastXp);
	if (M->LastCoins > 0) Rw += FString::Printf(TEXT("   +%d coins"), M->LastCoins);
	if (M->LevelUp > 0) Rw += FString::Printf(TEXT("   LEVEL UP! Level %d"), pickle::levelOf(M->Xp).level);
	if (M->ModeId == TEXT("career") && !M->CareerMsg.IsEmpty()) { Text(Canvas, M->CareerMsg.Replace(TEXT("\U0001F3C6 "), TEXT("")), SW / 2, TY - 22 * K, EF::BodyBold, 15 * K, Hex(0xffd23d), 1); TY += 4 * K; }
	if (M->IsLocal()) Rw = TEXT("Local matches don't count toward XP or coins");
	Text(Canvas, Rw, SW / 2, TY, EF::HeadX, 20 * K, Accent, 1, 0.5f * K);
	TY += 34 * K;
	if (M->ModeId == TEXT("ranked"))   // ranked.js: ELO before -> after, placement, promotion, shields, first win
		for (int32 I = 1; I <= NL; I++) { Text(Canvas, M->RankedLines[I], SW / 2, TY - 6 * K, EF::BodySemi, 15 * K, I == 1 ? White : Dim, 1); TY += 22 * K; }
	if (M->ModeId == TEXT("koc"))
	{
		Text(Canvas, FString::Printf(TEXT("%d challenger%s beaten \u00b7 best %d"), M->KocBeaten + (Won ? 1 : 0), M->KocBeaten + (Won ? 1 : 0) == 1 ? TEXT("") : TEXT("s"), M->KocBest), SW / 2, TY - 6 * K, EF::BodySemi, 15 * K, White, 1);
		TY += 22 * K;
	}
	const float BW = 220 * K, BH = 52 * K;
	const bool Surv = M->ModeId == TEXT("survival");
	BigButton(SW / 2 - BW - 10 * K, TY, BW, BH, Surv ? (Won ? TEXT("Next round") : TEXT("Start again")) : M->ModeId == TEXT("career") ? (!Won ? TEXT("Play again") : M->bCareerNext ? TEXT("Next match") : TEXT("Tours")) : TEXT("Rematch"), DinkAct::Rematch, 26 * K);
	const bool Hv = Button(SW / 2 + 10 * K, TY, BW, BH, DinkAct::Lobby);
	Skew(Canvas, SW / 2 + 10 * K, TY + 5 * K, BW, BH, 10, Shade, Shade, 9 * K);
	Skew(Canvas, SW / 2 + 10 * K, TY, BW, BH, 10, WithA(White, Hv ? 0.26f : 0.16f), WithA(White, Hv ? 0.2f : 0.1f), 9 * K);
	Text(Canvas, TEXT("LOBBY"), SW / 2 + 10 * K + BW / 2, TY + 12 * K, EF::HeadBlack, 26 * K, White, 1, 0.5f * K);
	if (M->RepHas())
	{   // replay.js: the results card's Watch replay (the last rally)
		const float CW = Measure(TEXT("WATCH REPLAY"), EF::HeadX, 16 * K, 0.4f * K).X + 26 * K;
		Chip(SW / 2 - CW / 2, TY + BH + 16 * K, TEXT("Watch replay"), DinkAct::Replay, false, 16 * K);
	}
}

// ------------------------------------------------------------------ in a match: broadcast scoreboard, callout, bars
void ADinkHUD::InMatch(ADinkMatch* M)
{
	// whose bars / meters this view shows: you; local 2 players: this half's player (split) or P1 and P2 (doubles)
	TArray<int32> Slots;
	if (M->bSplit) Slots.Add(ViewSlot); else { Slots.Add(0); if (M->IsLocal() && M->bDoubles) Slots.Add(1); }
	if (M->IsTut()) TutPanel(M);
	else
	{
	const float BX = 28 * K, BY = 24 * K, BW = 430 * K, RH = 44 * K;
	const int32 Hi = M->bSplit ? ViewSlot : M->IsLocal() ? 0 : M->MySide();   // the highlighted row: this view's side
	Skew(Canvas, BX, BY + 5 * K, BW, RH * 2 + 8 * K, 8, Shade, Shade, 8 * K);
	Skew(Canvas, BX, BY, BW, RH * 2 + 8 * K, 8, Hex(0x2a1f9e, 0.92f), Hex(0x160f5a, 0.94f), 8 * K);
	for (int S = 0; S < 2; S++)
	{
		const float Y = BY + 4 * K + S * RH, Sx = BX + (S == 0 ? 6 : 0) * K;
		if (pickle::Match.server == S) Circle(Canvas, Sx + 24 * K, Y + RH / 2, 6 * K, Accent, Accent);
		if (pickle::Sim.cfg.koc && pickle::Match.king == S)
		{   // the king's tag (the browser's crown)
			const float KW = 54 * K, KX = BX + BW - 128 * K;
			Round(Canvas, KX, Y + 9 * K, KW, RH - 18 * K, 5 * K, Hex(0xffd23d));
			Text(Canvas, TEXT("KING"), KX + KW / 2, Y + 12 * K, EF::HeadBlack, 15 * K, Ink, 1, 1 * K);
		}
		Text(Canvas, (S == 0 ? M->TeamName(0) : M->IsOnline() || (M->IsLocal() && !M->bDoubles) ? M->TeamName(1) : FString::Printf(TEXT("%s \u00b7 %s"), *M->TeamName(1), *MatchDiff())).ToUpper(),
			Sx + 40 * K, Y + 10 * K, EF::HeadX, 22 * K, White, 0, 0.5f * K);
		if (pickle::Match.bestOf > 1) Text(Canvas, FString::FromInt(pickle::Match.games[S]), BX + BW - 92 * K, Y + 12 * K, EF::HeadX, 20 * K, Dim, 1);
		Skew(Canvas, BX + BW - 62 * K, Y + 4 * K, 50 * K, RH - 8 * K, 8, S == Hi ? Accent : WithA(White, 0.14f), S == Hi ? Accent : WithA(White, 0.14f), 5 * K);
		Text(Canvas, FString::FromInt(pickle::Match.score[S]), BX + BW - 37 * K, Y + 5 * K, EF::HeadBlack, 30 * K, S == Hi ? Ink : White, 1);
	}
	if (M->ModeId == TEXT("survival")) Text(Canvas, FString::Printf(TEXT("SURVIVAL \u00b7 ROUND %d \u00b7 RALLY SCORING TO %d"), M->SurvPlayed, pickle::Match.target), BX + 6 * K, BY + RH * 2 + 18 * K, EF::HeadX, 14 * K, WithA(White, 0.85f), 0, 1.2f * K, 2 * K);
	else if (M->ModeId == TEXT("career") && M->PlayedT >= 0) Text(Canvas, FString::Printf(TEXT("%s \u00b7 %s"), *FString(UTF8_TO_TCHAR(pickle::TOURS[M->PlayedT].name)).ToUpper(), *FString(UTF8_TO_TCHAR(pickle::TOURS[M->PlayedT].matches[M->PlayedI].round)).ToUpper()), BX + 6 * K, BY + RH * 2 + 18 * K, EF::HeadX, 14 * K, WithA(White, 0.85f), 0, 1.2f * K, 2 * K);
	else if (M->ModeId == TEXT("koc")) Text(Canvas, FString::Printf(TEXT("KING OF THE COURT \u00b7 CHALLENGER %d \u00b7 CROWNS TO %d"), M->KocN, pickle::Match.target), BX + 6 * K, BY + RH * 2 + 18 * K, EF::HeadX, 14 * K, WithA(White, 0.85f), 0, 1.2f * K, 2 * K);
	else if (M->ModeId == TEXT("mini")) Text(Canvas, FString::Printf(TEXT("MINI PICKLEBALL \u00b7 RALLY SCORING TO %d"), pickle::Match.target), BX + 6 * K, BY + RH * 2 + 18 * K, EF::HeadX, 14 * K, WithA(White, 0.85f), 0, 1.2f * K, 2 * K);
	else if (M->ModeId == TEXT("ranked")) Text(Canvas, TEXT("RANKED 1V1 \u00b7 ELO RATED"), BX + 6 * K, BY + RH * 2 + 18 * K, EF::HeadX, 14 * K, WithA(White, 0.85f), 0, 1.2f * K, 2 * K);
	else if (M->IsOnline()) Text(Canvas, FString::Printf(TEXT("ONLINE \u00b7 CODE %s%s"), *M->NetCode, M->NetRole == TEXT("host") && !M->bPeerReady && M->RealT < M->PeerReadyBy ? TEXT(" \u00b7 WAITING FOR YOUR FRIEND TO LOAD IN") : TEXT("")), BX + 6 * K, BY + RH * 2 + 18 * K, EF::HeadX, 14 * K, WithA(White, 0.85f), 0, 1.2f * K, 2 * K);
	else if (M->IsLocal()) Text(Canvas, FString::Printf(TEXT("LOCAL 2 PLAYERS \u00b7 %s \u00b7 TO %d"), M->bDoubles ? TEXT("DOUBLES VS THE COMPUTER") : TEXT("SINGLES"), pickle::Match.target), BX + 6 * K, BY + RH * 2 + 18 * K, EF::HeadX, 14 * K, WithA(White, 0.85f), 0, 1.2f * K, 2 * K);
	else if (M->ModeId == TEXT("practice")) Text(Canvas, TEXT("RALLY PRACTICE \u00b7 NO SCORE \u00b7 ESC TO STOP"), BX + 6 * K, BY + RH * 2 + 18 * K, EF::HeadX, 14 * K, WithA(White, 0.85f), 0, 1.2f * K, 2 * K);
	else if (M->ModeId == TEXT("rally")) Text(Canvas, FString::Printf(TEXT("RALLY SCORING \u00b7 TO %d"), pickle::Match.target), BX + 6 * K, BY + RH * 2 + 18 * K, EF::HeadX, 14 * K, WithA(White, 0.85f), 0, 1.2f * K, 2 * K);
	else Text(Canvas, pickle::Match.bestOf > 1 ? FString::Printf(TEXT("GAME %d \u00b7 TO %d \u00b7 BEST OF %d"), pickle::Match.games[0] + pickle::Match.games[1] + 1, pickle::Match.target, pickle::Match.bestOf)
		: FString::Printf(TEXT("GAME TO %d"), pickle::Match.target), BX + 6 * K, BY + RH * 2 + 18 * K, EF::HeadX, 14 * K, WithA(White, 0.85f), 0, 1.2f * K, 2 * K);

	// signature meter (sim.js a.sig 0..1): fills from good hits and won points; F when full. Local 2 players: P1's and
	// P2's (split screen: this half's player)
	for (int32 N = 0; N < Slots.Num(); N++)
	{
		const int32 Sl = Slots[N], Idx = Sl ? M->SlotIdx(1) : M->MyIdx;
		if (Idx >= (int32)pickle::Sim.players.size()) continue;
		const pickle::Athlete& Me = pickle::Sim.players[Idx];
		const float X = BX + 6 * K, Y = BY + RH * 2 + 44 * K + N * 48 * K, W = 260 * K, H = 12 * K, Fill = float(FMath::Clamp(Me.sig, 0.0, 1.0));
		const bool Full = Fill >= 0.999f;
		const FString Who = M->IsLocal() ? (Sl ? TEXT("P2 \u00b7 ") : TEXT("P1 \u00b7 ")) : TEXT("");
		Text(Canvas, Who + DinkCust::SigName(Sl ? M->P2Look.Sig : M->MyLook.Sig).ToUpper() + (Me.sigArmed ? TEXT(" \u00b7 ARMED: NEXT HIT") : Full ? (Sl ? TEXT(" \u00b7 PRESS '") : TEXT(" \u00b7 PRESS F")) : TEXT("")),
			X, Y, EF::HeadX, 15 * K, Full || Me.sigArmed ? Accent : WithA(White, 0.85f), 0, 1 * K, 2 * K);
		Round(Canvas, X, Y + 22 * K, W, H, H / 2, Hex(0x0a0432, 0.6f));
		const float Pulse = Full ? 0.75f + 0.25f * FMath::Sin(Time * 8) : 1.f;
		if (Fill > 0) Round(Canvas, X, Y + 22 * K, FMath::Max(H, W * Fill), H, H / 2, WithA(Pop, Pulse), WithA(Accent, Pulse), WithA(Accent, Pulse), WithA(Pop, Pulse));
	}
	}
	// weather badge (weather.js #wxBadge): the sky and a wind arrow
	if (M->WxId != TEXT("clear"))
	{
		const FString Wn = M->WxId == TEXT("dusk") ? TEXT("SUNSET") : M->WxId.ToUpper() == TEXT("WIND") ? TEXT("WINDY") : M->WxId.ToUpper();
		const double Sp = FMath::Sqrt(M->WxX * M->WxX + M->WxZ * M->WxZ);
		const FString Tx = Sp > 0.05 ? FString::Printf(TEXT("%s \u00b7 WIND %.1f M/S"), *Wn, Sp) : Wn;
		const float TW = Measure(Tx, EF::HeadX, 16 * K, 1 * K).X + (Sp > 0.05 ? 64 : 28) * K, X = SW - 28 * K - TW, Y = 24 * K;
		Skew(Canvas, X, Y, TW, 36 * K, 8, Hex(0x160f5a, 0.85f), Hex(0x160f5a, 0.85f), 6 * K);
		Text(Canvas, Tx, X + 14 * K, Y + 8 * K, EF::HeadX, 16 * K, White, 0, 1 * K);
		if (Sp > 0.05)
		{   // the arrow: wind direction as seen from behind your baseline (x right, z toward the net = up)
			const float CX = X + TW - 26 * K, CY = Y + 18 * K, A = FMath::Atan2(float(-M->WxZ), float(M->WxX));
			const FVector2D D(FMath::Cos(A), FMath::Sin(A)), Nn(-D.Y, D.X);
			const FVector2D Tip = FVector2D(CX, CY) + D * 11 * K, Tail = FVector2D(CX, CY) - D * 10 * K;
			Poly(Canvas, {Tip, Tip - D * 8 * K + Nn * 6 * K, Tip - D * 8 * K - Nn * 6 * K}, {Accent2, Accent2, Accent2});
			Poly(Canvas, {Tail + Nn * 1.6f * K, Tip - D * 7 * K + Nn * 1.6f * K, Tip - D * 7 * K - Nn * 1.6f * K, Tail - Nn * 1.6f * K}, {Accent2, Accent2, Accent2, Accent2});
		}
	}

	// callout on a skewed band
	if (M->RealT < M->Msg.Until && !M->IntroOn())   // (held back during the walkout intro: it sat over the player's face)
	{
		const float CY = SH * 0.13f, TW = Measure(M->Msg.Title.ToUpper(), EF::HeadBlack, 58 * K, 1 * K).X + 80 * K;
		Skew(Canvas, SW / 2 - TW / 2, CY, TW, 74 * K, 12, Hex(0x160f5a, 0.82f), Hex(0x160f5a, 0.82f), 10 * K);
		Text(Canvas, M->Msg.Title.ToUpper(), SW / 2, CY + 6 * K, EF::HeadBlack, 58 * K, M->Msg.Color, 1, 1 * K, 3 * K);
		if (!M->Msg.Sub.IsEmpty()) Text(Canvas, M->Msg.Sub, SW / 2, CY + 86 * K, EF::BodySemi, 20 * K, White, 1, 0, 2 * K);
	}

	// charge bar (rally) / serve bar with its green zone (SERVE_ZONE 0.55-0.7 of the fill); local doubles: P1's on the
	// left, P2's on the right of the shared view
	for (int32 N = 0; N < Slots.Num(); N++)
	{
		const int32 Sl = Slots[N];
		if (!M->Charging(Sl)) continue;
		const bool Two = Slots.Num() > 1;
		const float W = (Two ? 300 : 380) * K, H = 18 * K, CX = Two ? SW * (N ? 0.72f : 0.28f) : SW / 2, X = CX - W / 2, Y = SH * 0.84f;
		const FString Who = M->IsLocal() ? (Sl ? TEXT("P2 \u00b7 ") : TEXT("P1 \u00b7 ")) : TEXT("");
		const float L = FMath::Clamp(M->ChargeLevel(Sl), 0.f, 1.f);
		Round(Canvas, X - 4 * K, Y - 4 * K, W + 8 * K, H + 8 * K, 9 * K, Hex(0x0a0432, 0.7f));
		if (M->ChargeServe(Sl))
		{
			DinkUI::Rect(Canvas, X + W * float(pickle::SERVE_ZONE[0]), Y, W * float(pickle::SERVE_ZONE[1] - pickle::SERVE_ZONE[0]), H, WithA(Good, 0.55f));
			Round(Canvas, X, Y, FMath::Max(H, W * L), H, H / 2, L >= pickle::SERVE_ZONE[0] && L <= pickle::SERVE_ZONE[1] ? Good : Accent2);
			Text(Canvas, Who + TEXT("SERVE \u00b7 LET GO IN THE GREEN"), CX, Y - 30 * K, EF::HeadX, 20 * K, White, 1, 1 * K, 2 * K);
		}
		else
		{
			Round(Canvas, X, Y, FMath::Max(H, W * L), H, H / 2, Accent2, FMath::Lerp(Accent2, Accent, L), FMath::Lerp(Accent2, Accent, L), Accent2);
			Text(Canvas, Who + (L >= 1 ? TEXT("FULL POWER") : TEXT("CHARGE")), CX, Y - 30 * K, EF::HeadX, 20 * K, White, 1, 1 * K, 2 * K);
		}
	}
	if (M->IntroOn()) { IntroCard(M); return; }   // (the controls hint sits where the card is: hidden meanwhile)
	if (M->RepCan()) Text(Canvas, TEXT("T \u00b7 WATCH THAT RALLY AGAIN"), SW / 2, SH - 62 * K, EF::HeadX, 16 * K, Accent, 1, 1 * K, 2 * K);
	if (M->IsLocal())
	{   // each player's keys (the split view's own; both in doubles)
		static const TCHAR* KL[2] = {TEXT("P1: W A S D move + aim \u00b7 Space hit \u00b7 L-Shift power \u00b7 Q / E curve \u00b7 F signature"),
			TEXT("P2: arrows move + aim \u00b7 Enter hit \u00b7 R-Shift power \u00b7 , / . curve \u00b7 ' signature")};
		for (int32 N = 0; N < Slots.Num(); N++)
			Text(Canvas, KL[Slots[N]], SW / 2, SH - (34 + 22 * (Slots.Num() - 1 - N)) * K, EF::BodySemi, 14 * K, WithA(White, 0.8f), 1, 0, 1.5f * K);
	}
	else Text(Canvas, TEXT("WASD move \u00b7 mouse aim \u00b7 hold / release click or Space to hit \u00b7 right-click power \u00b7 Q / E curve \u00b7 F signature \u00b7 Esc lobby"),
		SW / 2, SH - 34 * K, EF::BodySemi, 15 * K, WithA(White, 0.8f), 1, 0, 1.5f * K);
}

// index.html #intro (main.js introShow): bottom left, slides in for each player - who (lime), the name, the title pill,
// level / rank, the catchphrase, the skip hint
void ADinkHUD::IntroCard(ADinkMatch* M)
{
	const float Age = float(M->RealT - M->IntroShownAt);
	const float A = FMath::Clamp(Age / 0.25f, 0.f, 1.f), E = 1.f - FMath::Square(1.f - FMath::Clamp(Age / 0.35f, 0.f, 1.f));
	const float X = FMath::Clamp(SW * 0.06f, 20 * K, 90 * K) - 30 * K * (1 - E);
	float Y = SH - FMath::Clamp(SH * 0.14f, 60 * K, 150 * K);   // the card's bottom edge
	const FLinearColor Sh = Hex(0x000000, 0.55f * A);
	// bottom up: skip hint, catchphrase, meta, title, name, kick
	Y -= 16 * K; Text(Canvas, TEXT("SPACE / CLICK TO SKIP"), X, Y, EF::BodySemi, 12 * K, WithA(Dim, A), 0, 1 * K);
	if (!M->IntroPhrase.IsEmpty()) { Y -= 34 * K; Text(Canvas, M->IntroPhrase, X, Y, EF::BodySemi, 21 * K, WithA(White, A), 0, 0, 2 * K, Sh); }
	if (!M->IntroMeta.IsEmpty()) { Y -= 30 * K; Text(Canvas, M->IntroMeta, X, Y, EF::BodySemi, 17 * K, Hex(0xdbe6f7, A), 0, 0, 2 * K, Sh); }
	{
		const FString T = Up(M->IntroTitle);
		const float TW = Measure(T, EF::HeadX, 16 * K, 2 * K).X + 24 * K, TH = 28 * K;
		Y -= TH + 10 * K;
		Round(Canvas, X, Y, TW, TH, 8 * K, M->bIntroDev ? Hex(0xff3d8b, A) : WithA(Accent, A));
		Text(Canvas, T, X + 12 * K, Y + 5 * K, EF::HeadX, 16 * K, M->bIntroDev ? WithA(White, A) : Hex(0x16130a, A), 0, 2 * K);
	}
	{
		const float Px = FMath::Clamp(SH * 0.09f, 46 * K, 88 * K);
		Y -= Px * 1.02f;
		Text(Canvas, Up(M->IntroName), X, Y, EF::HeadBlack, Px, WithA(White, A), 0, 0.5f * K, 4 * K, Sh);
	}
	Y -= 24 * K; Text(Canvas, Up(M->IntroKick), X, Y, EF::HeadX, 15 * K, WithA(Accent, A), 0, 3 * K);
}

void ADinkHUD::DrawHUD()
{
	Super::DrawHUD();
	Buttons.Reset();
	if (!MatchActor.IsValid())
		{ TActorIterator<ADinkMatch> It(GetWorld()); if (It) MatchActor = *It; }
	ADinkMatch* M = MatchActor.Get();
	if (!M || !Canvas) return;
	// split-screen local 2 players: the second local player's HUD draws P2's half (only while the screen is split)
	ViewSlot = PlayerOwner && PlayerOwner != GetWorld()->GetFirstPlayerController() ? 1 : 0;
	if (ViewSlot == 1 && !(M->bSplit && M->Phase == EDinkPhase::Playing && !M->RepOn())) return;
	SW = Canvas->ClipX; SH = Canvas->ClipY; K = FMath::Min(SH / 900.f, SW / 1600.f);   // laid out on the browser's 1600 x 900 reference
	if (M->bSplit && M->Phase == EDinkPhase::Playing) K = FMath::Min(SH / 900.f, SW / 1000.f);   // a half: laid out for a 1000 x 900 view
	Time = float(M->RealT);
	{ float MX = -1, MY = -1; if (PlayerOwner && PlayerOwner->GetMousePosition(MX, MY)) Mouse = FVector2D(MX, MY); }

	if (M->RepOn()) { ReplayHud(M); FpsMeter(M); return; }
	if (M->Phase == EDinkPhase::Playing) { InMatch(M); FpsMeter(M); return; }
	if (M->Phase == EDinkPhase::Over) { Results(M); FpsMeter(M); return; }

	// the lobby: the backdrop covers the screen (the 3D world isn't drawn), the screen, the top bar over it
	Tex(Canvas, Backdrop(FMath::RoundToInt(FMath::Min(SW, 1920.f)), FMath::RoundToInt(FMath::Min(SW, 1920.f) * SH / SW)), 0, 0, SW, SH);
	switch (M->Screen)
	{
	case EDinkScreen::Home: Home(M); break;
	case EDinkScreen::Play: PlayScreen(M); break;
	case EDinkScreen::Quick: Quick(M); break;
	case EDinkScreen::Settings: Settings(M); break;
	case EDinkScreen::Customize: Customize(M); break;
	case EDinkScreen::Modes: Modes(M); break;
	case EDinkScreen::Career: CareerScreen(M); break;
	case EDinkScreen::Practice: PracticeScreen(M); break;
	case EDinkScreen::Stats: StatsScreen(M); break;
	case EDinkScreen::Multi: MultiScreen(M); break;
	case EDinkScreen::Local: LocalScreen(M); break;
	case EDinkScreen::Ranked: RankedScreen(M); break;
	case EDinkScreen::Shop: ShopScreen(M); break;
	default: Soon(M); break;
	}
	TopBar(M);
	// toast (index.html .toastMsg)
	if (M->RealT < M->ToastUntil && !M->ToastText.IsEmpty())
	{
		const float TW = Measure(M->ToastText, EF::BodyBold, 15 * K).X + 32 * K, TH = 44 * K;
		Round(Canvas, SW - 22 * K - TW, SH - 22 * K - TH, TW, TH, 12 * K, Hex(0x0a0432, 0.88f));
		Text(Canvas, M->ToastText, SW - 22 * K - TW + 16 * K, SH - 22 * K - TH + 12 * K, EF::BodyBold, 15 * K, White);
	}
	if (M->bNewsOpen) NewsOverlay(M);
	FpsMeter(M);
}

void ADinkHUD::NewsOverlay(ADinkMatch* M)
{
	Button(0, 0, SW, SH, DinkAct::None);   // (the page under it takes no clicks)
	DinkUI::Rect(Canvas, 0, 0, SW, SH, Hex(0x0a0432, 0.62f));
	const float W = FMath::Min(860 * K, SW - 80 * K), Pad = 30 * K, IW = W - 2 * Pad - 22 * K;
	// lay the entries out first (wrapped lines) to size the card
	struct FLn { FString S; int32 Kind; };   // 0 head, 1 bullet line, 2 continuation
	TArray<FLn> Ls; float CH = 0;
	for (const FDinkNews& N : DinkNews())
	{
		Ls.Add({FString::Printf(TEXT("%s|%s"), N.Ver, N.Title), 0}); CH += 44 * K;
		for (const TCHAR* L : N.Lines)
		{
			const TArray<FString> W2 = WrapText(L, EF::BodySemi, 16 * K, IW);
			for (int32 I = 0; I < W2.Num(); I++) { Ls.Add({W2[I], I ? 2 : 1}); CH += 23 * K; }
			CH += 4 * K;
		}
		CH += 14 * K;
	}
	const float HeadH = 92 * K, H = FMath::Min(SH - 120 * K, HeadH + CH + Pad), X = (SW - W) / 2, Y = (SH - H) / 2;
	Round(Canvas, X, Y + 8 * K, W, H, 22 * K, Shade);
	Round(Canvas, X, Y, W, H, 22 * K, Hex(0x4034be, 0.97f), Hex(0x4034be, 0.97f), Hex(0x1e166e, 0.98f), Hex(0x1e166e, 0.98f));
	Text(Canvas, TEXT("WHAT'S NEW"), X + Pad, Y + 26 * K, EF::HeadBlack, 40 * K, White, 0, 0.5f * K, 3 * K, Shade);
	BigButton(X + W - Pad - 200 * K, Y + 24 * K, 200 * K, 50 * K, TEXT("Let's play"), DinkAct::NewsClose, 26 * K);
	float TY = Y + HeadH;
	const float Bottom = Y + H - Pad * 0.6f;
	for (const FLn& L : Ls)
	{
		if (TY > Bottom - 20 * K) break;
		if (L.Kind == 0)
		{
			FString V, T; L.S.Split(TEXT("|"), &V, &T);
			const float VW = Text(Canvas, TEXT("v") + V, X + Pad, TY + 6 * K, EF::HeadBlack, 26 * K, Accent, 0, 0.3f * K);
			const float TW2 = Text(Canvas, Up(T), X + Pad + VW + 14 * K, TY + 10 * K, EF::HeadX, 21 * K, White, 0, 0.6f * K);
			if (M->NewsSeenBefore.IsEmpty() || DinkVersionNewer(V, M->NewsSeenBefore))
			{
				const float NX = X + Pad + VW + 28 * K + TW2;
				Skew(Canvas, NX, TY + 9 * K, 56 * K, 24 * K, 12, Pop, Pop, 5 * K);
				Text(Canvas, TEXT("NEW"), NX + 28 * K, TY + 12 * K, EF::HeadX, 16 * K, White, 1, 1 * K);
			}
			TY += 44 * K;
			continue;
		}
		if (L.Kind == 1) { Circle(Canvas, X + Pad + 8 * K, TY + 11 * K, 3.5f * K, Accent2, Accent2); TY += 4 * K; }
		Text(Canvas, L.S, X + Pad + 22 * K, TY - (L.Kind == 1 ? 4 * K : 0), EF::BodySemi, 16 * K, WithA(White, 0.92f));
		TY += 23 * K;
	}
}

void ADinkHUD::FpsMeter(ADinkMatch* M)
{
	if (!M->bShowFps || ViewSlot != 0 || M->FpsShown <= 0) return;
	// perf.js perfShow: FPS, the longer of CPU / GPU time per frame, how fast it could run, the automatic resolution
	// (without a usable GPU timer - Apple GPUs - it shows the time between frames instead of "could run")
	FString S;
	if (ADinkMatch::bGpuTimer && M->GpuShown > 0)
	{
		const float Ms = FMath::Max(M->CpuShown, M->GpuShown), Could = 1000.f / FMath::Max(0.5f, Ms);
		S = FString::Printf(TEXT("%d FPS \u00b7 %.1f ms \u00b7 could run ~%d"), FMath::RoundToInt(M->FpsShown), Ms, FMath::Min(999, FMath::RoundToInt(Could)));
	}
	else S = FString::Printf(TEXT("%d FPS \u00b7 %.1f ms a frame \u00b7 slowest %.0f ms"), FMath::RoundToInt(M->FpsShown), 1000.f / FMath::Max(1.f, M->FpsShown), M->WorstShown);
	if (M->DynScale < 0.999) S += FString::Printf(TEXT(" \u00b7 %d%% res"), FMath::RoundToInt(M->DynScale * 100));
	const float Px = 12 * FMath::Max(K, 0.8f), TW = Measure(S, EF::BodyBold, Px).X + 18 * FMath::Max(K, 0.8f), TH = Px * 1.9f;
	Round(Canvas, SW - 12 * K - TW, SH - 10 * K - TH, TW, TH, 6 * K, Hex(0x0a0832, 0.72f));
	Text(Canvas, S, SW - 12 * K - TW + 9 * FMath::Max(K, 0.8f), SH - 10 * K - TH + Px * 0.4f, EF::BodyBold, Px, White);
}

float ADinkHUD::Chip(float X, float Y, const FString& Label, int32 Act, bool bOn, float Px)
{
	const float W = Measure(Up(Label), EF::HeadX, Px, 0.4f * K).X + 26 * K, H = Px * 1.9f;
	const bool Hv = Button(X, Y, W, H, Act);
	if (bOn) { Skew(Canvas, X, Y + 3 * K, W, H, 10, AccentD, AccentD, 6 * K); Skew(Canvas, X, Y, W, H, 10, Accent, Accent, 6 * K); }
	else Skew(Canvas, X, Y, W, H, 10, WithA(White, Hv ? 0.22f : 0.12f), WithA(White, Hv ? 0.22f : 0.12f), 6 * K);
	Text(Canvas, Up(Label), X + W / 2, Y + H * 0.2f, EF::HeadX, Px, bOn ? Ink : White, 1, 0.4f * K);
	return W;
}

// index.html #tutPanel (tutorial.js tutRender / freeRender, modes.js targetPanel): the step, its text, progress dots,
// feedback, the quiz's answers, the ball machine's feeds, Target Practice's score; Skip / Play / Exit
void ADinkHUD::TutPanel(ADinkMatch* M)
{
	const pickle::Tutorial& T = *M->Tut;
	const float X = 28 * K, Y0 = 24 * K, W = 500 * K, PadX = 24 * K, IW = W - 2 * PadX;
	const bool bFree = T.free.has_value(), bTgt = bFree && T.free->kind == "target";
	const FString Fb = UTF8_TO_TCHAR(T.fb.c_str());
	const bool bQuiz = Fb.StartsWith(TEXT("<div class=\"quizQ\"")), bGood = Fb.Contains(TEXT("\"good\"")), bBad = Fb.Contains(TEXT("\"bad\""));
	const TArray<FString> Body = bFree ? TArray<FString>() : WrapText(ADinkMatch::HtmlText(UTF8_TO_TCHAR(T.text.c_str())), EF::Body, 16 * K, IW);
	const TArray<FString> FbL = WrapText(ADinkMatch::HtmlText(bQuiz ? FString(UTF8_TO_TCHAR(T.quiz.q.c_str())) : Fb), bQuiz ? EF::BodySemi : EF::BodyBold, 17 * K, IW);
	const TArray<FString> Sub = bTgt ? WrapText(TEXT("Land your shots in the targets: small ones score more, the centre doubles it, two in a row starts a streak."), EF::Body, 15 * K, IW) : TArray<FString>();
	// the feed chips' rows (free practice)
	int32 ChipRows = 1;
	if (bFree)
	{
		float Cx = 0;
		for (const auto& F : pickle::FREE_FEEDS)
		{
			const float Wd = Measure(Up(UTF8_TO_TCHAR(F.second.c_str())), EF::HeadX, 15 * K, 0.4f * K).X + 26 * K;
			if (Cx > 0 && Cx + Wd > IW) { Cx = 0; ChipRows++; }
			Cx += Wd + 6 * K;
		}
	}
	// the height first, then the card, then the contents
	const int32 Need = bFree ? 0 : pickle::tutSteps()[size_t(T.step)].need;
	float H = 20 * K + 22 * K + 48 * K + Body.Num() * 23 * K + (Need > 0 ? 26 * K : 0);
	if (bFree) H += 4 * K + ChipRows * 40 * K + 6 * K + (bTgt ? 72 * K + Sub.Num() * 20 * K + 6 * K : 28 * K);
	H += FbL.Num() * 24 * K + (FbL.Num() ? 8 * K : 0) + (bQuiz ? 46 * K : 0) + 4 * K + 30 * K + 20 * K;
	Round(Canvas, X, Y0 + 5 * K, W, H, 18 * K, Shade);
	Round(Canvas, X, Y0, W, H, 18 * K, Hex(0x2a1f9e, 0.93f), Hex(0x2a1f9e, 0.93f), Hex(0x160f5a, 0.95f), Hex(0x160f5a, 0.95f));
	float Y = Y0 + 20 * K;
	Text(Canvas, Up(UTF8_TO_TCHAR(T.stepLabel.c_str())), X + PadX, Y, EF::HeadX, 15 * K, Accent2, 0, 1.2f * K); Y += 22 * K;
	Text(Canvas, Up(UTF8_TO_TCHAR(T.title.c_str())), X + PadX, Y, EF::HeadBlack, 36 * K, White, 0, 0.5f * K, 2 * K); Y += 48 * K;
	for (const FString& L : Body) { Text(Canvas, L, X + PadX, Y, EF::Body, 16 * K, WithA(White, 0.92f)); Y += 23 * K; }
	if (Need > 0)
	{   // tutDots
		for (int32 I = 0; I < Need; I++) Circle(Canvas, X + PadX + 8 * K + I * 24 * K, Y + 12 * K, 7 * K, I < T.count ? Accent : WithA(White, 0.25f), I < T.count ? Accent : WithA(White, 0.25f));
		Y += 26 * K;
	}
	if (bFree)
	{   // the machine's feeds (FREE_FEEDS)
		float Cx = X + PadX; Y += 4 * K;
		for (size_t I = 0; I < pickle::FREE_FEEDS.size(); I++)
		{
			const FString Lb = UTF8_TO_TCHAR(pickle::FREE_FEEDS[I].second.c_str());
			const float Wd = Measure(Up(Lb), EF::HeadX, 15 * K, 0.4f * K).X + 26 * K;
			if (Cx > X + PadX && Cx + Wd > X + PadX + IW) { Cx = X + PadX; Y += 40 * K; }
			Cx += Chip(Cx, Y, Lb, DinkAct::TutFeed + int32(I), pickle::FREE_FEEDS[I].first == T.free->kind, 15 * K) + 6 * K;
		}
		Y += 46 * K;
		if (bTgt)
		{   // modes.js targetPanel: points, seconds, streak, best
			const FString Val[4] = {FString::Printf(TEXT("%.0f"), T.target.score), FString::Printf(TEXT("%d"), int32(FMath::CeilToDouble(T.target.left))),
				FString::Printf(TEXT("x%g"), T.target.streak()), FString::Printf(TEXT("%d"), M->TargetBest)};
			const TCHAR* Lab[4] = {TEXT("POINTS"), TEXT("SECONDS"), TEXT("STREAK"), TEXT("BEST")};
			const float BW = (IW - 3 * 8 * K) / 4;
			for (int32 I = 0; I < 4; I++)
			{
				const float BX = X + PadX + I * (BW + 8 * K);
				Round(Canvas, BX, Y, BW, 64 * K, 10 * K, Well);
				Text(Canvas, Val[I], BX + BW / 2, Y + 4 * K, EF::HeadBlack, 30 * K, I == 0 ? Accent : White, 1);
				Text(Canvas, Lab[I], BX + BW / 2, Y + 42 * K, EF::HeadX, 12 * K, Dim, 1, 1 * K);
			}
			Y += 72 * K;
			for (const FString& L : Sub) { Text(Canvas, L, X + PadX, Y, EF::Body, 15 * K, Dim); Y += 20 * K; }
			Y += 6 * K;
		}
		else
		{
			const pickle::FreePractice& F = *T.free;
			Text(Canvas, F.kind == "serve" ? FString::Printf(TEXT("Serves in: %d"), F.ins) : FString::Printf(TEXT("Hits: %d · in: %d · sweet spot: %d"), F.hits, F.ins, F.perfect),
				X + PadX, Y, EF::BodyBold, 17 * K, White);
			Y += 28 * K;
		}
	}
	for (const FString& L : FbL) { Text(Canvas, L, X + PadX, Y, bQuiz ? EF::BodySemi : EF::BodyBold, 17 * K, bQuiz ? White : bGood ? Good : bBad ? Bad : White); Y += 24 * K; }
	if (FbL.Num()) Y += 8 * K;
	if (bQuiz)
	{
		float Cx = X + PadX;
		for (size_t I = 0; I < T.quiz.opts.size() && I < 4; I++) Cx += Chip(Cx, Y, UTF8_TO_TCHAR(T.quiz.opts[I].c_str()), DinkAct::TutQuiz + int32(I), false, 17 * K) + 8 * K;
		Y += 46 * K;
	}
	// Skip / Play a match / Play again, Exit
	float Cx = X + PadX; Y += 4 * K;
	if (T.showSkip) Cx += Chip(Cx, Y, TEXT("Skip step"), DinkAct::TutSkip, false, 16 * K) + 8 * K;
	if (T.showPlay) Cx += Chip(Cx, Y, TEXT("Play a match"), DinkAct::TutPlay, true, 16 * K) + 8 * K;
	if (bTgt && T.target.over) Cx += Chip(Cx, Y, TEXT("Play again"), DinkAct::TutAgain, true, 16 * K) + 8 * K;
	Chip(Cx, Y, UTF8_TO_TCHAR(T.exitLabel.c_str()), DinkAct::TutExit, false, 16 * K);
}

void ADinkHUD::ReplayHud(ADinkMatch* M)
{
	const pickle::ReplayBar B = M->Rep->bar();
	const float Pulse = 0.8f + 0.2f * FMath::Sin(Time * 4);
	Skew(Canvas, 28 * K, 29 * K, 200 * K, 52 * K, 10, Shade, Shade, 8 * K);
	Skew(Canvas, 28 * K, 24 * K, 200 * K, 52 * K, 10, WithA(Pop, Pulse), WithA(Pop, Pulse), 8 * K);
	Circle(Canvas, 54 * K, 50 * K, 8 * K, White, White);
	Text(Canvas, TEXT("REPLAY"), 140 * K, 30 * K, EF::HeadBlack, 34 * K, White, 1, 1 * K);
	const float W = FMath::Min(640 * K, SW * 0.8f), X = SW / 2 - W / 2, Y = SH - 104 * K;
	Round(Canvas, X - 18 * K, Y - 52 * K, W + 36 * K, 100 * K, 14 * K, Hex(0x160f5a, 0.85f));
	Text(Canvas, FString(UTF8_TO_TCHAR(B.why.c_str())).ToUpper(), X, Y - 42 * K, EF::HeadX, 18 * K, White, 0, 1 * K);
	Text(Canvas, FString(UTF8_TO_TCHAR(B.speed.c_str())).ToUpper(), X + W, Y - 42 * K, EF::HeadX, 16 * K, Accent2, 2, 1 * K);
	Round(Canvas, X, Y, W, 10 * K, 5 * K, Well);
	Round(Canvas, X, Y, FMath::Max(10 * K, W * float(B.progress)), 10 * K, 5 * K, Accent);
	Text(Canvas, TEXT("Space: speed · Left / Right: skip 1.5 s · T or Esc: close"), X, Y + 20 * K, EF::BodySemi, 14 * K, Dim);
	const float CW = Measure(TEXT("CLOSE"), EF::HeadX, 14 * K, 0.4f * K).X + 26 * K;
	Chip(X + W - CW, Y + 16 * K, TEXT("Close"), DinkAct::Replay, false, 14 * K);
}
