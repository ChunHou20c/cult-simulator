// Package minigame is the catalog of short mini games that go with actions,
// and the server's scoring for them. The client never sends a score: it sends
// raw inputs (times in ms since the round started, plus a direction for a
// flick), and Score turns them into a quality q in [0, 1] using a layout
// that only the seed decides. apps/web/src/minigame/core.ts mirrors this file
// so the client can show Perfect or Miss at once; this one is the judge.
//
// Games are not tied to a slot or a cult: a pack picks any catalog game for
// each of its slots and supplies its own skin (art, sounds, words).
package minigame

import (
	"math"
	"sort"
)

// Game ids. New games are appended; ids never change meaning.
const (
	Flick    = "flick"    // flick a flyer at people walking past
	Timing   = "timing"   // tap when the needle is in the zone
	Beat     = "beat"     // tap on the beat
	Snuff    = "snuff"    // tap candles out as they are lit (refusing the forbidden rite)
	Whack    = "whack"    // whack-a-mole: tap what pops up, leave the decoys alone
	Cauldron = "cauldron" // move a cauldron between lanes to catch falling ingredients
)

// Catalog lists every game the engine knows.
var Catalog = []string{Flick, Timing, Beat, Snuff, Whack, Cauldron}

// Known reports whether id is a catalog game.
func Known(id string) bool {
	for _, g := range Catalog {
		if g == id {
			return true
		}
	}
	return false
}

// SkipQuality is what a skipped, expired or rejected round scores. It gives
// exactly the old, no-game numbers (gain x1, heat x1).
const SkipQuality = 0.5

// Gain multiplies an action's yield-scaled gains; Heat multiplies its
// scrutiny and paranoia increases. q = 0.5 gives 1 and 1.
func Gain(q float64) float64 { return 0.6 + 0.8*clamp01(q) }
func Heat(q float64) float64 { return 1.3 - 0.6*clamp01(q) }

// Input is one player input. T is ms since the round started. X and Y are a
// flick's direction (screen space, Y grows downward); taps leave them zero.
type Input struct {
	T float64 `json:"t"`
	X float64 `json:"x,omitempty"`
	Y float64 `json:"y,omitempty"`
}

// MaxInputs caps how many inputs a round may carry.
const MaxInputs = 60

// ---- deterministic random numbers (mulberry32, mirrored in TypeScript) ----

type rng struct{ a uint32 }

func (r *rng) next() float64 {
	r.a += 0x6D2B79F5
	t := r.a
	t = (t ^ t>>15) * (t | 1)
	t ^= t + (t^t>>7)*(t|61)
	return float64(t^t>>14) / 4294967296
}

// ---- layouts ----

// Stranger walks across lane Y from X0 starting at Start ms.
type Stranger struct {
	Y     float64 `json:"y"`
	X0    float64 `json:"x0"`
	Dir   float64 `json:"dir"`
	Speed float64 `json:"speed"` // field units per second
	Start float64 `json:"start"` // ms
}

// Zone is a sweet spot on the timing bar.
type Zone struct {
	C float64 `json:"c"`
	W float64 `json:"w"` // half width
}

// Candle is lit at Start ms at ring spot (X, Y) and must be tapped out
// within BurnMs.
type Candle struct {
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Start  float64 `json:"start"`
	BurnMs float64 `json:"burnMs"`
}

// Drop falls down Lane from Start ms and reaches the cauldron's rim FallMs
// later. A Bad drop must be dodged, the rest caught.
type Drop struct {
	Lane   int     `json:"lane"`
	Start  float64 `json:"start"`
	FallMs float64 `json:"fallMs"`
	Bad    bool    `json:"bad,omitempty"`
}

// Mole pops out of hole Hole (0..8, row by row on a 3x3 grid) at Start ms
// and ducks back after UpMs. Kind is MoleNormal, MoleDecoy (don't tap) or
// MoleBonus (worth double, up for less time).
type Mole struct {
	Hole  int     `json:"hole"`
	Start float64 `json:"start"`
	UpMs  float64 `json:"upMs"`
	Kind  int     `json:"kind"`
}

// Layout is everything a round shows, decided by the seed.
type Layout struct {
	Game      string     `json:"game"`
	LengthMs  float64    `json:"lengthMs"`
	Strangers []Stranger `json:"strangers,omitempty"`
	Zones     []Zone     `json:"zones,omitempty"`
	PeriodMs  float64    `json:"periodMs,omitempty"`
	Beats     []float64  `json:"beats,omitempty"`
	Candles   []Candle   `json:"candles,omitempty"`
	Drops     []Drop     `json:"drops,omitempty"`
	Mode      int        `json:"mode,omitempty"`
	Moles     []Mole     `json:"moles,omitempty"`
}

// Flick tuning: the flyer leaves from (FlickX, FlickY) at FlickSpeed.
const (
	FlickX      = 0.5
	FlickY      = 0.92
	FlickSpeed  = 1.8
	flickGap    = 250.0
	timingGap   = 200.0
	beatGap     = 80.0
	snuffGap    = 60.0
	whackGap    = 50.0
	cauldronGap = 40.0
)

// Cauldron tuning: CauldronLanes lanes; the cauldron starts in the middle
// one and moves to the lane of each input (see CauldronLane). CauldronDrops
// things fall, CauldronBad of them bad. Being in the lane CauldronEarly ms
// before a drop lands is Perfect, arriving later is Good.
const (
	CauldronLanes  = 3
	CauldronDrops  = 9
	CauldronBad    = 2
	CauldronEarly  = 150.0
	CauldronMiddle = 2
)

// Whack tuning. A round picks one of three modes, so rounds feel different:
// steady (one at a time), pairs (two at once) or rush (many, fast). Any pop
// after the first group may be a decoy; one pop is a short-lived bonus.
const (
	WhackSteady = 0
	WhackPairs  = 1
	WhackRush   = 2

	MoleNormal = 0
	MoleDecoy  = 1
	MoleBonus  = 2

	WhackDecoyChance = 0.25
	WhackReachX      = 0.13
	WhackReachY      = 0.11
	whackDecoyCost   = 1.0
	whackEmptyCost   = 0.25
)

// WhackCols and WhackRows are the hole centres in field units.
var (
	WhackCols = [3]float64{0.2, 0.5, 0.8}
	WhackRows = [3]float64{0.3, 0.55, 0.8}
)

// whackModes: pops per round, pops per group, up time and gap between
// groups at the round's start and end (ms).
var whackModes = [3]struct{ n, size, up0, up1, gap0, gap1 float64 }{
	{9, 1, 1000, 720, 560, 420},
	{10, 2, 1100, 800, 900, 700},
	{12, 1, 760, 520, 400, 300},
}

// Snuff tuning: SnuffSpots candles stand on a ring of radius SnuffRing
// around the field's centre; SnuffLights of them are lit in turn; a tap
// within SnuffReach of a lit candle puts it out.
const (
	SnuffSpots  = 6
	SnuffLights = 6
	SnuffRing   = 0.32
	SnuffReach  = 0.12
	SnuffBurnMs = 1300.0
)

// NewLayout builds the round for a game and seed.
func NewLayout(game string, seed uint32) Layout {
	r := &rng{a: seed}
	switch game {
	case Flick:
		l := Layout{Game: game}
		for k := 0; k < 3; k++ {
			dir := 1.0
			if r.next() < 0.5 {
				dir = -1
			}
			x0 := -0.1
			if dir < 0 {
				x0 = 1.1
			}
			l.Strangers = append(l.Strangers, Stranger{
				Y: 0.22 + 0.16*float64(k), X0: x0, Dir: dir,
				Speed: 0.45 + 0.2*r.next(), Start: 300 + 1300*float64(k),
			})
		}
		l.LengthMs = l.Strangers[2].Start + 2600
		return l
	case Timing:
		l := Layout{Game: game, PeriodMs: 1600, LengthMs: 5500}
		for k, w := range []float64{0.13, 0.11, 0.09} {
			_ = k
			l.Zones = append(l.Zones, Zone{C: 0.2 + 0.6*r.next(), W: w})
		}
		return l
	case Beat:
		l := Layout{Game: game}
		interval := 500 + math.Floor(r.next()*5)*40
		for j := 0; j < 6; j++ {
			l.Beats = append(l.Beats, 1200+float64(j)*interval)
		}
		l.LengthMs = l.Beats[5] + 700
		return l
	case Snuff:
		l := Layout{Game: game}
		prev := -1
		at := 500.0
		for k := 0; k < SnuffLights; k++ {
			// A different spot from the last one, so two in a row never stack.
			spot := int(r.next() * (SnuffSpots - 1))
			if spot >= prev && prev >= 0 {
				spot++
			}
			prev = spot
			ang := (float64(spot)/SnuffSpots)*2*math.Pi - math.Pi/2
			l.Candles = append(l.Candles, Candle{
				X: 0.5 + SnuffRing*math.Cos(ang), Y: 0.5 + SnuffRing*math.Sin(ang),
				Start: at, BurnMs: SnuffBurnMs,
			})
			at += 520 + 260*r.next()
		}
		last := l.Candles[SnuffLights-1]
		l.LengthMs = last.Start + last.BurnMs + 300
		return l
	case Cauldron:
		l := Layout{Game: game}
		// Pick which drops are bad: never the first two, never two in a row.
		bad := map[int]bool{}
		for len(bad) < CauldronBad {
			k := 2 + int(r.next()*(CauldronDrops-2))
			if !bad[k] && !bad[k-1] && !bad[k+1] {
				bad[k] = true
			}
		}
		prev, middle := 1, 0
		at := 400.0
		for k := 0; k < CauldronDrops; k++ {
			// Each drop is in a different lane from the one before it (so the
			// first is never in the middle, where the cauldron starts), and
			// at most CauldronMiddle good drops fall in the middle, so a
			// cauldron left alone scores well under a skip.
			lane := int(r.next() * (CauldronLanes - 1))
			if lane >= prev {
				lane++
			}
			if lane == 1 && !bad[k] {
				if middle >= CauldronMiddle {
					lane = 2 - prev
				} else {
					middle++
				}
			}
			prev = lane
			fall := 1500 - 40*float64(k) // later drops fall faster
			l.Drops = append(l.Drops, Drop{Lane: lane, Start: at, FallMs: fall, Bad: bad[k]})
			at += 430 + 200*r.next()
		}
		last := l.Drops[CauldronDrops-1]
		l.LengthMs = last.Start + last.FallMs + 300
		return l
	case Whack:
		l := Layout{Game: game, Mode: int(r.next() * 3)}
		m := whackModes[l.Mode]
		groups := int(m.n / m.size)
		var busy [9]float64
		at, end := 600.0, 0.0
		for g := 0; g < groups; g++ {
			f := float64(g) / float64(groups-1)
			up := m.up0 + (m.up1-m.up0)*f
			for j := 0; j < int(m.size); j++ {
				h := int(r.next() * 9)
				for busy[h] > at {
					h = (h + 1) % 9
				}
				busy[h] = at + up + 200
				kind := MoleNormal
				if r.next() < WhackDecoyChance && g > 0 {
					kind = MoleDecoy
				}
				l.Moles = append(l.Moles, Mole{Hole: h, Start: at, UpMs: up, Kind: kind})
				end = math.Max(end, at+up)
			}
			at += m.gap0 + (m.gap1-m.gap0)*f
		}
		// The bonus is the first non-decoy at or after a random pop.
		b := int(r.next() * float64(len(l.Moles)))
		for l.Moles[b].Kind == MoleDecoy {
			b = (b + 1) % len(l.Moles)
		}
		l.Moles[b].Kind = MoleBonus
		l.Moles[b].UpMs *= 0.7
		l.LengthMs = end + 300
		return l
	}
	return Layout{Game: game}
}

// Needle is the timing bar's needle position (0..1) at t ms.
func Needle(periodMs, t float64) float64 {
	ph := math.Mod(t, periodMs) / periodMs
	if ph < 0.5 {
		return ph * 2
	}
	return 2 - ph*2
}

// StrangerX is where a stranger is at t ms.
func StrangerX(s Stranger, t float64) float64 {
	return s.X0 + s.Dir*s.Speed*(t-s.Start)/1000
}

// Grades for one input.
const (
	Miss    = 0.0
	Good    = 0.6
	Perfect = 1.0
)

// Score returns q in [0, 1] and the grade of each scored input. elapsedMs is
// the server's own measure of the round's length; inputs that claim a later
// time than that (plus slack) mean a forged clock, and the round scores as
// a skip with ok false.
func Score(game string, seed uint32, inputs []Input, elapsedMs float64) (q float64, grades []float64, ok bool) {
	l := NewLayout(game, seed)
	if l.LengthMs == 0 || len(inputs) > MaxInputs {
		return SkipQuality, nil, false
	}
	in := make([]Input, 0, len(inputs))
	for _, i := range inputs {
		if math.IsNaN(i.T) || math.IsInf(i.T, 0) || math.IsNaN(i.X) || math.IsNaN(i.Y) || math.IsInf(i.X, 0) || math.IsInf(i.Y, 0) {
			return SkipQuality, nil, false
		}
		if i.T > elapsedMs+300 {
			return SkipQuality, nil, false
		}
		if i.T < 0 || i.T > l.LengthMs {
			continue
		}
		in = append(in, i)
	}
	sort.SliceStable(in, func(a, b int) bool { return in[a].T < in[b].T })
	switch game {
	case Flick:
		in = spaced(in, flickGap)
		for k, s := range l.Strangers {
			g := Miss
			if k < len(in) {
				g = flickGrade(s, in[k])
			}
			grades = append(grades, g)
		}
		return mean(grades), grades, true
	case Timing:
		in = spaced(in, timingGap)
		for k, z := range l.Zones {
			g := Miss
			if k < len(in) {
				g = band(math.Abs(Needle(l.PeriodMs, in[k].T)-z.C), z.W*0.4, z.W)
			}
			grades = append(grades, g)
		}
		return mean(grades), grades, true
	case Beat:
		in = spaced(in, beatGap)
		grades = make([]float64, len(l.Beats))
		used := make([]bool, len(l.Beats))
		extra := 0
		for _, i := range in {
			best, bestErr := -1, 200.0
			for j, b := range l.Beats {
				if e := math.Abs(i.T - b); !used[j] && e <= bestErr {
					best, bestErr = j, e
				}
			}
			if best < 0 {
				extra++
				continue
			}
			used[best] = true
			grades[best] = band(bestErr, 60, 140)
		}
		sum := 0.0
		for _, g := range grades {
			sum += g
		}
		return clamp01((sum - 0.5*float64(extra)) / float64(len(l.Beats))), grades, true
	case Snuff:
		in = spaced(in, snuffGap)
		grades = make([]float64, len(l.Candles))
		out := make([]bool, len(l.Candles))
		extra := 0
		for _, i := range in {
			k := SnuffHit(l, out, i)
			if k < 0 {
				extra++
				continue
			}
			out[k] = true
			grades[k] = SnuffGrade(l.Candles[k], i.T)
		}
		sum := 0.0
		for _, g := range grades {
			sum += g
		}
		return clamp01((sum - 0.25*float64(extra)) / float64(len(l.Candles))), grades, true
	case Cauldron:
		in = spaced(in, cauldronGap)
		caught, bad, good := 0.0, 0, 0
		for _, d := range l.Drops {
			g := CauldronGrade(d, in)
			if d.Bad {
				if g > 0 {
					bad++
				}
				continue
			}
			good++
			grades = append(grades, g)
			caught += g
		}
		return clamp01((caught - 0.5*float64(bad)) / float64(good)), grades, true
	case Whack:
		in = spaced(in, whackGap)
		grades = make([]float64, len(l.Moles))
		hit := make([]bool, len(l.Moles))
		sum, cost := 0.0, 0.0
		for _, i := range in {
			k := WhackHit(l, hit, i)
			if k < 0 {
				cost += whackEmptyCost
				continue
			}
			hit[k] = true
			if l.Moles[k].Kind == MoleDecoy {
				cost += whackDecoyCost
				continue
			}
			grades[k] = WhackGrade(l.Moles[k], i.T)
			sum += grades[k] * MoleWeight(l.Moles[k])
		}
		total := 0.0
		for _, m := range l.Moles {
			total += MoleWeight(m)
		}
		return clamp01((sum - cost) / total), grades, true
	}
	return SkipQuality, nil, false
}

// CauldronLane is the lane an input at x (0..1 across the field) moves the
// cauldron to.
func CauldronLane(x float64) int {
	return int(math.Max(0, math.Min(CauldronLanes-1, math.Floor(x*CauldronLanes))))
}

// CauldronAt is the cauldron's lane at t ms, and since when it has been
// there. inputs must be sorted and spaced.
func CauldronAt(in []Input, t float64) (lane int, since float64) {
	lane, since = 1, math.Inf(-1)
	for _, i := range in {
		if i.T > t {
			break
		}
		if l := CauldronLane(i.X); l != lane {
			lane, since = l, i.T
		}
	}
	return
}

// CauldronGrade: is the cauldron under the drop when it lands? In place
// CauldronEarly ms before is Perfect, later is Good, elsewhere Miss.
func CauldronGrade(d Drop, in []Input) float64 {
	land := d.Start + d.FallMs
	lane, since := CauldronAt(in, land)
	switch {
	case lane != d.Lane:
		return Miss
	case land-since >= CauldronEarly:
		return Perfect
	}
	return Good
}

// SnuffHit is the lit, not yet snuffed candle a tap at (X, Y) puts out (the
// nearest within reach), or -1.
func SnuffHit(l Layout, out []bool, i Input) int {
	best, bestD := -1, SnuffReach
	for k, c := range l.Candles {
		if out[k] || i.T < c.Start || i.T > c.Start+c.BurnMs {
			continue
		}
		if d := math.Hypot(i.X-c.X, i.Y-c.Y); d <= bestD {
			best, bestD = k, d
		}
	}
	return best
}

// WhackHole is the hole a tap at (X, Y) lands in, or -1 between holes.
func WhackHole(x, y float64) int {
	for r, cy := range WhackRows {
		for c, cx := range WhackCols {
			if math.Abs(x-cx) <= WhackReachX && math.Abs(y-cy) <= WhackReachY {
				return r*3 + c
			}
		}
	}
	return -1
}

// WhackHit is the pop, not yet hit, that is up in the tapped hole, or -1.
func WhackHit(l Layout, hit []bool, i Input) int {
	h := WhackHole(i.X, i.Y)
	if h < 0 {
		return -1
	}
	for k, m := range l.Moles {
		if !hit[k] && m.Hole == h && i.T >= m.Start && i.T <= m.Start+m.UpMs {
			return k
		}
	}
	return -1
}

// WhackGrade: a hit in the first 60% of the pop's time up is Perfect.
func WhackGrade(m Mole, t float64) float64 {
	if t-m.Start <= m.UpMs*0.6 {
		return Perfect
	}
	return Good
}

// MoleWeight is what a pop counts for: decoys nothing, the bonus double.
func MoleWeight(m Mole) float64 {
	switch m.Kind {
	case MoleDecoy:
		return 0
	case MoleBonus:
		return 2
	}
	return 1
}

// SnuffGrade: out in the first half of its burn is Perfect, later is Good.
func SnuffGrade(c Candle, t float64) float64 {
	if t-c.Start <= c.BurnMs*0.5 {
		return Perfect
	}
	return Good
}

// flickGrade: where is the flyer when it reaches the stranger's lane, and
// how far is the stranger from it then?
func flickGrade(s Stranger, i Input) float64 {
	n := math.Hypot(i.X, i.Y)
	if n == 0 || i.Y >= 0 {
		return Miss
	}
	dx, dy := i.X/n, i.Y/n
	tt := (FlickY - s.Y) / (-dy * FlickSpeed) // seconds
	fx := FlickX + dx*FlickSpeed*tt
	at := i.T + tt*1000
	if at < s.Start {
		return Miss
	}
	return band(math.Abs(fx-StrangerX(s, at)), 0.05, 0.11)
}

func band(err, perfect, good float64) float64 {
	switch {
	case err <= perfect:
		return Perfect
	case err <= good:
		return Good
	}
	return Miss
}

// spaced drops inputs closer than gap ms to the last kept one, so mashing
// doesn't sample every position.
func spaced(in []Input, gap float64) []Input {
	out := in[:0:0]
	for _, i := range in {
		if len(out) > 0 && i.T-out[len(out)-1].T < gap {
			continue
		}
		out = append(out, i)
	}
	return out
}

func mean(v []float64) float64 {
	if len(v) == 0 {
		return 0
	}
	s := 0.0
	for _, x := range v {
		s += x
	}
	return s / float64(len(v))
}

func clamp01(v float64) float64 { return math.Max(0, math.Min(1, v)) }

// Watch tracks one player's recent rounds. A long run of near-perfect play is
// not humanly plausible; after it the player's rounds score as skips for the
// rest of the Day.
type Watch struct {
	Recent  []float64
	Clamped bool
}

const (
	watchWindow = 20
	watchMax    = 0.97
)

// Note records a round's q and returns the q to apply.
func (w *Watch) Note(q float64) float64 {
	if w.Clamped {
		return math.Min(q, SkipQuality)
	}
	w.Recent = append(w.Recent, q)
	if len(w.Recent) > watchWindow {
		w.Recent = w.Recent[len(w.Recent)-watchWindow:]
	}
	if len(w.Recent) == watchWindow && mean(w.Recent) > watchMax {
		w.Clamped = true
		return math.Min(q, SkipQuality)
	}
	return q
}
