/// SNOW is the memecoin of the testnet playground, traded against PLAY on Cetus.
#[allow(deprecated_usage)]
module playground::snow;

use sui::coin;

const SUPPLY: u64 = 1_000_000_000_000_000_000; // 1,000,000,000 SNOW

public struct SNOW has drop {}

fun init(otw: SNOW, ctx: &mut TxContext) {
    let (mut cap, metadata) = coin::create_currency(
        otw, 9, b"SNOW", b"Practice Snow",
        b"The practice memecoin of Not Yeti's testnet playground. Worth nothing.",
        option::none(), ctx,
    );
    transfer::public_freeze_object(metadata);
    transfer::public_transfer(cap.mint(SUPPLY, ctx), ctx.sender());
    // Nobody can print more.
    transfer::public_freeze_object(cap);
}
