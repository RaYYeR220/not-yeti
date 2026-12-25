/// Between the trader and the DEX sits an adapter. These tests treat it as hostile.
#[test_only, allow(deprecated_usage, dead_code, unused_mut_ref)]
module notyeti::order_tests;

use notyeti::igloo::{Self, Igloo};
use notyeti::registry::Registry;
use notyeti::rules;
use notyeti::world::{Self, QUOTE, MEME};
use std::unit_test::{assert_eq, destroy};
use sui::balance;
use sui::clock::Clock;
use sui::coin;

const MINUTE: u64 = 60_000;

/// Runs `$f` on an igloo that holds 900 QUOTE and 100 MEME.
macro fun hostile($f: |&mut Igloo<QUOTE>, &mut Registry, &Clock, &mut TxContext|) {
    let mut w = world::new();
    w.buy(100, 100);
    let (igloo, reg, _, _, clock, ctx) = w.parts();
    $f(igloo, reg, clock, ctx);
    abort 0
}

#[test, expected_failure(abort_code = igloo::EUnknownAdapter)]
fun an_unknown_adapter_cannot_buy() {
    hostile!(|igloo, reg, clock, ctx| {
        let order = igloo.buy_order<_, MEME>(igloo.as_owner(ctx), world::pool(), 100, 1);
        let (_paid, _ticket) = igloo.begin_buy(world::rogue(), reg, order, world::pool(), clock);
        abort 0
    })
}

#[test, expected_failure(abort_code = igloo::EUnknownAdapter)]
fun an_unknown_adapter_cannot_sell() {
    hostile!(|igloo, reg, clock, ctx| {
        let order = igloo.sell_order<_, MEME>(igloo.as_owner(ctx), world::pool(), 100, 1);
        let (_paid, _ticket) = igloo.begin_sell(world::rogue(), reg, order, world::pool(), clock);
        abort 0
    })
}

#[test, expected_failure(abort_code = igloo::EWrongPool)]
fun an_adapter_cannot_buy_in_another_pool() {
    hostile!(|igloo, reg, clock, ctx| {
        let order = igloo.buy_order<_, MEME>(igloo.as_owner(ctx), world::pool(), 100, 1);
        let (_paid, _ticket) = igloo.begin_buy(world::dex(), reg, order, world::shady(), clock);
        abort 0
    })
}

#[test, expected_failure(abort_code = igloo::EWrongPool)]
fun an_adapter_cannot_sell_into_another_pool() {
    hostile!(|igloo, reg, clock, ctx| {
        let order = igloo.sell_order<_, MEME>(igloo.as_owner(ctx), world::pool(), 100, 1);
        let (_paid, _ticket) = igloo.begin_sell(world::dex(), reg, order, world::shady(), clock);
        abort 0
    })
}

#[test]
fun an_adapter_gets_exactly_what_was_ordered() {
    let mut w = world::new();
    let (igloo, reg, _, _, clock, ctx) = w.parts();
    let order = igloo.buy_order<_, MEME>(igloo.as_owner(ctx), world::pool(), 100, 900);
    let (paid, ticket) = igloo.begin_buy(world::dex(), reg, order, world::pool(), clock);
    assert_eq!(paid.value(), 100);
    destroy(paid);
    igloo.settle_buy(world::dex(), ticket, balance::create_for_testing(900), balance::zero(), clock);
    w.end();
}

#[test, expected_failure(abort_code = igloo::EWrongTicket)]
fun a_rogue_cannot_settle_someone_elses_buy() {
    hostile!(|igloo, reg, clock, ctx| {
        let order = igloo.buy_order<_, MEME>(igloo.as_owner(ctx), world::pool(), 100, 1);
        let (paid, ticket) = igloo.begin_buy(world::dex(), reg, order, world::pool(), clock);
        destroy(paid);
        igloo.settle_buy(world::rogue(), ticket, balance::create_for_testing(1), balance::zero(), clock);
    })
}

#[test, expected_failure(abort_code = igloo::EWrongTicket)]
fun a_rogue_cannot_settle_someone_elses_sell() {
    hostile!(|igloo, reg, clock, ctx| {
        let order = igloo.sell_order<_, MEME>(igloo.as_owner(ctx), world::pool(), 100, 1);
        let (paid, ticket) = igloo.begin_sell(world::dex(), reg, order, world::pool(), clock);
        destroy(paid);
        igloo.settle_sell(world::rogue(), ticket, balance::create_for_testing(1), balance::zero(), clock);
    })
}

#[test, expected_failure(abort_code = igloo::EOneAtATime)]
fun buys_cannot_overlap_to_slip_under_the_rules() {
    hostile!(|igloo, reg, clock, ctx| {
        let one = igloo.buy_order<_, MEME>(igloo.as_owner(ctx), world::pool(), 100, 1);
        let two = igloo.buy_order<_, MEME>(igloo.as_owner(ctx), world::pool(), 100, 1);
        let (_paid, _ticket) = igloo.begin_buy(world::dex(), reg, one, world::pool(), clock);
        let (_paid2, _ticket2) = igloo.begin_buy(world::dex(), reg, two, world::pool(), clock);
        abort 0
    })
}

#[test, expected_failure(abort_code = igloo::EZeroAmount)]
fun a_buy_needs_a_minimum() { let mut w = world::new(); w.buy_at(world::pool(), 100, 1, 0, 0); abort }

#[test, expected_failure(abort_code = igloo::EZeroAmount)]
fun a_buy_needs_an_amount() { let mut w = world::new(); w.buy_at(world::pool(), 0, 1, 1, 0); abort }

#[test, expected_failure(abort_code = igloo::EZeroAmount)]
fun a_sell_needs_a_minimum() {
    let mut w = world::new();
    w.buy(100, 100);
    w.sell_at(world::pool(), 10, 1, 0, 0);
    abort
}

#[test, expected_failure(abort_code = igloo::EZeroAmount)]
fun a_thaw_needs_a_minimum() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    w.wait(10 * MINUTE);
    w.confirm(block, 1, 0);
    abort
}

#[test, expected_failure(abort_code = igloo::EBadRefund)]
fun a_sell_that_sells_nothing_is_rejected() {
    let mut w = world::new();
    w.buy(100, 100);
    w.sell_at(world::pool(), 10, 1, 1, 10);
    abort
}

#[test, expected_failure(abort_code = igloo::ENotEnough)]
fun you_cannot_spend_what_is_not_there() { let mut w = world::new(); w.buy(1_001, 1); abort }

#[test, expected_failure(abort_code = igloo::ESameCoin)]
fun money_cannot_buy_itself() {
    hostile!(|igloo, _reg, _clock, ctx| {
        let _order = igloo.buy_order<_, QUOTE>(igloo.as_owner(ctx), world::pool(), 1, 1);
        abort 0
    })
}

#[test, expected_failure(abort_code = igloo::ESameCoin)]
fun money_cannot_be_sold() {
    hostile!(|igloo, _reg, _clock, ctx| {
        let _order = igloo.sell_order<_, QUOTE>(igloo.as_owner(ctx), world::pool(), 1, 1);
        abort 0
    })
}

// === A retired adapter ===

#[test]
fun a_retired_adapter_can_still_sell() {
    let mut w = world::new();
    w.buy(100, 1_000);
    let (_, reg, admin, _, _, _) = w.parts();
    admin.retire_adapter<world::Dex>(reg);
    w.sell(1_000, 100);
    w.end();
}

#[test, expected_failure(abort_code = igloo::EUnknownAdapter)]
fun a_retired_adapter_cannot_buy() {
    let mut w = world::new();
    let (_, reg, admin, _, _, _) = w.parts();
    admin.retire_adapter<world::Dex>(reg);
    w.buy(100, 1);
    abort
}

#[test, expected_failure(abort_code = igloo::EUnknownAdapter)]
fun a_retired_adapter_cannot_thaw() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    w.wait(10 * MINUTE);
    let (_, reg, admin, _, _, _) = w.parts();
    admin.retire_adapter<world::Dex>(reg);
    w.confirm(block, 1, 1);
    abort
}

#[test]
fun an_adapter_can_come_back() {
    let mut w = world::new();
    let (_, reg, admin, _, _, _) = w.parts();
    admin.retire_adapter<world::Dex>(reg);
    admin.add_adapter<world::Dex>(reg);
    w.buy(100, 1);
    w.end();
}

#[test, expected_failure(abort_code = notyeti::registry::EUnknownAdapter)]
fun an_adapter_that_was_never_there_cannot_retire() {
    let mut w = world::new();
    let (_, reg, admin, _, _, _) = w.parts();
    admin.retire_adapter<world::Rogue>(reg);
    abort
}

// === Two igloos ===

/// The first igloo is the owner's, the second belongs to someone else.
macro fun neighbours($f: |&mut Igloo<QUOTE>, &mut Igloo<QUOTE>, &Registry, &Clock, &mut TxContext|) {
    let mut w = world::new();
    w.buy(100, 100);
    w.as_user(world::thief());
    let (mine, reg, _, _, clock, ctx) = w.parts();
    let mut other = igloo::open<QUOTE>(reg, rules::default(), option::none(), ctx);
    other.deposit(reg, coin::mint_for_testing<QUOTE>(500, ctx));
    $f(mine, &mut other, reg, clock, ctx);
    abort 0
}

#[test, expected_failure(abort_code = igloo::EWrongIgloo)]
fun an_access_only_fits_its_own_igloo() {
    neighbours!(|mine, other, _reg, _clock, ctx| {
        let _order = mine.buy_order<_, MEME>(other.as_owner(ctx), world::pool(), 1, 1);
        abort 0
    })
}

#[test, expected_failure(abort_code = igloo::EWrongIgloo)]
fun a_buy_order_only_fits_its_own_igloo() {
    neighbours!(|mine, other, reg, clock, ctx| {
        let order = other.buy_order<_, MEME>(other.as_owner(ctx), world::pool(), 1, 1);
        let (_paid, _ticket) = mine.begin_buy(world::dex(), reg, order, world::pool(), clock);
        abort 0
    })
}

#[test, expected_failure(abort_code = igloo::EWrongIgloo)]
fun a_sell_order_only_fits_its_own_igloo() {
    neighbours!(|mine, other, reg, clock, ctx| {
        let order = other.sell_order<_, MEME>(other.as_owner(ctx), world::pool(), 1, 1);
        let (_paid, _ticket) = mine.begin_sell(world::dex(), reg, order, world::pool(), clock);
        abort 0
    })
}

#[test, expected_failure(abort_code = igloo::EWrongTicket)]
fun a_buy_settles_where_it_began() {
    neighbours!(|mine, other, reg, clock, ctx| {
        let order = other.buy_order<_, MEME>(other.as_owner(ctx), world::pool(), 1, 1);
        let (paid, ticket) = other.begin_buy(world::dex(), reg, order, world::pool(), clock);
        destroy(paid);
        mine.settle_buy(world::dex(), ticket, balance::create_for_testing(1), balance::zero(), clock);
    })
}

#[test, expected_failure(abort_code = igloo::EWrongTicket)]
fun a_sell_settles_where_it_began() {
    let mut w = world::new();
    w.buy(100, 100);
    let (mine, reg, _, _, clock, ctx) = w.parts();
    let order = mine.sell_order<_, MEME>(mine.as_owner(ctx), world::pool(), 1, 1);
    let (paid, ticket) = mine.begin_sell(world::dex(), reg, order, world::pool(), clock);
    destroy(paid);
    w.as_user(world::thief());
    let (_, reg, _, _, clock, ctx) = w.parts();
    let mut other = igloo::open<QUOTE>(reg, rules::default(), option::none(), ctx);
    other.settle_sell(world::dex(), ticket, balance::create_for_testing(1), balance::zero(), clock);
    abort 0
}
