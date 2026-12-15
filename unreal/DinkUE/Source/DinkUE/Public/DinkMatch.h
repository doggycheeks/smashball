// DINK! Pickleball (Unreal) - Milestone 1 (unreal/ROADMAP.md). One actor runs the whole match:
// - the rules / physics / AI are PickleCore (the C++ port of the browser game's src/core), stepped at its fixed
//   1/120 s tick exactly like main.js's loopFrame (simTick, then the events, then drawing interpolated between ticks);
// - the players are the real athletes (DinkAthlete: athlete.glb posed by the ported AthleteRig, real paddle + ball;
//   capsules + box paddles only if those assets are missing); the grey-box court, blob shadow, lights and the broadcast camera are
//   engine basic shapes built in code (no map or asset files yet);
// - input follows main.js: WASD / arrows move, the mouse aims (ray onto the court, clampAim), hold the left button or
//   Space to charge and release to hit (CHARGE_T 0.7 s, the serve bar SERVE_FILL 1.2 s), right button = power.
// Game coordinates (metres, y up, you at +z looking toward -z) -> Unreal (cm, z up): (x, y, z) -> (-z, x, y) x 100.
#pragma once
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include <vector>
#include "pickle/swing.h"
#include "DinkLook.h"
namespace pickle { struct NetLink; class Json; struct Tutorial; struct Replays; }
#include "DinkMatch.generated.h"

class UStaticMeshComponent;
class UStaticMesh;
class UMaterialInterface;
class UCameraComponent;
class UDirectionalLightComponent;
class USkyLightComponent;
class USkyAtmosphereComponent;
class UExponentialHeightFogComponent;
class UPostProcessComponent;
class ULevelStreamingDynamic;
class FDinkAthlete;
class FDinkItemPics;
class FDinkFX;
class FDinkCrowd;

enum class EDinkPhase : uint8 { Title, Playing, Over };

// the lobby's screens (index.html: sHome = the lobby, sPlay, sQuick, the gear = Settings, the other top-bar tabs)
enum class EDinkScreen : uint8 { Home, Play, Quick, Settings, Soon, Customize, Modes, Career, Practice, Stats, Multi, Ranked, Local, Shop };

// the menus' actions (a click on a button DinkHUD drew, or a key). Families take a value: Map + i (0 = random, then
// MapIds()), Court + i, Format + 0 / 1, Length + 0 / 1, Graphics + i, Fps + 0 / 1 (Show FPS off / on), RankFx + 0 / 1 (Rank effects on / off), Sound + i, Go + EDinkScreen, Tab + i (the tabs
// not built yet: 0 Multiplayer, 1 Practice, 2 Customize, 3 Shop, 4 Career stats), Soon + i (a card / mode not built yet)
namespace DinkAct { enum : int32 { Diff0 = 0, Diff3 = 3, Map = 10, Court = 30, Format = 40, Length = 45, Graphics = 50, Sound = 60, Go = 70,
	Fps = 53, RankFx = 55, Tab = 80, Start = 90, Quit = 91, Back = 92, Rematch = 93, Lobby = 94, Daily = 95, News = 96, NewsClose = 97, Soon = 100, ModeGo = 850, CareerGo = 870, PracGo = 880, NetHostA = 890, NetJoinA = 891, NetCancel = 892, RankedGo = 895, RankedOpen = 896, Replay = 897, LocalOpen = 898, LocalGo = 899, LocalFmt = 860,
		Tut = 700, TutFeed = 710, TutQuiz = 720, TutSkip = 730, TutExit = 731, TutPlay = 732, TutAgain = 733, CustCat = 900, ShopCat = 3900, ShopBuy = 3950, ShopItem = 4000, CustSet = 10000, None = -1 }; }   // CustCat + category, ShopItem + packItems() index (< CustSet), CustSet + field x 100 + value (fields 0..)

struct FDinkMsg { FString Title, Sub; FLinearColor Color = FLinearColor::White; double Until = 0; };

UCLASS()
class ADinkMatch : public AActor
{
	GENERATED_BODY()
public:
	ADinkMatch();
	virtual void BeginPlay() override;
	virtual void Tick(float Dt) override;

	// read by the HUD
	EDinkPhase Phase = EDinkPhase::Title;
	int32 DiffIndex = 1;            // 0 Rookie, 1 Amateur, 2 Pro, 3 Legend (DIFF ids easy / medium / hard / legend)
	int32 Winner = -1;
	FDinkMsg Msg;
	double RealT = 0;               // real seconds since start (messages)
	bool bAuto = false;             // -dinkauto: the computer plays both sides (tests)
	bool bBot = false;              // -dinkbot: a test bot presses YOUR keys (checks the human controls end to end)
	static const TCHAR* DiffName(int32 I);
	bool Charging(int32 Slot = 0) const { return (Slot ? Charge2 : Charge).bOn; }
	bool ChargeServe(int32 Slot = 0) const { return (Slot ? Charge2 : Charge).bServe; }
	float ChargeLevel(int32 Slot = 0) const;

private:
	struct FCharge { bool bOn = false, bPower = false, bServe = false; double T0 = 0; FKey Key; class APlayerController* Src = nullptr; };
	FCharge Charge, Charge2;   // local slot 0 (you / P1) and slot 1 (P2 in local 2 players)
	TSet<FKey> BotKeys, BotPrev; double BotHold = -1, BotHold2 = -1; int32 HumanHits = 0;
	void BotStep();
	double Acc = 0;
	double BallScale = 1;
	int32 CloseCam = -1;
	FString ShotPath; double ShotAt = 6, QuitAt = -1, ReplayTestAt = -1; bool bShotDone = false;
	FVector CamPos = FVector::ZeroVector; float CamX = 0;

	UPROPERTY() TObjectPtr<USceneComponent> Root;
	UPROPERTY() TObjectPtr<UCameraComponent> Cam;
	UPROPERTY() TObjectPtr<UMaterialInterface> BaseMat;
	UPROPERTY() TObjectPtr<UStaticMesh> MCube;
	UPROPERTY() TObjectPtr<UStaticMesh> MSphere;
	UPROPERTY() TObjectPtr<UStaticMesh> MCyl;
	struct FPlayerVis { UStaticMeshComponent *Body = nullptr, *Head = nullptr, *Face = nullptr, *Handle = nullptr; };
	TArray<FPlayerVis> PlayerVis;
	TSharedPtr<FDinkCrowd> Crowd;                 // the fans in the stands (DinkCrowd.h)
	TSharedPtr<FDinkFX> FX;                       // effects + sound (DinkFX.h)
	TSharedPtr<struct FDinkCam> CamDir;           // the browser's camera director state (PickleGame camera.h)
	TSharedPtr<struct FDinkCam> CamDir2;          // local 2 players, split screen: P2's half
	UPROPERTY() TObjectPtr<class ACameraActor> Cam2;
	void AimCamera(UCameraComponent* C, FDinkCam& D, int32 Side, const std::vector<int>& Idxs, bool bSplitView, float Dt);
	double Shake = 0;
	TArray<TSharedPtr<FDinkAthlete>> Athletes;   // the real athletes (DinkAthlete.h); the capsules stay as a fallback
	UPROPERTY() TObjectPtr<UStaticMeshComponent> BallMesh;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> Shadow;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> AimMark;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> AimMark2;   // P2's aim (local 2 players)
	UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> Pieces;
	TArray<UStaticMeshComponent*> GreyCourt;   // the grey-box court: hidden once a real map level is loaded
	UPROPERTY() TObjectPtr<UDirectionalLightComponent> Sun;
	UPROPERTY() TObjectPtr<USkyLightComponent> SkyLight;
	UPROPERTY() TObjectPtr<USkyAtmosphereComponent> Atmosphere;
	UPROPERTY() TObjectPtr<UExponentialHeightFogComponent> Fog;
	UPROPERTY() TObjectPtr<UPostProcessComponent> PostFX;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> SkyDome;
	UPROPERTY() TObjectPtr<ULevelStreamingDynamic> MapLevel;
	bool bMapStyled = false;
	bool LoadMap(const FString& Id);
	void StyleMap();      // DinkMaps.cpp: lighting / sky / fog per map, the court's colours
public:
	FString MapId;        // park / beach / rooftop / gym / stadium / wimbledon (grey = the grey box)
	FString MapChoice = TEXT("random");
	FString CourtTheme = TEXT("bluegreen");
	bool bDoubles = false;   // F on the title screen / -dinkdoubles: you + a computer partner vs two computers
	int32 BestOf = 1;        // B / -dinkbo3: one game or best of 3
	TArray<FString> Names;   // per player: 'You', 'Computer' or the computer players' names (doubles)
	TArray<FDinkLook> Looks;
	FString TeamName(int Side) const;
	int32 Graphics = 0;      // 0 High (full resolution), 1 Medium, 2 Low (fastest)
	int32 SoundLevel = 0;    // 0 on, 1 quiet, 2 off
	EDinkScreen Screen = EDinkScreen::Home;   // the lobby's screen (Phase Title)
	int32 SoonTab = 0;
	FString ToastText; double ToastUntil = 0;
	void Toast(const FString& S, double Secs = 2.6) { ToastText = S; ToastUntil = RealT + Secs; }
	// the lobby's stage: your athlete filmed by a scene capture (only it, transparent around it), drawn by the HUD over
	// the backdrop like the browser's preview canvas; StageRect = where (screen pixels)
	UPROPERTY() TObjectPtr<class UTextureRenderTarget2D> StageRT;
	UPROPERTY() TObjectPtr<class UMaterialInstanceDynamic> StageMat;
	FDinkLook MyLook = FDinkLook::Player();   // Customize: your athlete (saved in DinkSettings.txt)
	int32 CustCategory = 0;
	float PageScroll = 0, PageScrollMax = 0;   // Customize / Shop scrolled down by (1600 x 900 layout px; DinkHUD ScrollPage)
	TSet<FString> Items;                       // S.prof.items: shop / pack items you own (packs.js ids)
	bool Owns(int32 F, const FString& V) const;   // free, bought / pulled, or (patterns / rank finishes) reached the level / rank
	FString LockReason(int32 F, const FString& V) const;   // what opens it ("Reach level 7", "Reach Diamond", "Shop or ranked packs")
	bool WasKing() const;                          // S.prof.wasKing (the Pickle King crown)
	int32 PeakRank() const;                        // S.prof.peakRank (the best rank in any season: rank finishes)
	bool CustHidden(int32 F, const FString& V) const;   // a career reward colour whose trophy you haven't won (menu.js careerColors)
	FString ProfJsonText() const;                  // S.prof as JSON (xp, won, the title counters + the ranked record): titleOpen
	FString CareerJsonText() const;                // S.career as JSON (done, trophies)
	void ApplyBallLook();                          // the ball's colour / design (settings.js ballColor / ballSkin) from MyLook
	// try-on (menu.js tryOn): a locked item is shown on the stage athlete only; nothing is saved
	bool bTrying = false; int32 TryF = -1; FString TryV;
	bool bTestNoSave = false;
	// Shop (src/ui/shop.js; rules = PickleGame shop.h): today's deals, a category, the item picked (tried on), Buy -> Confirm
	FString DealsDay; TArray<FString> DealIds; int32 Bought = 0;
	FString ShopSel; int32 ShopCat = 0; double ShopConfirmUntil = -1;
	EDinkScreen PrevScreen = EDinkScreen::Home;
	static bool ShopShows(const FString& Id);                          // items the app can draw so far (hair / headwear / accessories)
	static bool ItemField(const FString& Id, int32& F, FString& V);   // the Customize field + value an item sets
	bool OwnsItem(const FString& Id) const { return DinkCust::IsFree(Id) || Items.Contains(Id); }
	bool ItemEquipped(const FString& Id) const { int32 F; FString V; return ItemField(Id, F, V) && DinkCust::Get(MyLook, F) == V; }
	const TArray<FString>& ShopDeals();                                // today's 4 (fixed for the day, saved)
	void ShopSelect(const FString& Id);
	void ShopBuyPress();   // -dinkpick / -dinklook test runs: nothing is written to DinkSettings.txt
	int32 TestPick = -1;
	TArray<int32> TestPicks; int32 TestPickN = 0;
	// game modes (src/ui/modes.js): '' = a normal match, 'rally' = rally scoring, 'survival' = the Survival ladder
	FString ModeId; int32 SurvRound = 1, SurvPlayed = 1, SurvBest = 0;
	// King of the Court (modes.js): challenger number, how many beaten, best run, the shuffled names, swap at the next serve
	int32 KocN = 1, KocBeaten = 0, KocBest = 0; TArray<FString> KocPool; bool bKocSwap = false;
	// Ranked vs the computer (ranked.js): S.prof's ranked record as JSON (saved), the last results card lines
	FString RankedJson; TArray<FString> RankedLines; FString RankedDiff;
	float SpeedMul = 1;   // Mini Pickleball runs 1.15x
	TMap<TWeakObjectPtr<class USceneComponent>, FTransform> CourtBase;   // the court's pieces at full size (Mini shrinks them)
	void ApplyCourtScale();
	void NextChallenger();
	void RankedRecord(int32& Elo, int32& Rank, int32& Games, bool& bPlacement, FString& Shield) const;
	// weather (src/render/weather.js weatherPick): rolled per match, not in the tutorial / modes
	FString WxId = TEXT("clear"); double WxX = 0, WxZ = 0, WxWet = 0;
	struct FWxBase { float SunI = 0, SkyI = 0, FogDensity = 0, FogStart = 0, DomeI = 1; FLinearColor SunC, FogC; bool bFog = false, bOk = false; } WxBase;
	void CaptureWxBase(); void ApplyWeather();
	// weather.js: rain streaks (thin glowing boxes falling round the court, leaning with the wind), a rain hiss (noise
	// made at runtime) and four floodlights at night
	UPROPERTY() TObjectPtr<class UInstancedStaticMeshComponent> Rain;
	UPROPERTY() TArray<TObjectPtr<class USpotLightComponent>> Floods;
	UPROPERTY() TObjectPtr<class UAudioComponent> Hiss;
	struct FDrop { double X, Y, Z, V; }; TArray<FDrop> Drops;
	void WxStep(float Dt);
	// replays (src/render/replay.js, PickleGame replay): the last rally kept as snapshots; T between points or the
	// results card's Watch replay plays it (slow motion, Space speed, arrows skip, T / Esc close)
	TSharedPtr<pickle::Replays> Rep; double RepT = 0, RepTickStart = 0, RepSpan = 0;
	bool RepOn() const; bool RepCan() const; bool RepHas() const;
	std::vector<std::string> RepNames() const;
	// progress (S.prof: xp, coins, played, won; the daily coin claim)
	double Xp = 0; int32 Coins = 250, Played = 0, Won = 0, LastXp = 0, LastCoins = 0, LevelUp = 0; FString CoinDay;
	// the counters behind the titles (main.js: S.prof.perf sweet-spot hits, dives, sigs, dblWins, legendWins)
	int32 Perf = 0, Dives = 0, Sigs = 0, DblWins = 0, LegendWins = 0;
	static FString Today();
	// career (src/ui/career.js; PickleGame career): progress = the won 'tour:match' keys + the trophies (tour ids)
	TArray<FString> CareerDone, Trophies;
	int32 CareerT = -1, CareerI = 0, PlayedT = -1, PlayedI = 0; FString CareerTeam, CareerMsg; bool bPrevDoubles = false, bCareerNext = false;
	TArray<FString> CareerNames; TArray<FDinkLook> CareerLooks;   // the match's computer players (careerOpts)
	void CareerGo(int32 T);
	// online with a friend (src/net.js friend codes over the match server): the browser game and this app meet in the
	// same room and speak the same messages. Host = runs the match (player 0); guest = draws the host's snapshots (player 1).
	TSharedPtr<class FDinkNet> Net; TSharedPtr<pickle::NetLink> Link;
	FString NetRole, NetCode, NetStatus, JoinText, PeerName; FDinkLook PeerLook;
	int32 MyIdx = 0, HostTickN = 0; bool bNetOpen = false, bPeerReady = false, bGuestDrawn = false, bOnlineDoubles = false; bool bGuestReadySent = false;
	double NetPingAt = 0, NetRejoinAt = 0, PeerReadyBy = 0, GAcc = 0, GRt = 0, GTickStart = 0, GSpan = 0; long GTicks = 0;
	int32 MySide() const { return MyIdx % 2; }
	bool IsOnline() const { return ModeId == TEXT("online"); }
	// modes that pick the format themselves (your singles / doubles choice comes back afterwards)
	// local 2 players on one machine (main.js Game.mode 'local', index.html #sLocal): singles = P1 vs P2 on a split screen
	// (P2 = a second local player: its own half, camera, HUD and gamepad), doubles = P1 + P2 against two computers on one
	// shared camera. Keys: P1 WASD / Space / Left Shift / Q E / F, P2 arrows / Enter / Right Shift / , . / '; pad k = slot k.
	bool bLocalDoubles = false, bSplit = false;
	bool IsLocal() const { return ModeId == TEXT("local"); }
	int32 SlotIdx(int32 Slot) const { return Slot == 0 ? 0 : bDoubles ? 2 : 1; }
	FDinkLook P2Look = FDinkLook::Player2();
	class APlayerController* SecondPC() const;
	void LocalView(bool bOn);   // the second local player (+ the split) on / off
	void BotStep2();
	bool ModeSetsFormat() const { return ModeId == TEXT("local") || ModeId == TEXT("career") || ModeId == TEXT("online") || ModeId == TEXT("koc") || ModeId == TEXT("ranked") || ModeId == TEXT("tutorial"); }
	// the tutorial, free practice with the ball machine and Target Practice (src/ui/tutorial.js + modes.js, PickleGame
	// tutorial): ModeId 'tutorial', TutKind 0 lessons / 1 free practice / 2 Target Practice. Drawn: the machine, the
	// green box, the step ring and the targets (TutMarks: flat pieces on the court), the panel by DinkHUD.
	TSharedPtr<pickle::Tutorial> Tut; int32 TutKind = 0, TargetBest = 0; double QuizAt = -1;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> Machine;
	UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> TutMarks;
	bool IsTut() const { return ModeId == TEXT("tutorial") && Tut.IsValid(); }
	void TutStart(int32 Kind); void TutEnd(); void TutFrame(float Dt); void TutDraw();
	static FString HtmlText(const FString& H);   // the browser's panel HTML -> plain text
	static FString PlainText(const FString& In);
	double LastCourtS = 1;
	void NetHost(); void NetJoin(); void NetStop(const FString& Why); void NetPoll(); void NetSend(const pickle::Json& M);
	void NetOnMsg(const pickle::Json& M); void GuestStart(const pickle::Json& M); void HostStartOnline();
	pickle::Athlete StagePA;
	void RebuildPreview();   // M_Stage: the capture with its alpha flipped
	FBox2D StageRect = FBox2D(FVector2D(0, 0), FVector2D(0, 0));
	static const TCHAR* GraphicsName(int32 I);
	static const TCHAR* SoundName(int32 I);
	static FString CourtName(const FString& Id);
	void TitleAction(int32 A);
	static TArray<FString> MapIds();
	static FString MapName(const FString& Id);

	UStaticMeshComponent* Piece(UStaticMesh* Mesh, FLinearColor Col, bool bShadow = true);
	void BoxAt(double CX, double CY, double CZ, double SX, double SY, double SZ, FLinearColor Col, bool bShadow = false);
	void BuildCourt();
	void BuildLights();
	void BuildPlayers();
	void SetupPlayers();   // the looks + names for this format, the athletes rebuilt
	std::vector<pickle::Look> SimLooks() const;
	void StartMatch();
	void ReadInput(class APlayerController* PC);
	void HandleEvents();
	void Draw(double Alpha, float Dt);
	void Say(const FString& Title, const FString& Sub, FLinearColor Col, double Secs = 2.2);
	FIntPoint GfxFor = FIntPoint(0, 0); int32 GfxLevelFor = -1;
	double NextWinFit = 0;   // (Mac full screen: when to check the window against the visible area next)
	void ApplyGraphics();    // the render resolution for this window + setting (every frame; only acts on a change)
	// frame timing (the browser's perf.js): FPS / CPU / GPU averaged over a second, logged with -dinkperf, drawn by the
	// FPS meter (Settings -> Show FPS); the automatic resolution (FDinkDynres: dynres.js's steps against a 60 FPS target)
	// lowers the render resolution in a match when the frame rate drops and raises it again when there is headroom
	bool bShowFps = false, bPerfLog = false, bNoDynres = false;
	bool bRankFx = true;     // Settings -> Rank effects (S.rankFx); never on Low quality (rankfx.js rankFxOn)
	bool RankFxOn() const { return bRankFx && Graphics != 2; }
	static constexpr bool bGpuTimer = !PLATFORM_MAC;   // (Apple GPUs: the RHI's GPU frame time includes idle time, see PerfStep)
	double PerfT = 0, PerfSum = 0, PerfGpu = 0, PerfGame = 0, PerfRend = 0, PerfWorst = 0; int32 PerfN = 0;
	float FpsShown = 0, GpuShown = 0, CpuShown = 0, WorstShown = 0;
	double DynScale = 1; TSharedPtr<struct FDinkDynres> Dyn;
	void PerfStep(float Dt);
	void ApplyQuality();     // the Low / Medium / High render features (scalability groups, Lumen, shadows)
	int32 QualityFor = -1;
	// the Unreal app's version (Config/DefaultGame.ini ProjectVersion) and its What's new (DinkWhatsNew.h): shown once
	// per new version, reopened from the lobby's version label / What's new card
	static FString Version();
	FString SeenVersion, NewsSeenBefore;   // (NewsSeenBefore: the version seen before this opening - its newer entries get NEW)
	bool bNewsOpen = false, bNewsChecked = false;
	void NewsOpen();
	UPROPERTY() TObjectPtr<class USceneCaptureComponent2D> StageCap;
	TSharedPtr<FDinkItemPics> Pics;      // the Shop's item pictures (DinkItemPics.h: a picture studio beside the stage)
	TSharedPtr<FDinkAthlete> Preview;   // the lobby's athlete (posed in the 'menu' idle, far above the court)
	bool bPreviewShown = true;
	// walkout intros (main.js introStart / introShow / introUpdate / introEnd): each player in turn for 1.9 s (doubles
	// 0, 2, 1, 3), a close-up swinging round them (camera.h intro), their celebration, their walkout effect and their
	// card (PickleGame MatchFlow::introCard). The match waits; Space / Enter / Esc / a click skips it.
	TArray<int32> IntroList; int32 IntroI = -1; double IntroT = 0, IntroShownAt = 0;
	FString IntroKick, IntroName, IntroTitle, IntroMeta, IntroPhrase; bool bIntroDev = false;
	bool IntroOn() const { return IntroI >= 0 && IntroList.IsValidIndex(IntroI); }
	int32 IntroIdx() const { return IntroOn() ? IntroList[IntroI] : -1; }
	void IntroStart(); void IntroShow(); void IntroEnd(); void IntroStep(float Dt);
	void BuildStage();
	void UpdateStage(float Dt);
	void StageShowOnly();    // the capture's show-only list: the stage athlete + the effects + the showcase ball
	void FxLooks();          // the players' trail / point-win / aura cosmetics -> FDinkFX
	UPROPERTY() TObjectPtr<UStaticMeshComponent> StageBall;   // the showcase ball circling the stage athlete (trails)
	FString StageBallLook;   // the ball colour | design its material was made for
	bool bCosStage = false; double ShowT = 0, ShowWin = 0; int32 ShowKind = -1;
	void LoadSettings();     // the title screen's choices, kept between launches (Saved/DinkSettings.txt)
	void SaveSettings() const;
};
