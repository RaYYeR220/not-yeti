/// The rules an owner sets for themselves, and the arithmetic that decides
/// whether a buy is calm or hot. Pure functions only: no objects, no clock.
module notyeti::rules;

// === Reasons a buy is hot (bitmask) ===

/// Buying back a coin that was sold at a loss a moment ago.
const REBUY: u8 = 1;
/// Too many buys in the last hour.
const CHURN: u8 = 2;
/// Much bigger than the owner's recent buys.
const OVERSIZE: u8 = 4;

// === Bounds ===

const HOUR_MS: u64 = 3_600_000;
const DAY_MS: u64 = 86_400_000;
const MIN_FREEZE_MS: u64 = 60_000;
const MAX_AI_MS: u64 = 1_800_000;
/// Buys remembered per igloo. `calm_buys` can't exceed it, or churn could never trip.
const RING: u64 = 10;
/// Buys needed before "bigger than usual" means anything.
const MIN_SAMPLES: u64 = 3;

#[error]
const EOutOfBounds: vector<u8> = b"A rule value is outside its allowed range";

public struct Rules has copy, drop, store {
    /// A coin sold at a loss is hot to buy back for this long.
    rebuy_window_ms: u64,
    /// Buys allowed per rolling hour before the next one is hot.
    calm_buys: u64,
    /// A buy above this percentage of the recent average is hot.
    oversize_pct: u64,
    /// How long a hot buy stays frozen.
    freeze_ms: u64,
    /// Most time Lofi's AI may add to one ice block. Zero turns it off.
    ai_max_ms: u64,
    /// Delay on leaving the igloo and on loosening any rule.
    exit_delay_ms: u64,
}

public fun new(
    rebuy_window_ms: u64,
    calm_buys: u64,
    oversize_pct: u64,
    freeze_ms: u64,
    ai_max_ms: u64,
    exit_delay_ms: u64,
): Rules {
    assert!(rebuy_window_ms <= DAY_MS, EOutOfBounds);
    assert!(calm_buys >= 1 && calm_buys <= RING, EOutOfBounds);
    assert!(oversize_pct >= 100 && oversize_pct <= 10_000, EOutOfBounds);
    assert!(freeze_ms >= MIN_FREEZE_MS && freeze_ms <= HOUR_MS, EOutOfBounds);
    assert!(ai_max_ms <= MAX_AI_MS, EOutOfBounds);
    assert!(exit_delay_ms <= DAY_MS, EOutOfBounds);
    Rules { rebuy_window_ms, calm_buys, oversize_pct, freeze_ms, ai_max_ms, exit_delay_ms }
}

public fun default(): Rules {
    new(HOUR_MS, 2, 300, 600_000, MAX_AI_MS, HOUR_MS)
}

/// True if any single value gives the owner more slack than before.
public fun is_loosening(old: &Rules, new: &Rules): bool {
    new.rebuy_window_ms < old.rebuy_window_ms ||
    new.calm_buys > old.calm_buys ||
    new.oversize_pct > old.oversize_pct ||
    new.freeze_ms < old.freeze_ms ||
    new.ai_max_ms < old.ai_max_ms ||
    new.exit_delay_ms < old.exit_delay_ms
}

/// Which rules a buy of `amount` breaks. Zero means calm.
/// `loss_age_ms` is how long ago this coin was last sold at a loss.
public fun flags(
    rules: &Rules,
    loss_age_ms: Option<u64>,
    buys_last_hour: u64,
    recent_sizes: &vector<u64>,
    amount: u64,
): u8 {
    let mut out = 0;
    if (loss_age_ms.is_some_and!(|age| *age < rules.rebuy_window_ms)) out = out | REBUY;
    if (buys_last_hour >= rules.calm_buys) out = out | CHURN;
    let n = recent_sizes.length();
    if (n >= MIN_SAMPLES) {
        let mut sum: u128 = 0;
        recent_sizes.do_ref!(|s| sum = sum + (*s as u128));
        // amount / (sum / n) > pct / 100, kept in integers
        if ((amount as u128) * 100 * (n as u128) > (rules.oversize_pct as u128) * sum) {
            out = out | OVERSIZE
        }
    };
    out
}

public fun rebuy_window_ms(r: &Rules): u64 { r.rebuy_window_ms }
public fun calm_buys(r: &Rules): u64 { r.calm_buys }
public fun oversize_pct(r: &Rules): u64 { r.oversize_pct }
public fun freeze_ms(r: &Rules): u64 { r.freeze_ms }
public fun ai_max_ms(r: &Rules): u64 { r.ai_max_ms }
public fun exit_delay_ms(r: &Rules): u64 { r.exit_delay_ms }

public fun ring(): u64 { RING }
public fun min_freeze_ms(): u64 { MIN_FREEZE_MS }
public fun flag_rebuy(): u8 { REBUY }
public fun flag_churn(): u8 { CHURN }
public fun flag_oversize(): u8 { OVERSIZE }
