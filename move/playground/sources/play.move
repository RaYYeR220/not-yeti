/// PLAY is practice money for the testnet playground. Anyone can take some.
/// It has no value and never leaves testnet.
#[allow(deprecated_usage)]
module playground::play;

use sui::coin::{Self, Coin, TreasuryCap};

const DRIP: u64 = 1_000_000_000_000; // 1,000 PLAY

public struct PLAY has drop {}

public struct Tap has key {
    id: UID,
    cap: TreasuryCap<PLAY>,
}

fun init(otw: PLAY, ctx: &mut TxContext) {
    let (cap, metadata) = coin::create_currency(
        otw, 9, b"PLAY", b"Practice money",
        b"Testnet practice money for Not Yeti. Worth nothing.", option::none(), ctx,
    );
    transfer::public_freeze_object(metadata);
    transfer::share_object(Tap { id: object::new(ctx), cap });
}

public fun drip(tap: &mut Tap, ctx: &mut TxContext): Coin<PLAY> { tap.cap.mint(DRIP, ctx) }
