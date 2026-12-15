// The browser game's rank effects (src/render/rankfx.js, v2.7 / v2.8.6 / v2.19) on the particle engine: for a paddle with a
// rank finish (gold / platinum / diamond / ruby / champion) and the Pickle King crown -
//   - smoke wisps (SmokeWisp): chains of smoke points released one after another from points sliding round the paddle's rim
//     (or the crown's tips). They rise, curl on a sine flow field and stay in the world, so a swing leaves a thin trail;
//     young smoke follows the emitter. Drawn as one skinny camera-facing ribbon (core + a faint halo 3.4x wider), smoothed
//     1-2-1, broken up along its length (the browser's scrolling noise texture: a sine sum here);
//   - particle puffs from the rim and sparkles off the face (RankParticles: smoke rises, sparkles arc down and twinkle);
//   - glints: stars that swell and fade on the face / round the crown.
// Owner: the smoke stays SKINNY and keeps moving. Off with Settings -> Rank effects or on Low quality (the caller).
#include "DinkCosFX.h"

namespace
{
struct FStyle { const TCHAR* Cols[3]; const TCHAR* Glint; int32 Glints; };
const FStyle* StyleOf(const FString& Id)   // rankfx.js RANKFX_STYLE
{
	static const TMap<FString, FStyle> M = {
		{TEXT("gold"), {{TEXT("#ffd25a"), TEXT("#fff0b0"), TEXT("#ffae2e")}, TEXT("#fff6cf"), 5}},
		{TEXT("platinum"), {{TEXT("#eafcff"), TEXT("#bfe6ff"), TEXT("#ffffff")}, TEXT("#ffffff"), 5}},
		{TEXT("diamond"), {{TEXT("#86d3ff"), TEXT("#d6f4ff"), TEXT("#4fb0ff")}, TEXT("#eefcff"), 9}},
		{TEXT("ruby"), {{TEXT("#ff2d5a"), TEXT("#ff86a0"), TEXT("#d4103f")}, TEXT("#ffd6e0"), 5}},
		{TEXT("champion"), {{TEXT("#b77bff"), TEXT("#f4c542"), TEXT("#9050ff")}, TEXT("#ffe9a6"), 6}},
		{TEXT("crown"), {{TEXT("#f4c542"), TEXT("#9be15d"), TEXT("#fff1b0")}, TEXT("#fff6cf"), 5}}};
	return M.Find(Id);
}
constexpr int32 PADDLE_WISPS = 5;   // (v2.8.6)
double R01() { return FMath::FRand(); }
double SmoothStep(double A, double B, double X) { const double T = FMath::Clamp((X - A) / (B - A), 0.0, 1.0); return T * T * (3 - 2 * T); }
TArray<FLinearColor> ColsOf(const FStyle& S) { return {Pcol(S.Cols[0]), Pcol(S.Cols[1]), Pcol(S.Cols[2])}; }
}

bool FDinkCosFX::HasRankFx(const FString& Finish, const FString& Headwear)
{
	return (StyleOf(Finish) && Finish != TEXT("crown")) || Headwear == TEXT("crown");
}

void FDinkCosFX::RankHide(int32 Slot)
{
	if (Slot < 0 || Slot >= 5) return;
	for (FRankSet* S : {&Ranks[Slot].Pad, &Ranks[Slot].Crown}) for (FWisp& W : S->Wisps) W.Reset();
}

// SmokeWisp.update: E = the emitter now, Out = the direction new smoke leaves in; then the ribbon for this frame
void FDinkCosFX::WispStep(FWisp& W, double Dt, double T, const FVector3d& E, const FVector3d& Out)
{
	constexpr int32 M = FWisp::M;
	const double Jump = W.bPrev ? FVector3d::Distance(E, W.Prev) : 0;
	FVector3d Ev = W.bPrev && Jump < 0.25 ? (E - W.Prev) / FMath::Max(Dt, 1e-3) : FVector3d::ZeroVector;
	if (Ev.Size() > 3) Ev *= 3 / Ev.Size();   // (a fast swing: a streak, not a javelin)
	if (Jump >= 0.25) for (double& A : W.Age) A = 9;   // the emitter jumped: a fresh wisp, no bar across
	else if (W.bPrev && W.Follow > 0)
	{   // young smoke travels with the emitter, older smoke is left behind as a trail
		const FVector3d D = E - W.Prev;
		for (int32 I = 0; I < M; I++) if (W.Age[I] < W.Life) W.P[I] += D * (W.Follow * FMath::Square(1 - W.Age[I] / W.Life));
	}
	W.Prev = E; W.bPrev = true;
	const double Step = W.Life / (M - 2);
	for (W.Acc += Dt; W.Acc >= Step; W.Acc -= Step)
	{
		W.Head = (W.Head + 1) % M; const int32 I = W.Head; const double Back = W.Acc;   // (placed as if released Back ago)
		W.V[I] = Out * 0.16 + Ev * 0.2 + FVector3d(0, 0.04, 0);
		W.P[I] = E - Ev * Back; W.Age[I] = Back;
	}
	const double Damp = FMath::Exp(-2.0 * Dt), S = W.Seed;
	for (int32 I = 0; I < M; I++)
	{
		if (W.Age[I] >= W.Life) continue;
		W.Age[I] += Dt;
		const FVector3d& Q = W.P[I];
		const double Fx = FMath::Sin(Q.Y * 11 + T * 1.3 + S) + 0.55 * FMath::Sin(Q.Y * 23 + Q.Z * 8 + T * 2.3 + S * 2.1);
		const double Fy = 0.25 * FMath::Sin(Q.X * 19 + Q.Z * 13 - T * 2.0 + S * 0.7);
		const double Fz = FMath::Sin(Q.X * 9 - T * 1.1 + S * 1.3) + 0.55 * FMath::Sin(Q.Y * 21 - Q.X * 9 - T * 2.1 + S * 0.4);
		const double G = 0.25 + 1.3 * W.Age[I] / W.Life;   // older smoke swirls more (the first centimetres leave cleanly)
		FVector3d& V = W.V[I];
		V.X = (V.X + Fx * W.Turb * G * Dt) * Damp;
		V.Y = (V.Y + (W.Buoy + Fy * W.Turb * G) * Dt) * Damp;
		V.Z = (V.Z + Fz * W.Turb * G * Dt) * Damp;
		W.P[I] += V * Dt;
	}
	// the chain, newest first, from the emitter; smoothed (1-2-1, two passes, the ends fixed)
	TArray<FVector4d, TInlineAllocator<M + 1>> Pts;
	Pts.Add(FVector4d(E.X, E.Y, E.Z, 0));
	for (int32 J = 0; J < M; J++)
	{
		const int32 I = ((W.Head - J) % M + M) % M;
		if (W.Age[I] >= W.Life) break;
		Pts.Add(FVector4d(W.P[I].X, W.P[I].Y, W.P[I].Z, W.Age[I] / W.Life));
	}
	const int32 N = Pts.Num();
	if (N <= 2) return;
	for (int32 Pass = 0; Pass < 2; Pass++)
	{
		FVector4d Nx = Pts[N - 1];
		for (int32 J = N - 2; J >= 1; J--)
		{
			const FVector4d C = Pts[J];
			for (int32 D = 0; D < 3; D++) Pts[J][D] = 0.25 * Pts[J - 1][D] + 0.5 * C[D] + 0.25 * Nx[D];
			Nx = C;
		}
	}
	// the ribbon: a camera-facing band per link (core), a faint wide halo per two links. Half width per point = the
	// browser's aW x its puffing (WISP_VS); alpha = WISP_FS's along-the-wisp fade x its noise x the opacity.
	auto HalfW = [&](int32 K)
	{
		const double U = Pts[K].W;
		const double Puff = 0.62 + 0.38 * FMath::Sin(U * 17 - T * 4 + S * 3) + 0.22 * FMath::Sin(U * 41 - T * 7 + S);
		return W.Width * (0.35 + 1.1 * U) * FMath::Pow(FMath::Sin(UE_DOUBLE_PI * FMath::Min(1.0, U * 1.05 + 0.03)), 0.7) * Puff;
	};
	auto Alpha = [&](double U)
	{
		const double Along = SmoothStep(0, 0.06, U) * (1 - SmoothStep(0.5, 1, U));
		const double Nz = 0.5 + 0.32 * FMath::Sin(U * 15 - T * 3.8 + S) + 0.22 * FMath::Sin(U * 6.9 - T * 1.9 + S * 1.9);
		return Along * (0.25 + 0.75 * SmoothStep(0.15, 0.8, Nz)) * W.Opacity;
	};
	const FLinearColor Col = Phot(W.Col, 0.15);
	auto Band = [&](int32 K0, int32 K1, double Wk, double Ak)
	{
		const FVector A0 = L(FVector3d(Pts[K0].X, Pts[K0].Y, Pts[K0].Z)), A1 = L(FVector3d(Pts[K1].X, Pts[K1].Y, Pts[K1].Z));
		const FVector C = (A0 + A1) * 0.5, A = A1 - A0;
		if (A.SizeSquared() < 1e-6) return;
		const FVector Side = FVector::CrossProduct(A, (CamAt - C).GetSafeNormal()).GetSafeNormal();
		const double Hw = (HalfW(K0) + HalfW(K1)) * 0.5 * Wk;
		FLinearColor Cc = Col; Cc.A = float(Alpha((Pts[K0].W + Pts[K1].W) * 0.5) * Ak);
		P.Quad(true, C, A * 1.15, Side * Hw * 2 * 100.0 * 1.25, Cc);   // (x1.15 along: the links overlap, no seams)
	};
	for (int32 K = 0; K + 1 < N; K++) Band(K, K + 1, 1, 0.62);
	for (int32 K = 0; K + 2 < N; K += 2) Band(K, K + 2, 3.4, 0.62 * 0.3);
}

// RankParticles.update: Puffs / Sparks per second from SmokeAt / SparkAt (position + outward direction)
void FDinkCosFX::RankParts(FRankSet& S, double Dt, double Puffs, double Sparks, double PuffSize, double SparkSize, const TArray<FLinearColor>& Cols,
	TFunctionRef<void(FVector3d&, FVector3d&)> SmokeAt, TFunctionRef<void(FVector3d&, FVector3d&)> SparkAt)
{
	FVector3d E, O;
	for (S.AccPuff += Dt * Puffs; S.AccPuff >= 1; S.AccPuff--)
	{
		SmokeAt(E, O);
		const FLinearColor C = Cols[FMath::RandHelper(Cols.Num())];
		const double Sp = 0.05 + R01() * 0.06, J = 0.04;
		FPSpawn F; F.At(E.X, E.Y, E.Z).Vel(O.X * Sp + (R01() - 0.5) * J, O.Y * Sp + (R01() - 0.5) * J + 0.12, O.Z * Sp + (R01() - 0.5) * J);
		F.Life = 0.45 + R01() * 0.35; F.Tex = PT::Smoke; F.bAlpha = true;
		F.Size = PuffSize * (0.7 + R01() * 0.6) * 0.6; F.Size1 = F.Size / 0.6 * 2.2;   // (swells 0.6 -> 2.2 x)
		F.Spin = (R01() - 0.5) * 1.5; F.Grav = -0.35; F.Drag = 2.2;   // (smoke rises)
		F.Cols(Pcol(FLinearColor(C.R * 0.85f, C.G * 0.85f, C.B * 0.85f), 0.42), Pcol(FLinearColor(C.R * 0.85f, C.G * 0.85f, C.B * 0.85f), 0));
		P.Spawn(F);
	}
	for (S.AccSpark += Dt * Sparks; S.AccSpark >= 1; S.AccSpark--)
	{
		SparkAt(E, O);
		const FLinearColor C = Cols[FMath::RandHelper(Cols.Num())];
		const double Sp = 0.25 + R01() * 0.45, J = 0.25;
		FPSpawn F; F.At(E.X, E.Y, E.Z).Vel(O.X * Sp + (R01() - 0.5) * J, O.Y * Sp + (R01() - 0.5) * J + 0.25, O.Z * Sp + (R01() - 0.5) * J);
		F.Life = 0.3 + R01() * 0.35; F.Tex = PT::Star;
		F.Size = SparkSize * (0.7 + R01() * 0.6); F.Size1 = F.Size * 0.5;
		F.Spin = (R01() - 0.5) * 4; F.Grav = 0.9; F.Drag = 1.2; F.Twinkle = 38;   // (sparkles arc down, twinkling)
		const FLinearColor Hot(FMath::Min(1.6f, C.R * 1.25f + 0.25f), FMath::Min(1.6f, C.G * 1.25f + 0.25f), FMath::Min(1.6f, C.B * 1.25f + 0.25f), 1.f);
		F.Cols(Hot, FLinearColor(Hot.R, Hot.G, Hot.B, 0.f));
		P.Spawn(F);
	}
}

// Glints.update: each star waits, then swells and fades over 0.55 s at a new random point (u, v in the unit disc)
void FDinkCosFX::GlintStep(FRankSet& S, double Dt, const FLinearColor& Col, TFunctionRef<FVector3d(double, double)> Place)
{
	for (FGlint& G : S.Glints)
	{
		G.Ph += Dt / 0.55;
		if (G.Ph >= 1)
		{
			G.Ph = -(0.4 + R01() * 1.8);
			const double A = R01() * 6.283, R = FMath::Sqrt(R01()) * 0.85;
			G.U = FMath::Cos(A) * R; G.V = FMath::Sin(A) * R;
		}
		if (G.Ph <= 0) continue;
		const double K = FMath::Max(0.0, FMath::Sin(UE_DOUBLE_PI * G.Ph));
		const FVector C = L(Place(G.U, G.V)), To = (CamAt - C).GetSafeNormal();
		FVector Rt = FVector::CrossProduct(To, FVector::UpVector);
		Rt = Rt.SizeSquared() < 1e-6 ? FVector::RightVector : Rt.GetSafeNormal();
		const FVector Up = FVector::CrossProduct(Rt, To);
		const double Sz = 0.045 * (0.4 + 0.6 * K) * 100;
		FLinearColor Cc = Col * 1.6f; Cc.A = float(K);
		P.Quad(false, C, Rt * Sz, Up * Sz, Cc, PT::Star);
	}
}

void FDinkCosFX::RankAt(int32 Slot, const FString& Finish, const FRankPad* Pad, const FRankCrown* Crown, double Dt)
{
	if (Slot < 0 || Slot >= 5) return;
	FRankSlot& R = Ranks[Slot];
	const FStyle* Fin = Finish != TEXT("crown") ? StyleOf(Finish) : nullptr;
	const FStyle* Cs = StyleOf(TEXT("crown"));
	const bool bCrown = Crown != nullptr;
	if (R.Finish != Finish || (R.Pad.Wisps.Num() > 0) != (Fin != nullptr) || R.bCrown != bCrown)
	{   // (new PlayerRankFX: a new look)
		R.Finish = Finish; R.bCrown = bCrown; R.T = R01() * 10; R.Phase = R01() * 6.28;
		R.Pad = FRankSet(); R.Crown = FRankSet();
		if (Fin)
		{
			R.Pad.Wisps.SetNum(PADDLE_WISPS);
			for (int32 I = 0; I < PADDLE_WISPS; I++) R.Pad.Wisps[I].Init(Pcol(Fin->Cols[I % 3]), 0.6, 0.0055, 0.55, 0.55, 0.85, I % 3 == 1 ? 0.78 : 1);
			R.Pad.Glints.SetNum(Fin->Glints);
			for (FGlint& G : R.Pad.Glints) G.Ph = -R01() * 1.5;
		}
		if (bCrown)
		{
			R.Crown.Wisps.SetNum(3);
			for (int32 I = 0; I < 3; I++) R.Crown.Wisps[I].Init(Pcol(Cs->Cols[I]), 0.5, 0.0045, 0.38, 0.95, 0.85, 0.8);
			R.Crown.Glints.SetNum(Cs->Glints);
			for (FGlint& G : R.Crown.Glints) G.Ph = -R01() * 1.5;
		}
	}
	R.T += Dt; const double T = R.T;
	if (Fin && Pad)
	{
		const FRankPad& F = *Pad;
		const double A = F.A, B = F.B;
		R.Phase += Dt * 0.55;
		for (int32 I = 0; I < R.Pad.Wisps.Num(); I++)
		{   // each emitter slides round the rim at its own pace (they never bunch up)
			const double Ang = R.Phase * (1 + 0.17 * I) + I * 6.2832 / PADDLE_WISPS, Ca = FMath::Cos(Ang), Sa = FMath::Sin(Ang);
			WispStep(R.Pad.Wisps[I], Dt, T, F.P + F.Xa * (A * Ca) + F.Tip * (B * Sa), F.Xa * Ca + F.Tip * Sa);
		}
		RankParts(R.Pad, Dt, 16, 22, 0.05, 0.022, ColsOf(*Fin),
			[&](FVector3d& E, FVector3d& O) { const double Ag = R01() * 6.2832, Ca = FMath::Cos(Ag), Sa = FMath::Sin(Ag);
				E = F.P + F.Xa * (A * Ca) + F.Tip * (B * Sa); O = F.Xa * Ca + F.Tip * Sa; },
			[&](FVector3d& E, FVector3d& O) { const double Ag = R01() * 6.2832, Rr = FMath::Sqrt(R01()), Sd = R01() < 0.5 ? -1.0 : 1.0;
				E = F.P + F.Xa * (FMath::Cos(Ag) * Rr * A) + F.Tip * (FMath::Sin(Ag) * Rr * B) + F.N * (0.01 * Sd); O = F.N * Sd; });
		GlintStep(R.Pad, Dt, Pcol(Fin->Glint), [&](double U, double V) { return F.P + F.Xa * (A * U) + F.Tip * (B * V) + F.N * 0.006; });
	}
	else for (FWisp& W : R.Pad.Wisps) W.bPrev = false;
	if (bCrown && Crown->Tips.Num())
	{
		const FRankCrown& Cr = *Crown;
		const int32 Nt = Cr.Tips.Num();
		static const int32 Pick[3] = {0, 3, 5};
		for (int32 I = 0; I < R.Crown.Wisps.Num(); I++)
		{   // three points round the crown, each smoking on and off at its own rhythm, pushed up and a little outward
			FWisp& W = R.Crown.Wisps[I];
			W.Opacity = 0.85 * (0.6 + 0.4 * FMath::Sin(T * 0.8 + I * 2.1));
			const FVector3d Q = Cr.Tips[Pick[I] % Nt];
			FVector3d O(Q.X - Cr.C.X, 0, Q.Z - Cr.C.Z); const double Ol = O.Size() > 0 ? O.Size() : 1;
			WispStep(W, Dt, T, Q, FVector3d(O.X / Ol * 0.7, 0.8, O.Z / Ol * 0.7));
		}
		auto TipAt = [&](FVector3d& E, FVector3d& O)
		{
			E = Cr.Tips[FMath::RandHelper(Nt)];
			FVector3d D(E.X - Cr.C.X, 0, E.Z - Cr.C.Z); const double Ol = D.Size() > 0 ? D.Size() : 1;
			O = FVector3d(D.X / Ol * 0.6, 0.8, D.Z / Ol * 0.6);
		};
		RankParts(R.Crown, Dt, 9, 14, 0.04, 0.018, ColsOf(*Cs), TipAt, TipAt);
		GlintStep(R.Crown, Dt, Pcol(Cs->Glint), [&](double U, double V) { return Cr.C + FVector3d(U * Cr.R, 0.02 + (V + 1) * Cr.R * 0.35, V * Cr.R * 0.5); });
	}
	else for (FWisp& W : R.Crown.Wisps) W.bPrev = false;
}
