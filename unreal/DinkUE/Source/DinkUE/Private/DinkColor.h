// Colour helpers shared by the athlete and the crowd: three.js Color maths (hex -> linear, HSL on linear values).
#pragma once
#include "CoreMinimal.h"

namespace DinkColor
{
// three.js Color maths on linear values (the game's colours are sRGB hex, three works in linear sRGB)
inline FLinearColor Lin(const FString& Hex) { return FLinearColor::FromSRGBColor(FColor::FromHex(Hex)); }
inline FLinearColor LerpC(const FLinearColor& A, const FLinearColor& B, float T) { return A + (B - A) * T; }
inline void ToHSL(const FLinearColor& C, float& H, float& S, float& L)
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
inline float Hue2(float P, float Q, float T)
{
	if (T < 0) T += 1; if (T > 1) T -= 1;
	if (T < 1.f / 6) return P + (Q - P) * 6 * T;
	if (T < 0.5f) return Q;
	if (T < 2.f / 3) return P + (Q - P) * 6 * (2.f / 3 - T);
	return P;
}
inline FLinearColor FromHSL(float H, float S, float L)
{
	H = H - FMath::FloorToFloat(H); S = FMath::Clamp(S, 0.f, 1.f); L = FMath::Clamp(L, 0.f, 1.f);
	if (S == 0) return FLinearColor(L, L, L);
	const float P = L <= 0.5f ? L * (1 + S) : L + S - L * S, Q = 2 * L - P;
	return FLinearColor(Hue2(Q, P, H + 1.f / 3), Hue2(Q, P, H), Hue2(Q, P, H - 1.f / 3));
}
inline FLinearColor TrimColor(const FString& Hex)   // models.js trimColor
{
	const FLinearColor C = Lin(Hex); float H, S, L; ToHSL(C, H, S, L);
	return L > 0.62f ? FromHSL(H, S + 0.05f, L - 0.42f) : LerpC(C, FLinearColor::White, 0.86f);
}

inline FLinearColor OffsetL(const FLinearColor& C, float DL) { float H, S, L; ToHSL(C, H, S, L); return FromHSL(H, S, L + DL); }   // offsetHSL(0, 0, dl)
inline FLinearColor FromInt(uint32 Hex) { return FLinearColor::FromSRGBColor(FColor((Hex >> 16) & 255, (Hex >> 8) & 255, Hex & 255)); }   // setHex
}
