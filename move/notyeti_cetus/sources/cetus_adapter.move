/// Carries an igloo's trades to Cetus. Money goes from the igloo to the pool and
/// straight back inside one call, so nobody can pick it up on the way.
///
/// Cetus orders the two coins of a pool itself, so every action comes in two
/// forms: `_a` when the coin being traded is the pool's coin A, `_b` when it's B.
///
/// The numbers are in the order, and the order comes from the core. None of these
/// functions takes a `TxContext`, so none of them can act for the owner, today or
/// after an upgrade: an upgrade can't change the inputs of a public function.
module notyeti_cetus::cetus_adapter;

use cetus::config::GlobalConfig;
use cetus::pool::{Self, Pool};
use cetus::tick_math;
use notyeti::igloo::{Igloo, BuyOrder, SellOrder};
use notyeti::registry::Registry;
use sui::balance::{Self, Balance};
use sui::clock::Clock;

/// Only this module can make one. The registry knows the adapter by this type.
public struct Cetus has drop {}

// === Buys: calm ones, and thawed ones the owner confirmed ===

public fun buy_a<X, Q>(
    igloo: &mut Igloo<Q>,
    reg: &Registry,
    order: BuyOrder<X>,
    config: &GlobalConfig,
    pool: &mut Pool<X, Q>,
    clock: &Clock,
) {
    let (paid, ticket) = igloo.begin_buy(Cetus {}, reg, order, object::id(pool), clock);
    let (out, refund) = b_to_a(config, pool, paid, clock);
    igloo.settle_buy(Cetus {}, ticket, out, refund, clock);
}

public fun buy_b<Q, X>(
    igloo: &mut Igloo<Q>,
    reg: &Registry,
    order: BuyOrder<X>,
    config: &GlobalConfig,
    pool: &mut Pool<Q, X>,
    clock: &Clock,
) {
    let (paid, ticket) = igloo.begin_buy(Cetus {}, reg, order, object::id(pool), clock);
    let (out, refund) = a_to_b(config, pool, paid, clock);
    igloo.settle_buy(Cetus {}, ticket, out, refund, clock);
}

// === Sells ===

public fun sell_a<X, Q>(
    igloo: &mut Igloo<Q>,
    reg: &Registry,
    order: SellOrder<X>,
    config: &GlobalConfig,
    pool: &mut Pool<X, Q>,
    clock: &Clock,
) {
    let (paid, ticket) = igloo.begin_sell(Cetus {}, reg, order, object::id(pool), clock);
    let (out, refund) = a_to_b(config, pool, paid, clock);
    igloo.settle_sell(Cetus {}, ticket, out, refund, clock);
}

public fun sell_b<Q, X>(
    igloo: &mut Igloo<Q>,
    reg: &Registry,
    order: SellOrder<X>,
    config: &GlobalConfig,
    pool: &mut Pool<Q, X>,
    clock: &Clock,
) {
    let (paid, ticket) = igloo.begin_sell(Cetus {}, reg, order, object::id(pool), clock);
    let (out, refund) = b_to_a(config, pool, paid, clock);
    igloo.settle_sell(Cetus {}, ticket, out, refund, clock);
}

// === Swaps. Both return what came out and whatever the pool couldn't take. ===

fun a_to_b<A, B>(
    config: &GlobalConfig,
    pool: &mut Pool<A, B>,
    mut paid: Balance<A>,
    clock: &Clock,
): (Balance<B>, Balance<A>) {
    let (none, out, receipt) = pool::flash_swap(
        config, pool, true, true, paid.value(), tick_math::min_sqrt_price(), clock,
    );
    none.destroy_zero();
    let due = paid.split(pool::swap_pay_amount(&receipt));
    pool::repay_flash_swap(config, pool, due, balance::zero(), receipt);
    (out, paid)
}

fun b_to_a<A, B>(
    config: &GlobalConfig,
    pool: &mut Pool<A, B>,
    mut paid: Balance<B>,
    clock: &Clock,
): (Balance<A>, Balance<B>) {
    let (out, none, receipt) = pool::flash_swap(
        config, pool, false, true, paid.value(), tick_math::max_sqrt_price(), clock,
    );
    none.destroy_zero();
    let due = paid.split(pool::swap_pay_amount(&receipt));
    pool::repay_flash_swap(config, pool, balance::zero(), due, receipt);
    (out, paid)
}
