// Drawing kit for the menus, in the browser game's v2.13 lobby style (index.html: the "Rally Pop" theme tokens, the
// Barlow / Barlow Condensed fonts, skewed parallelogram buttons, gradient cards, the blue -> violet backdrop with its
// glows, halftone dots and court-line stripes). Everything is Canvas drawing: no UMG or texture assets. The fonts
// are the TrueType files in Content/DinkRaw/Fonts (unreal/DinkUE/Fonts, copied by Tools/import_ui.py), loaded at run
// time into runtime-cached fonts so the text is rasterized at its real pixel size.
// Canvas colours are used as given (gamma space), so the CSS hex colours go in unchanged (Hex).
#pragma once
#include "CoreMinimal.h"

class UCanvas;
class UTexture2D;
class UFont;

namespace DinkUI
{
// font styles: Barlow Condensed italic (the CSS --head: 700 / 800 / 900) and Barlow (--font: 500 / 600 / 700)
enum class EF : uint8 { Head, HeadX, HeadBlack, Body, BodySemi, BodyBold };

FLinearColor Hex(uint32 RGB, float A = 1.f);
FLinearColor WithA(const FLinearColor& C, float A);
// index.html :root
extern const FLinearColor Accent, AccentD, Accent2, Pop, Ink, Dim, White, Good, Bad;

FVector2D Measure(const FString& S, EF F, float Px, float Track = 0);
// Align 0 left, 1 centre, 2 right; Track = extra spacing between letters in pixels (CSS letter-spacing);
// Shadow = a hard drop shadow (CSS text-shadow 0 Npx 0) of that many pixels
float Text(UCanvas* C, const FString& S, float X, float Y, EF F, float Px, const FLinearColor& Col, int32 Align = 0, float Track = 0, float Shadow = 0,
	const FLinearColor& ShadowCol = FLinearColor(10 / 255.f, 4 / 255.f, 50 / 255.f, 0.45f));

void Rect(UCanvas* C, float X, float Y, float W, float H, const FLinearColor& Col);
// a box with a colour per corner (CSS linear gradients: pick the corners' colours)
void Grad(UCanvas* C, float X, float Y, float W, float H, const FLinearColor& TL, const FLinearColor& TR, const FLinearColor& BR, const FLinearColor& BL);
// a rounded box, colours per corner like Grad
void Round(UCanvas* C, float X, float Y, float W, float H, float R, const FLinearColor& TL, const FLinearColor& TR, const FLinearColor& BR, const FLinearColor& BL);
inline void Round(UCanvas* C, float X, float Y, float W, float H, float R, const FLinearColor& Col) { Round(C, X, Y, W, H, R, Col, Col, Col, Col); }
// the theme's signature shape: a parallelogram leaning right (CSS transform: skewX(-Deg)), vertical gradient Top -> Bottom
void Skew(UCanvas* C, float X, float Y, float W, float H, float Deg, const FLinearColor& Top, const FLinearColor& Bottom, float R = 0);
void Circle(UCanvas* C, float CX, float CY, float R, const FLinearColor& Inner, const FLinearColor& Outer, float RY = -1);
void Ring(UCanvas* C, float CX, float CY, float RX, float RY, float Width, const FLinearColor& Col);
void Poly(UCanvas* C, const TArray<FVector2D>& P, const TArray<FLinearColor>& Col);   // a convex polygon (fan)
void Tex(UCanvas* C, UTexture2D* T, float X, float Y, float W, float H, bool bOpaque = true);

// the lobby backdrop (index.html .backdrop + ::before halftone + ::after stripes), painted once per size
UTexture2D* Backdrop(int32 W, int32 H);
}
