using UnrealBuildTool;

public class DinkUEEditorTarget : TargetRules
{
	public DinkUEEditorTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Editor;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("DinkUE");
	}
}
