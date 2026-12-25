/// Trading bots: what they may do, and the most they can cost their owner.
#[test_only, allow(deprecated_usage)]
module notyeti::agent_tests;

use notyeti::igloo;
use notyeti::world::{Self, QUOTE, MEME};
use std::unit_test::{assert_eq, destroy};
use sui::coin;

const MINUTE: u64 = 60_000;

#[test]
fun an_agent_trades_within_its_budget() {
    let mut w = world::new();
    let cap = w.hire(150);
    w.agent_buy(&cap, 100, 500, 20);
    assert_eq!(w.igloo().budget_left(object::id(&cap)), 70);
    w.agent_buy(&cap, 70, 1, 0); // to the last coin
    assert_eq!(w.igloo().budget_left(object::id(&cap)), 0);
    destroy(cap);
    w.end();
}

#[test, expected_failure(abort_code = igloo::EOverBudget)]
fun an_agent_cannot_overspend() {
    let mut w = world::new();
    let cap = w.hire(99);
    w.agent_buy(&cap, 100, 1, 0);
    abort
}

#[test]
fun an_agent_sells_what_it_bought() {
    let mut w = world::new();
    let cap = w.hire(100);
    w.agent_buy(&cap, 100, 500, 0);
    w.agent_sell(&cap, 300, 90, 100); // the pool only took 200
    assert_eq!(w.igloo().agent_coins<_, MEME>(object::id(&cap)), 300);
    w.agent_sell(&cap, 300, 90, 0);
    assert_eq!(w.igloo().agent_coins<_, MEME>(object::id(&cap)), 0);
    // What it earned belongs to the owner, not to its budget.
    assert_eq!(w.igloo().budget_left(object::id(&cap)), 0);
    destroy(cap);
    w.end();
}

/// Otherwise a bot could sell the owner's coins to itself for next to nothing.
#[test, expected_failure(abort_code = igloo::ENotItsCoins)]
fun an_agent_cannot_sell_the_owners_coins() {
    let mut w = world::new();
    w.buy(100, 1_000);
    let cap = w.hire(500);
    w.agent_sell(&cap, 1, 1, 0);
    abort
}

#[test, expected_failure(abort_code = igloo::ENotItsCoins)]
fun an_agent_cannot_sell_more_than_it_bought() {
    let mut w = world::new();
    w.buy(100, 1_000);
    let cap = w.hire(500);
    w.agent_buy(&cap, 100, 10, 0);
    w.agent_sell(&cap, 11, 1, 0);
    abort
}

#[test, expected_failure(abort_code = igloo::EHotTrade)]
fun an_agent_follows_the_same_rules() {
    let mut w = world::new();
    w.burn_fingers();
    let cap = w.hire(500);
    w.agent_buy(&cap, 100, 1, 0);
    abort
}

#[test]
fun a_cancelled_block_gives_the_budget_back() {
    let mut w = world::new();
    w.burn_fingers();
    let cap = w.hire(500);
    let block = w.agent_freeze(&cap, 400);
    assert_eq!(w.igloo().budget_left(object::id(&cap)), 100);
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.cancel_buy(block, ctx);
    assert_eq!(w.igloo().budget_left(object::id(&cap)), 500);
    destroy(cap);
    w.end();
}

#[test, expected_failure(abort_code = igloo::EOverBudget)]
fun an_agent_cannot_freeze_over_its_budget() {
    let mut w = world::new();
    w.burn_fingers();
    let cap = w.hire(9);
    w.agent_freeze(&cap, 10);
    abort
}

/// The owner says yes to the frozen buy, so the coins are the owner's.
#[test]
fun a_confirmed_buy_belongs_to_the_owner() {
    let mut w = world::new();
    w.burn_fingers();
    let cap = w.hire(500);
    let block = w.agent_freeze(&cap, 400);
    w.wait(10 * MINUTE);
    w.confirm(block, 1_000, 1);
    assert_eq!(w.igloo().agent_coins<_, MEME>(object::id(&cap)), 0);
    destroy(cap);
    w.end();
}

#[test, expected_failure(abort_code = igloo::ENotOwner)]
fun an_agent_cannot_confirm_a_frozen_buy() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    w.wait(10 * MINUTE);
    w.as_user(world::thief());
    w.confirm(block, 1_000, 1);
    abort
}

#[test, expected_failure(abort_code = igloo::ERevoked)]
fun a_revoked_agent_is_locked_out() {
    let mut w = world::new();
    let cap = w.hire(500);
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.revoke_trade_cap(object::id(&cap), ctx);
    w.agent_buy(&cap, 1, 1, 0);
    abort
}

#[test, expected_failure(abort_code = igloo::ERevoked)]
fun an_agent_cannot_be_revoked_twice() {
    let mut w = world::new();
    let cap = w.hire(500);
    let (igloo, _, _, _, _, ctx) = w.parts();
    2u64.do!(|_| igloo.revoke_trade_cap(object::id(&cap), ctx));
    abort
}

#[test]
fun the_backup_address_can_revoke_an_agent() {
    let mut w = world::new();
    let cap = w.hire(500);
    w.as_user(world::helper());
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.revoke_trade_cap(object::id(&cap), ctx);
    igloo::discard_trade_cap(cap);
    w.end();
}

/// Its last block comes back even if the bot is long gone.
#[test]
fun a_revoked_agents_block_can_be_cancelled() {
    let mut w = world::new();
    w.burn_fingers();
    let cap = w.hire(500);
    let block = w.agent_freeze(&cap, 400);
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.revoke_trade_cap(object::id(&cap), ctx);
    igloo.cancel_buy(block, ctx);
    assert_eq!(w.igloo().held<_, QUOTE>(), 980);
    destroy(cap);
    w.end();
}

/// A pool with a 1% fee where price follows what is bought and sold.
public struct Amm has drop { quote: u64, meme: u64 }
fun out(from: u64, to: u64, paid: u64): u64 {
    let p = (paid as u128) * 99 / 100;
    ((to as u128) * p / ((from as u128) + p)) as u64
}
fun sell_meme(a: &mut Amm, n: u64): u64 {
    let got = out(a.meme, a.quote, n);
    a.meme = a.meme + n;
    a.quote = a.quote - got;
    got
}
fun buy_meme(a: &mut Amm, n: u64): u64 {
    let got = out(a.quote, a.meme, n);
    a.quote = a.quote + n;
    a.meme = a.meme - got;
    got
}

/// The worst a bot can do: push the price up, make the igloo buy at the top, and
/// sell into it. It costs the owner the budget and nothing beyond.
#[test]
fun the_budget_is_the_most_an_agent_can_lose() {
    let mut w = world::new();
    let (igloo, reg, _, _, _, ctx) = w.parts();
    igloo.deposit(reg, coin::mint_for_testing<MEME>(5_000, ctx));
    let cap = w.hire(200);
    let mut pool = Amm { quote: 20_000, meme: 20_000 };
    pool.buy_meme(100_000);
    w.agent_buy(&cap, 200, pool.buy_meme(200), 0);
    assert_eq!(w.igloo().held<_, QUOTE>(), 800);
    assert!(w.igloo().held<_, MEME>() >= 5_000);
    destroy(cap);
    w.end();
}
#[test, expected_failure(abort_code = igloo::ENotItsCoins)]
fun a_bot_cannot_crash_the_price_and_sell_the_owners_coins() {
    let mut w = world::new();
    let (igloo, reg, _, _, _, ctx) = w.parts();
    igloo.deposit(reg, coin::mint_for_testing<MEME>(5_000, ctx));
    let cap = w.hire(0);
    let mut pool = Amm { quote: 20_000, meme: 20_000 };
    pool.sell_meme(100_000);
    w.agent_sell(&cap, 5_000, pool.sell_meme(5_000), 0);
    abort
}

#[test, expected_failure(abort_code = igloo::EWrongIgloo)]
fun a_permission_only_fits_its_own_igloo() {
    let mut w = world::new();
    w.as_user(world::thief());
    let (igloo, reg, _, _, _, ctx) = w.parts();
    let mut other = igloo::open<QUOTE>(reg, notyeti::rules::default(), option::none(), ctx);
    let cap = other.issue_trade_cap(500, ctx);
    other.share();
    igloo.as_agent(&cap);
    destroy(cap);
    abort
}

#[test, expected_failure(abort_code = igloo::ERevoked)]
fun a_revoked_permission_opens_nothing() {
    let mut w = world::new();
    let cap = w.hire(500);
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.revoke_trade_cap(object::id(&cap), ctx);
    igloo.as_agent(&cap);
    destroy(cap);
    abort
}

/// The order was fine when it was written, but the owner was faster.
#[test, expected_failure(abort_code = igloo::ERevoked)]
fun revoking_stops_a_buy_that_is_already_ordered() {
    let mut w = world::new();
    let cap = w.hire(500);
    let (igloo, reg, _, _, clock, ctx) = w.parts();
    let access = igloo.as_agent(&cap);
    let order = igloo.buy_order<_, MEME>(access, world::pool(), 100, 1);
    igloo.revoke_trade_cap(object::id(&cap), ctx);
    let (_ticket, _money) = igloo.begin_buy(world::dex(), reg, order, world::pool(), clock);
    abort
}

#[test, expected_failure(abort_code = igloo::ERevoked)]
fun revoking_stops_a_sell_that_is_already_ordered() {
    let mut w = world::new();
    let cap = w.hire(500);
    w.agent_buy(&cap, 100, 500, 0);
    let (igloo, reg, _, _, clock, ctx) = w.parts();
    let access = igloo.as_agent(&cap);
    let order = igloo.sell_order<_, MEME>(access, world::pool(), 100, 1);
    igloo.revoke_trade_cap(object::id(&cap), ctx);
    let (_ticket, _coins) = igloo.begin_sell(world::dex(), reg, order, world::pool(), clock);
    abort
}
