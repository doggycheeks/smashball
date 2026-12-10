// A player's look in the Unreal game (the parts of the browser game's look the athlete uses so far).
#pragma once
#include "CoreMinimal.h"
#include "pickle/swing.h"

struct FDinkJsonRef;   // DinkAthlete.h: a PickleGame Json look

// the parts of the browser game's look (src/settings.js LOOK_DEF / AI_LOOK) the Unreal athlete uses
struct FDinkLook
{
	FString Shirt, Shorts, Skin, Headwear, HeadColor, Hair, HairColor, Top, Bottom, ShoeColor, PaddleColor, PaddleShape, GripColor;
	double Height = 1;
	static FDinkLook Player();     // LOOK_DEF
	static FDinkLook Computer();   // AI_LOOK
	static FDinkLook FromJson(const struct FDinkJsonRef& J);   // a look object from PickleGame (aiLookFor)
	pickle::Look Sim() const;      // what the rules / physics need (paddle shape, height)
};
