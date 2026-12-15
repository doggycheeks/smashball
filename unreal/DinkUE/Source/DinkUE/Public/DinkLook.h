// A player's look in the Unreal game (the parts of the browser game's look the athlete uses so far).
#pragma once
#include "CoreMinimal.h"
#include "pickle/swing.h"

struct FDinkJsonRef;   // DinkAthlete.h: a PickleGame Json look

// the parts of the browser game's look (src/settings.js LOOK_DEF / AI_LOOK) the Unreal athlete uses
struct FDinkLook
{
	FString Sig = TEXT("super");   // signature move (SIGS)
	FString Shirt, Shorts, Skin, Headwear, HeadColor, Hair, HairColor, Top, Bottom, ShoeColor, PaddleColor, PaddleShape, GripColor;
	// accessories (settings.js LOOK_DEF: glasses / chain / wristbands / sleeve / knees 'off', ears / watch '')
	FString Glasses = TEXT("off"), Chain = TEXT("off"), Ears, Watch, Wristbands = TEXT("off"), Sleeve = TEXT("off"), Knees = TEXT("off");
	// effects (LOOK_DEF ballTrail / winFx / walkFx / aura, all '' = none / the standard trail; DinkCosFX.cpp draws them)
	FString BallTrail, WinFx, WalkFx, Aura;
	// the paddle face (LOOK_DEF paddlePattern 'carbon', paddlePatColor '' = the trim colour, paddleFinish '' = none: a rank
	// reward that overrides the pattern, edgeColor '' = black) and the ball (settings.js ballColor / ballSkin: local, only
	// you see them; kept here so Customize and the save file treat them like the rest)
	FString PaddlePattern = TEXT("carbon"), PatColor, PaddleFinish, EdgeColor, BallColor = TEXT("#f4d35e"), BallSkin;
	// clothing designs (LOOK_DEF topDesign / bottomDesign / sockDesign '' = plain; their colours '' = the design's own or a
	// contrast of the garment: models.js TOP_DESIGNS / BOTTOM_DESIGNS, drawn by M_Garment)
	FString TopDesign, TopDesign2, BottomDesign, BottomDesign2, SockDesign, SockDesign2;
	// shoes (LOOK_DEF shoes 'court'; models.js SHOE_MODELS, the extra ones from shoes.glb) and their colours ('' = the top
	// colour for the accent, white sole / laces) and finish (SHOE_FINISHES: '' / patent / metal / glow)
	FString ShoeModel = TEXT("court"), ShoeAccent, ShoeSole, ShoeLaces, ShoeFinish;
	// the title under your name in the walkout intro (profile.js TITLES, earned from your record; LOOK_DEF title 'rookie')
	FString Title = TEXT("rookie");
	double Height = 1;
	static FDinkLook Player();     // LOOK_DEF
	static FDinkLook Computer();   // AI_LOOK
	static FDinkLook Player2();    // P2_DEF (local 2 players)
	static FDinkLook FromJson(const struct FDinkJsonRef& J);   // a look object from PickleGame (aiLookFor)
	pickle::Look Sim() const;      // what the rules / physics need (paddle shape, height)
};

// Customize (index.html #sCustom): the fields a player can change in the Unreal version, in categories
namespace DinkCust
{
	enum EField : int32 { Skin, Height, Hair, HairColor, Headwear, HeadColor, Top, Shirt, Bottom, Shorts, Shoes, PaddleShape, PaddleColor, Grip, Signature,
		Glasses, Chain, Ears, Watch, Wristbands, Sleeve, Knees, BallTrail, WinFx, WalkFx, Aura,
		PaddlePattern, PatColor, PaddleFinish, EdgeColor, BallColor, BallSkin,
		TopDesign, TopDesign2, BottomDesign, BottomDesign2, SockDesign, SockDesign2,
		ShoeModel, ShoeAccent, ShoeSole, ShoeLaces, ShoeFinish, Title, NumFields };
	DINKUE_API const TArray<FString>& Categories();                  // Body, Hair, Headwear, Outfit, Shoes, Accessories, Paddle, Ball, Effects, Signature, Personality
	DINKUE_API int32 FxCategory();                                  // the Effects tab's index
	DINKUE_API TArray<int32> FieldsOf(int32 Category);
	DINKUE_API FString FieldName(int32 F);
	DINKUE_API bool IsColor(int32 F);
	DINKUE_API const TArray<FString>& Values(int32 F);               // ids or "#rrggbb" swatches
	DINKUE_API FString Label(int32 F, int32 I);                     // a style's display name
	DINKUE_API FString Get(const FDinkLook& L, int32 F);
	DINKUE_API void Set(FDinkLook& L, int32 F, const FString& V);
	DINKUE_API const TCHAR* Key(int32 F);
	DINKUE_API FString SigName(const FString& Id);                  // "Super Strike" ...
	DINKUE_API FString SigAbout(const FString& Id);
	DINKUE_API int32 SigCategory();                                 // the Signature tab's index
	// shop / pack items (packs.js ids, e.g. "glasses:star"); "" = a value everyone has (the original styles)
	DINKUE_API FString ItemId(int32 F, const FString& V);
	DINKUE_API bool IsFree(const FString& Id);                      // packs.js FREE_ITEMS
	DINKUE_API int32 PatternLevel(const FString& V);                // models.js PADDLE_PATTERNS: the level a pattern needs (0 = none / a pack item)
	DINKUE_API int32 FinishRank(const FString& V);                  // ranking.js RANK_PADDLES: the peak rank a finish needs (0 = none)
	DINKUE_API bool AutoColor(int32 F);                             // a colour that may be '' (= worked out from another one)
	DINKUE_API int32 DesignIndex(bool bTop, const FString& Id, FString* DefCol = nullptr);   // TOP_DESIGNS / BOTTOM_DESIGNS index (+ its own colour)
	DINKUE_API bool Shown(const FDinkLook& L, int32 F);             // false = hidden for this look (menu.js: no design colour for a plain / gold design)
	// the extra Top colour / Paddle colour swatches (menu.js): career tour rewards (careerColors, shown once the tour's
	// trophy is won) and the level colour packs (profile.js COLOR_PACKS, locked below their level). 0 = an ordinary swatch.
	DINKUE_API FString RewardTour(int32 F, const FString& V);       // the tour id whose trophy gives this colour ('' = none)
	DINKUE_API int32 PackLevel(int32 F, const FString& V);          // the level a pack colour needs (0 = not a pack colour)
}
