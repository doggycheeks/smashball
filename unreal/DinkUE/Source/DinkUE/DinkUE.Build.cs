using System.IO;
using UnrealBuildTool;

// The game module. PickleCore (unreal/PickleCore, the C++ port of the browser game's src/core) is compiled INTO this
// module (Private/Core/*.cpp include its sources), so its globals (Sim, Match, ...) exist once in one binary.
public class DinkUE : ModuleRules
{
	public DinkUE(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		bUseUnity = false;   // PickleCore's sources have file-local helpers with the same names
		PublicDependencyModuleNames.AddRange(new string[] { "Core", "CoreUObject", "Engine", "InputCore", "Slate", "SlateCore", "ApplicationCore", "RenderCore", "RHI", "EngineSettings", "WebSockets", "HTTP" });
		PublicIncludePaths.Add(Path.Combine(ModuleDirectory, "..", "..", "..", "PickleCore", "include"));
		PublicIncludePaths.Add(Path.Combine(ModuleDirectory, "..", "..", "..", "PickleGame", "include"));   // the rest of the game's logic (sound cues, camera director, ...)
		CppCompileWarningSettings.ShadowVariableWarningLevel = WarningLevel.Off;
		CppCompileWarningSettings.UndefinedIdentifierWarningLevel = WarningLevel.Off;
	}
}
