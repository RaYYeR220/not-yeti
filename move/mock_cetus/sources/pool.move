/// A pool with Cetus' function signatures and simple insides: constant product,
/// a 1% fee, and a limit on how much one swap may take.
module mock_cetus::pool;

use mock_cetus::config::GlobalConfig;
use mock_cetus::tick_math;
use sui::balance::{Self, Balance};
use sui::clock::Clock;

const EPaused: u64 = 11;
const EBadAmount: u64 = 12;
const EBadPriceLimit: u64 = 13;
const EWrongPool: u64 = 14;
const EWrongPayment: u64 = 15;

public struct Pool<phantom A, phantom B> has key, store {
    id: UID,
    a: Balance<A>,
    b: Balance<B>,
    takes_at_most: u64,
    gives_nothing: bool,
    paused: bool,
}

public struct FlashSwapReceipt<phantom A, phantom B> { pool: ID, a2b: bool, pay: u64 }

// === For the tests ===

public fun new<A, B>(
    a: Balance<A>,
    b: Balance<B>,
    takes_at_most: u64,
    ctx: &mut TxContext,
): Pool<A, B> {
    Pool { id: object::new(ctx), a, b, takes_at_most, gives_nothing: false, paused: false }
}

public fun give_nothing<A, B>(pool: &mut Pool<A, B>) { pool.gives_nothing = true; }
public fun pause<A, B>(pool: &mut Pool<A, B>) { pool.paused = true; }
public fun reserves<A, B>(pool: &Pool<A, B>): (u64, u64) { (pool.a.value(), pool.b.value()) }

// === Same signatures as Cetus ===

public fun flash_swap<A, B>(
    config: &GlobalConfig,
    pool: &mut Pool<A, B>,
    a2b: bool,
    by_amount_in: bool,
    amount: u64,
    sqrt_price_limit: u128,
    _clock: &Clock,
): (Balance<A>, Balance<B>, FlashSwapReceipt<A, B>) {
    config.checked_package_version();
    assert!(!pool.paused, EPaused);
    assert!(by_amount_in && amount > 0, EBadAmount);
    let limit = if (a2b) tick_math::min_sqrt_price() else tick_math::max_sqrt_price();
    assert!(sqrt_price_limit == limit, EBadPriceLimit);
    let pay = amount.min(pool.takes_at_most);
    let out = if (pool.gives_nothing) 0
    else if (a2b) quote(pool.a.value(), pool.b.value(), pay)
    else quote(pool.b.value(), pool.a.value(), pay);
    let receipt = FlashSwapReceipt { pool: object::id(pool), a2b, pay };
    if (a2b) (balance::zero(), pool.b.split(out), receipt)
    else (pool.a.split(out), balance::zero(), receipt)
}

public fun repay_flash_swap<A, B>(
    config: &GlobalConfig,
    pool: &mut Pool<A, B>,
    a: Balance<A>,
    b: Balance<B>,
    receipt: FlashSwapReceipt<A, B>,
) {
    config.checked_package_version();
    let FlashSwapReceipt { pool: id, a2b, pay } = receipt;
    assert!(id == object::id(pool), EWrongPool);
    let (due_a, due_b) = if (a2b) (pay, 0) else (0, pay);
    assert!(a.value() == due_a && b.value() == due_b, EWrongPayment);
    pool.a.join(a);
    pool.b.join(b);
}

public fun swap_pay_amount<A, B>(receipt: &FlashSwapReceipt<A, B>): u64 { receipt.pay }

fun quote(from: u64, to: u64, paid: u64): u64 {
    let after_fee = (paid as u128) * 99 / 100;
    ((to as u128) * after_fee / ((from as u128) + after_fee)) as u64
}
