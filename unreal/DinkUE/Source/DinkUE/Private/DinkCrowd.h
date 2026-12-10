// The stadium / Wimbledon crowd (maps.js buildCrowd): the Blender fans of crowd.glb (4 styles, a lighter "Lo" mesh for
// seats more than 10 m from the court), one instanced mesh per style, each fan coloured from its seat number with the
// browser's hash (shirt from the map's palette, skin, hair, trousers, 30% bare legs, cap) through M_Crowd's custom data.
// Seats come from Content/DinkRaw/crowd_<map>.txt (Tools/export_crowd.py). Not yet: standing up to cheer.
#pragma once
#include "CoreMinimal.h"

class AActor;
class USceneComponent;
class UInstancedStaticMeshComponent;

class FDinkCrowd
{
public:
	void Build(AActor* Owner, USceneComponent* Parent, const FString& MapId);   // replaces the last map's crowd
	void Clear();
private:
	TArray<UInstancedStaticMeshComponent*> Parts;
};
