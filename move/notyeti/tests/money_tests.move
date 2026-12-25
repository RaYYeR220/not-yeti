/// Every coin is accounted for: deposits, coins sent by mistake, exits and cost.
#[test_only, allow(deprecated_usage, dead_code)]
module notyeti::money_tests;

use notyeti::igloo;
use notyeti::rules;
use notyeti::world::{Self, QUOTE, MEME, OTHER};
use std::unit_test::{assert_eq, destroy};
use sui::coin::{Self, Coin};
use sui::test_scenario as ts;

const HOUR: u64 = 3_600_000;

// === Deposits ===

#[test, expected_failure(abort_code = igloo::EZeroAmount)]
fun an_empty_deposit_is_refused() {
    let mut w = world::new();
    let (igloo, reg, _, _, _, ctx) = w.parts();
    igloo.deposit(reg, coin::zero<QUOTE>(ctx));
    abort 0
}

#[test]
fun a_deposit_may_reach_the_limit() {
    let mut w = world::new();
    let (igloo, reg, _, _, _, ctx) = w.parts();
    igloo.deposit(reg, coin::mint_for_testing<QUOTE>(4_000, ctx));
    assert_eq!(w.igloo().held<_, QUOTE>(), 5_000);
    w.end();
}

#[test]
fun limits_and_pools_can_change_back() {
    let mut w = world::new();
    let (igloo, reg, admin, _, _, ctx) = w.parts();
    admin.delist_pool(reg, world::pool());
    admin.list_pool(reg, world::pool());
    admin.set_deposit_cap<QUOTE>(reg, 9_000);
    igloo.deposit(reg, coin::mint_for_testing<QUOTE>(8_000, ctx));
    w.buy(100, 1);
    w.end();
}

// === The coin an igloo counts in ===

/// Buying QUOTE with a memecoin would look like a sell, and sells never freeze.
#[test, expected_failure(abort_code = igloo::ENotAQuote)]
fun a_memecoin_cannot_be_the_money() {
    let mut w = world::new();
    let (_, reg, _, _, _, ctx) = w.parts();
    igloo::open<MEME>(reg, rules::default(), option::none(), ctx).share();
    abort 0
}

#[test]
fun an_open_igloo_outlives_its_quote_listing() {
    let mut w = world::new();
    let (_, reg, admin, _, _, _) = w.parts();
    admin.disallow_quote<QUOTE>(reg);
    w.buy(100, 1_000);
    w.sell(1_000, 100);
    w.end();
}

// === Coins sent to the igloo's address ===

#[test]
fun coins_sent_to_the_address_are_not_lost() {
    let mut w = world::new();
    let home = object::id_address(w.igloo());
    let (_, _, _, _, _, ctx) = w.parts();
    transfer::public_transfer(coin::mint_for_testing<QUOTE>(700, ctx), home);
    w.as_user(world::helper());
    let sent = ts::most_recent_receiving_ticket<Coin<QUOTE>>(&home.to_id());
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.receive_coin(sent, ctx);
    assert_eq!(w.igloo().held<_, QUOTE>(), 1_700);
    w.end();
}

#[test, expected_failure(abort_code = igloo::ENotAllowed)]
fun a_thief_cannot_pick_up_sent_coins() {
    let mut w = world::new();
    let home = object::id_address(w.igloo());
    let (_, _, _, _, _, ctx) = w.parts();
    transfer::public_transfer(coin::mint_for_testing<QUOTE>(700, ctx), home);
    w.as_user(world::thief());
    let sent = ts::most_recent_receiving_ticket<Coin<QUOTE>>(&home.to_id());
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.receive_coin(sent, ctx);
    abort 0
}

#[test]
fun an_address_balance_is_not_lost() {
    let mut w = world::new();
    let home = object::id_address(w.igloo());
    let (_, _, _, _, _, ctx) = w.parts();
    coin::mint_for_testing<QUOTE>(700, ctx).send_funds(home);
    w.as_user(world::owner());
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.receive_funds<_, QUOTE>(700, ctx);
    assert_eq!(w.igloo().held<_, QUOTE>(), 1_700);
    w.end();
}

#[test, expected_failure(abort_code = igloo::ENotAllowed)]
fun a_thief_cannot_pick_up_an_address_balance() {
    let mut w = world::new();
    w.as_user(world::thief());
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.receive_funds<_, QUOTE>(1, ctx);
    abort 0
}

// === Exits and the recorded cost ===

#[test, expected_failure(abort_code = igloo::EZeroAmount)]
fun an_empty_exit_is_refused() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.request_exit<_, QUOTE>(0, clock, ctx);
    abort 0
}

#[test]
fun a_called_off_exit_brings_the_cost_back() {
    let mut w = world::new();
    w.buy(100, 1_000);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let claimed = igloo.request_exit<_, MEME>(200, clock, ctx);
    let called_off = igloo.request_exit<_, MEME>(600, clock, ctx);
    let (tracked, cost) = igloo.position<_, MEME>();
    assert_eq!(vector[tracked, cost], vector[200, 20]);
    w.wait(HOUR);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    destroy(igloo.claim_exit<_, MEME>(claimed, clock, ctx));
    igloo.cancel_exit<_, MEME>(called_off, ctx);
    let (tracked, cost) = igloo.position<_, MEME>();
    assert_eq!(vector[tracked, cost], vector[800, 80]);
    w.end();
}

/// Claiming a tiny old exit while the rest is on its way out used to wipe the
/// cost, and with it the memory of a loss.
#[test]
fun a_dust_exit_does_not_hide_a_loss() {
    let mut w = world::new();
    w.buy(100, 1_000);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let dust = igloo.request_exit<_, MEME>(1, clock, ctx);
    w.wait(5 * HOUR);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let rest = igloo.request_exit<_, MEME>(999, clock, ctx);
    destroy(igloo.claim_exit<_, MEME>(dust, clock, ctx));
    igloo.cancel_exit<_, MEME>(rest, ctx);
    w.sell(999, 10);
    assert_eq!(w.check(100), 1);
    w.end();
}

/// Coins from outside leave first, so the cost of the bought ones stays.
#[test]
fun deposited_coins_leave_before_bought_ones() {
    let mut w = world::new();
    w.buy(100, 1_000);
    let (igloo, reg, _, _, clock, ctx) = w.parts();
    igloo.deposit(reg, coin::mint_for_testing<MEME>(500, ctx));
    igloo.request_exit<_, MEME>(500, clock, ctx);
    let (tracked, cost) = igloo.position<_, MEME>();
    assert_eq!(vector[tracked, cost], vector[1_000, 100]);
    w.end();
}

#[test]
fun an_exit_of_an_unknown_coin_has_no_cost() {
    let mut w = world::new();
    let (igloo, reg, admin, _, clock, ctx) = w.parts();
    admin.set_deposit_cap<OTHER>(reg, 10);
    igloo.deposit(reg, coin::mint_for_testing<OTHER>(10, ctx));
    let exit = igloo.request_exit<_, OTHER>(10, clock, ctx);
    igloo.cancel_exit<_, OTHER>(exit, ctx);
    assert_eq!(igloo.held<_, OTHER>(), 10);
    let (tracked, cost) = igloo.position<_, OTHER>();
    assert_eq!(vector[tracked, cost], vector[0, 0]);
    w.end();
}

// === What counts as a loss, and what counts as usual ===

#[test]
fun breaking_even_is_not_a_loss() {
    let mut w = world::new();
    w.buy(100, 1_000);
    w.sell(1_000, 100);
    assert_eq!(w.check(1), 0);
    w.end();
}

#[test]
fun the_usual_size_is_what_was_really_spent() {
    let mut w = world::new();
    3u64.do!(|_| { w.buy_at(world::pool(), 30, 1, 1, 20); w.wait(HOUR); });
    assert_eq!(w.check(30), 0);
    assert_eq!(w.check(31), 4);
    w.end();
}
