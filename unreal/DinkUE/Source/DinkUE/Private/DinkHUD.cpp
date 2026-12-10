#include "DinkHUD.h"

#include "DinkMatch.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "EngineUtils.h"

#include "pickle/sim.h"

using namespace pickle;

void ADinkHUD::Text(const FString& S, float X, float Y, float Scale, FLinearColor Col, bool Center, bool Big)
{
	if (S.IsEmpty()) return;
	UFont* F = Big ? GEngine->GetLargeFont() : GEngine->GetMediumFont();
	float W = 0, H = 0;
	GetTextSize(S, W, H, F, Scale);
	const float Px = Center ? X - W / 2 : X;
	DrawText(S, FLinearColor(0, 0, 0, 0.7f), Px + 2 * Scale, Y + 2 * Scale, F, Scale);   // drop shadow
	DrawText(S, Col, Px, Y, F, Scale);
}

void ADinkHUD::Box(float X, float Y, float W, float H, FLinearColor Col) { DrawRect(Col, X, Y, W, H); }

void ADinkHUD::DrawHUD()
{
	Super::DrawHUD();
	if (!MatchActor.IsValid())
		{ TActorIterator<ADinkMatch> It(GetWorld()); if (It) MatchActor = *It; }
	ADinkMatch* M = MatchActor.Get();
	if (!M || !Canvas) return;
	const float SW = Canvas->ClipX, SH = Canvas->ClipY, K = SH / 1080.f;   // sizes for a 1080p screen
	const FLinearColor Lime(0.83f, 1.f, 0.23f), White = FLinearColor::White, Dim(1, 1, 1, 0.75f);

	if (M->Phase == EDinkPhase::Title || M->Phase == EDinkPhase::Over)
	{
		Box(0, 0, SW, SH, FLinearColor(0.02f, 0.04f, 0.1f, 0.55f));
		float Y = SH * 0.2f;
		if (M->Phase == EDinkPhase::Title)
		{
			Text(TEXT("DINK! Pickleball"), SW / 2, Y, 3.2f * K, Lime, true, true); Y += 110 * K;
			Text(TEXT("Unreal preview"), SW / 2, Y, 1.6f * K, Dim, true); Y += 90 * K;
		}
		else
		{
			const bool Won = M->Winner == 0;
			Text(Won ? TEXT("YOU WIN!") : TEXT("YOU LOSE"), SW / 2, Y, 3.4f * K, Won ? Lime : FLinearColor(1.f, 0.45f, 0.45f), true, true); Y += 120 * K;
			Text(Match.bestOf > 1
				? FString::Printf(TEXT("%s %d - %d %s (games, %s)"), *M->TeamName(0), Match.games[0], Match.games[1], *M->TeamName(1), ADinkMatch::DiffName(M->DiffIndex))
				: FString::Printf(TEXT("%s %d - %d %s (%s)"), *M->TeamName(0), Match.score[0], Match.score[1], *M->TeamName(1), ADinkMatch::DiffName(M->DiffIndex)),
				SW / 2, Y, 1.8f * K, White, true); Y += 90 * K;
		}
		Text(TEXT("Computer level (keys 1-4):"), SW / 2, Y, 1.5f * K, Dim, true); Y += 50 * K;
		const float CW = 250 * K, X0 = SW / 2 - CW * 2;
		for (int I = 0; I < 4; I++)
		{
			const bool On = I == M->DiffIndex;
			Box(X0 + I * CW + 8 * K, Y, CW - 16 * K, 56 * K, On ? FLinearColor(0.83f, 1.f, 0.23f, 0.95f) : FLinearColor(1, 1, 1, 0.12f));
			Text(FString::Printf(TEXT("%d  %s"), I + 1, ADinkMatch::DiffName(I)), X0 + I * CW + CW / 2, Y + 12 * K, 1.5f * K,
				On ? FLinearColor(0.05f, 0.08f, 0.15f) : White, true);
		}
		Y += 80 * K;
		Text(FString::Printf(TEXT("M  map: %s%s      C  court colours: %s"), *ADinkMatch::MapName(M->MapChoice),
			M->MapChoice == TEXT("random") ? *FString::Printf(TEXT(" (now %s)"), *ADinkMatch::MapName(M->MapId)) : TEXT(""), *M->CourtTheme),
			SW / 2, Y, 1.4f * K, White, true);
		Y += 50 * K;
		Text(FString::Printf(TEXT("F  format: %s      B  match: %s"), M->bDoubles ? TEXT("Doubles (you + a computer partner)") : TEXT("Singles"),
			M->BestOf > 1 ? TEXT("best of 3 games") : TEXT("one game")), SW / 2, Y, 1.4f * K, White, true);
		Y += 70 * K;
		Text(M->Phase == EDinkPhase::Title ? TEXT("Click or press Enter to play") : TEXT("Click or press Enter to play again"), SW / 2, Y, 2.0f * K, Lime, true); Y += 80 * K;
		Text(TEXT("WASD move  -  mouse aims  -  hold and release click or Space to hit (longer = harder)"), SW / 2, Y, 1.3f * K, Dim, true); Y += 40 * K;
		Text(TEXT("right-click = power shot  -  Q / E curve  -  Esc quits"), SW / 2, Y, 1.3f * K, Dim, true);
		return;
	}

	// scoreboard (singles: your score, the computer's, who serves)
	const float BX = 30 * K, BY = 30 * K, BW = 520 * K, RH = 52 * K;
	Box(BX, BY, BW, RH * 2 + 10 * K, FLinearColor(0.03f, 0.05f, 0.12f, 0.8f));
	for (int S = 0; S < 2; S++)
	{
		const float Y = BY + 5 * K + S * RH;
		if (Match.server == S) Box(BX + 14 * K, Y + RH / 2 - 7 * K, 14 * K, 14 * K, Lime);
		Text(S == 0 ? M->TeamName(0).ToUpper() : FString::Printf(TEXT("%s - %s"), *M->TeamName(1).ToUpper(), ADinkMatch::DiffName(M->DiffIndex)), BX + 42 * K, Y + 10 * K, 1.4f * K, White);
		if (Match.bestOf > 1) Text(FString::FromInt(Match.games[S]), BX + BW - 100 * K, Y + 12 * K, 1.3f * K, Dim, false);
		Text(FString::FromInt(Match.score[S]), BX + BW - 50 * K, Y + 4 * K, 1.9f * K, S == 0 ? Lime : White, false, true);
	}
	Text(Match.bestOf > 1 ? FString::Printf(TEXT("Game %d - to %d - best of %d (games in grey)"), Match.games[0] + Match.games[1] + 1, Match.target, Match.bestOf)
		: FString::Printf(TEXT("Game to %d"), Match.target), BX, BY + RH * 2 + 20 * K, 1.1f * K, Dim);

	// callout
	if (M->RealT < M->Msg.Until)
	{
		Text(M->Msg.Title, SW / 2, SH * 0.16f, 2.6f * K, M->Msg.Color, true, true);
		Text(M->Msg.Sub, SW / 2, SH * 0.16f + 90 * K, 1.4f * K, White, true);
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
			Text(TEXT("SERVE - let go in the green"), SW / 2, Y - 40 * K, 1.2f * K, White, true);
		}
		else
		{
			Box(X, Y, W * L, H, FLinearColor::LerpUsingHSV(FLinearColor(0.83f, 1.f, 0.23f), FLinearColor(1.f, 0.35f, 0.5f), L));
			Text(L >= 1 ? TEXT("FULL POWER") : TEXT("CHARGE"), SW / 2, Y - 40 * K, 1.2f * K, White, true);
		}
	}
	Text(TEXT("WASD move - mouse aim - hold/release click or Space to hit - right-click power - Q/E curve - Esc menu"),
		SW / 2, SH - 44 * K, 1.1f * K, Dim, true);
}
