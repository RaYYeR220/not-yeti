#[test_only, allow(deprecated_usage)]
module notyeti::igloo_tests;

use notyeti::chill;
use notyeti::igloo;
use notyeti::rules;
use notyeti::world::{Self, QUOTE, MEME, OTHER};
use std::unit_test::{assert_eq, destroy};
use sui::balance;
use sui::coin;
use sui::event;

const MINUTE: u64 = 60_000;
const HOUR: u64 = 3_600_000;
const DAY: u64 = 86_400_000;

// === Calm trading ===

#[test]
fun a_calm_buy_and_a_winning_sell() {
    let mut w = world::new();
    w.buy(100, 1_000);
    assert_eq!(w.igloo().held<_, QUOTE>(), 900);
    assert_eq!(w.igloo().held<_, MEME>(), 1_000);
    let (tracked, cost) = w.igloo().position<_, MEME>();
    assert_eq!(tracked, 1_000);
    assert_eq!(cost, 100);
    w.sell(500, 60);
    let (tracked, cost) = w.igloo().position<_, MEME>();
    assert_eq!(tracked, 500);
    assert_eq!(cost, 50);
    // Sold above cost, so buying back is calm.
    assert_eq!(w.check(100), 0);
    w.end();
}

#[test]
fun a_partial_fill_only_counts_what_was_spent() {
    let mut w = world::new();
    w.buy_at(world::pool(), 100, 700, 700, 30);
    assert_eq!(w.igloo().held<_, QUOTE>(), 930);
    let (tracked, cost) = w.igloo().position<_, MEME>();
    assert_eq!(tracked, 700);
    assert_eq!(cost, 70);
    w.sell_at(world::pool(), 700, 35, 35, 350);
    let (tracked, cost) = w.igloo().position<_, MEME>();
    assert_eq!(tracked, 350);
    assert_eq!(cost, 35);
    w.end();
}

#[test, expected_failure(abort_code = igloo::ETooLittleOut)]
fun the_signed_minimum_is_checked_on_buys() {
    let mut w = world::new();
    w.buy_at(world::pool(), 100, 699, 700, 0);
    abort
}

#[test, expected_failure(abort_code = igloo::ETooLittleOut)]
fun the_signed_minimum_is_checked_on_sells() {
    let mut w = world::new();
    w.buy(100, 1_000);
    w.sell_at(world::pool(), 1_000, 99, 100, 0);
    abort
}

#[test, expected_failure(abort_code = igloo::EBadRefund)]
fun a_buy_that_spends_nothing_is_rejected() {
    let mut w = world::new();
    w.buy_at(world::pool(), 100, 5, 1, 100);
    abort
}

// === What makes a buy hot ===

#[test, expected_failure(abort_code = igloo::EHotTrade)]
fun buying_back_after_a_loss_is_refused() {
    let mut w = world::new();
    w.burn_fingers();
    w.buy(100, 1_000);
    abort
}

#[test]
fun a_loss_cools_off_after_the_window() {
    let mut w = world::new();
    w.burn_fingers();
    assert_eq!(w.check(100), 1);
    w.wait(HOUR);
    assert_eq!(w.check(100), 0);
    w.buy(100, 1_000);
    w.end();
}

#[test, expected_failure(abort_code = igloo::EHotTrade)]
fun a_third_buy_within_the_hour_is_refused() {
    let mut w = world::new();
    w.buy(10, 100);
    w.buy(10, 100);
    w.buy(10, 100);
    abort
}

#[test]
fun a_big_jump_in_size_is_hot() {
    let mut w = world::new();
    3u64.do!(|_| { w.buy(10, 100); w.wait(HOUR); });
    assert_eq!(w.check(30), 0);
    assert_eq!(w.check(31), 4);
    w.end();
}

#[test]
fun only_the_last_ten_buys_are_remembered() {
    let mut w = world::new();
    w.buy(200, 100);
    w.wait(HOUR);
    10u64.do!(|_| { w.buy(10, 100); w.wait(HOUR); });
    // The 200 has dropped out, so the average is 10 again.
    assert_eq!(w.check(31), 4);
    w.end();
}

#[test]
fun coins_from_outside_never_count_as_a_loss() {
    let mut w = world::new();
    let (igloo, reg, _, _, _, ctx) = w.parts();
    igloo.deposit(reg, coin::mint_for_testing<MEME>(500, ctx));
    w.sell(500, 1);
    assert_eq!(w.check(100), 0);
    w.end();
}

#[test]
fun a_mixed_sell_judges_only_the_coins_bought_here() {
    let mut w = world::new();
    w.buy(100, 100);
    let (igloo, reg, _, _, _, ctx) = w.parts();
    igloo.deposit(reg, coin::mint_for_testing<MEME>(100, ctx));
    // 200 coins for 220: the 100 bought here got 110 against a cost of 100.
    w.sell(200, 220);
    assert_eq!(w.check(100), 0);
    let (tracked, cost) = w.igloo().position<_, MEME>();
    assert_eq!(tracked + cost, 0);
    w.end();
}

// === Ice ===

#[test]
fun a_hot_buy_freezes_and_buys_nothing() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(200);
    assert_eq!(w.igloo().held<_, QUOTE>(), 780);
    assert_eq!(w.igloo().held<_, MEME>(), 0);
    assert_eq!(w.igloo().block_amount(block), 200);
    assert_eq!(w.igloo().block_flags(block), 1);
    assert_eq!(w.igloo().thaw_at(block), w.now() + 10 * MINUTE);
    w.end();
}

#[test, expected_failure(abort_code = igloo::ECalmTrade)]
fun a_calm_buy_cannot_be_frozen() {
    let mut w = world::new();
    w.freeze_it(100);
    abort
}

#[test]
fun cancel_is_free_at_any_moment() {
    let mut w = world::new();
    w.burn_fingers();
    let a = w.freeze_it(200);
    let b = w.freeze_it(300);
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.cancel_buy(a, ctx);
    w.wait(DAY);
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.cancel_buy(b, ctx);
    assert_eq!(w.igloo().held<_, QUOTE>(), 980);
    assert_eq!(w.igloo().ice_count(), 0);
    let (_, frozen, cancelled, confirmed, _) = w.igloo().tally();
    assert_eq!(frozen, 2);
    assert_eq!(cancelled, 2);
    assert_eq!(confirmed, 0);
    w.end();
}

#[test, expected_failure(abort_code = igloo::EStillFrozen)]
fun confirming_one_millisecond_early_fails() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    w.wait(10 * MINUTE - 1);
    w.confirm(block, 1_000, 1);
    abort
}

#[test]
fun a_thawed_buy_goes_through_when_confirmed() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    w.wait(10 * MINUTE);
    w.confirm(block, 900, 900);
    assert_eq!(w.igloo().held<_, MEME>(), 900);
    let (_, _, _, confirmed, _) = w.igloo().tally();
    assert_eq!(confirmed, 1);
    let bought = event::events_by_type<igloo::Bought>();
    assert_eq!(bought[bought.length() - 1].bought_from(), option::some(block));
    assert_eq!(bought[0].bought_from(), option::none());
    w.end();
}

#[test, expected_failure(abort_code = igloo::EMelted)]
fun a_thawed_buy_cannot_be_hoarded() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    w.wait(10 * MINUTE + HOUR);
    w.confirm(block, 900, 1);
    abort
}

#[test, expected_failure(abort_code = igloo::EWrongCoin)]
fun a_block_only_thaws_into_its_own_coin() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    w.wait(10 * MINUTE);
    let (igloo, reg, _, _, clock, ctx) = w.parts();
    let (_paid, _ticket) = igloo.begin_thawed_buy<_, OTHER, _>(
        world::dex(), reg, block, world::pool(), 1, clock, ctx,
    );
    abort
}

#[test, expected_failure(abort_code = igloo::EWrongPool)]
fun a_block_only_thaws_through_its_own_pool() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    w.wait(10 * MINUTE);
    let (igloo, reg, admin, _, clock, ctx) = w.parts();
    admin.list_pool(reg, world::shady());
    let (_paid, _ticket) = igloo.begin_thawed_buy<_, MEME, _>(
        world::dex(), reg, block, world::shady(), 1, clock, ctx,
    );
    abort
}

#[test, expected_failure(abort_code = igloo::ETooMuchIce)]
fun nine_blocks_are_too_many() {
    let mut w = world::new();
    w.burn_fingers();
    9u64.do!(|_| { w.freeze_it(10); });
    abort
}

#[test, expected_failure(abort_code = igloo::ENotOwner)]
fun a_thief_cannot_cancel() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    w.as_user(world::thief());
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.cancel_buy(block, ctx);
    abort
}

// === Proof of Chill and Lofi's AI ===

#[test]
fun chill_halves_the_remaining_wait() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    w.wait(2 * MINUTE);
    let now = w.now();
    let (igloo, _, _, _, clock, _) = w.parts();
    igloo.apply_chill(block, chill::proof_for_testing(world::owner(), option::some(block)), clock);
    assert_eq!(w.igloo().thaw_at(block), now + 4 * MINUTE);
    w.end();
}

#[test]
fun chill_never_brings_the_total_under_a_minute() {
    let mut w = world::new_with(rules::new(HOUR, 2, 300, MINUTE, 0, HOUR));
    w.burn_fingers();
    let block = w.freeze_it(100);
    let frozen_at = w.now();
    w.wait(10_000);
    let (igloo, _, _, _, clock, _) = w.parts();
    igloo.apply_chill(block, chill::proof_for_testing(world::owner(), option::some(block)), clock);
    assert_eq!(w.igloo().thaw_at(block), frozen_at + MINUTE);
    w.end();
}

#[test, expected_failure(abort_code = igloo::EAlreadyChilled)]
fun chill_works_once_per_block() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    let (igloo, _, _, _, clock, _) = w.parts();
    2u64.do!(|_| igloo.apply_chill(
        block, chill::proof_for_testing(world::owner(), option::some(block)), clock,
    ));
    abort
}

#[test, expected_failure(abort_code = igloo::EWrongProof)]
fun someone_elses_chill_does_not_count() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    let (igloo, _, _, _, clock, _) = w.parts();
    igloo.apply_chill(block, chill::proof_for_testing(world::helper(), option::some(block)), clock);
    abort
}

#[test, expected_failure(abort_code = igloo::EWrongProof)]
fun an_arcade_game_does_not_thaw_a_block() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    let (igloo, _, _, _, clock, _) = w.parts();
    igloo.apply_chill(block, chill::proof_for_testing(world::owner(), option::none()), clock);
    abort
}

#[test]
fun lofi_can_add_time_up_to_the_limit() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    let before = w.igloo().thaw_at(block);
    let (igloo, reg, _, lofi, clock, _) = w.parts();
    igloo.lofi_add_time(reg, lofi, block, 10 * MINUTE, clock);
    igloo.lofi_add_time(reg, lofi, block, 20 * MINUTE, clock);
    assert_eq!(w.igloo().thaw_at(block), before + 30 * MINUTE);
    w.end();
}

#[test, expected_failure(abort_code = igloo::ELofiLimit)]
fun lofi_cannot_go_past_the_limit() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    let (igloo, reg, _, lofi, clock, _) = w.parts();
    igloo.lofi_add_time(reg, lofi, block, 20 * MINUTE, clock);
    igloo.lofi_add_time(reg, lofi, block, 10 * MINUTE + 1, clock);
    abort
}

#[test, expected_failure(abort_code = igloo::ELofiLimit)]
fun lofi_overflow_is_refused() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    let (igloo, reg, _, lofi, clock, _) = w.parts();
    igloo.lofi_add_time(reg, lofi, block, std::u64::max_value!(), clock);
    abort
}

#[test, expected_failure(abort_code = igloo::ELofiLimit)]
fun an_owner_can_turn_the_ai_off() {
    let mut w = world::new_with(rules::new(HOUR, 2, 300, 10 * MINUTE, 0, HOUR));
    w.burn_fingers();
    let block = w.freeze_it(100);
    let (igloo, reg, _, lofi, clock, _) = w.parts();
    igloo.lofi_add_time(reg, lofi, block, 1, clock);
    abort
}

#[test, expected_failure(abort_code = igloo::EAlreadyThawed)]
fun lofi_cannot_refreeze_a_thawed_block() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    w.wait(10 * MINUTE);
    let (igloo, reg, _, lofi, clock, _) = w.parts();
    igloo.lofi_add_time(reg, lofi, block, MINUTE, clock);
    abort
}

#[test, expected_failure(abort_code = igloo::EWrongLofi)]
fun a_rotated_lofi_key_stops_working() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    let (igloo, reg, admin, lofi, clock, ctx) = w.parts();
    let _new = admin.rotate_lofi_cap(reg, ctx);
    igloo.lofi_add_time(reg, lofi, block, MINUTE, clock);
    abort
}

// === Adapters and pools ===

#[test, expected_failure(abort_code = igloo::EUnknownAdapter)]
fun a_rogue_adapter_cannot_start_a_buy() {
    let mut w = world::new();
    let (igloo, reg, _, _, clock, ctx) = w.parts();
    let access = igloo.as_owner(ctx);
    let (_paid, _ticket) = igloo.begin_buy<_, MEME, _>(
        world::rogue(), reg, &access, world::pool(), 100, 1, clock,
    );
    abort
}

#[test, expected_failure(abort_code = igloo::EWrongTicket)]
fun a_rogue_adapter_cannot_settle_someone_elses_buy() {
    let mut w = world::new();
    let (igloo, reg, _, _, clock, ctx) = w.parts();
    let access = igloo.as_owner(ctx);
    let (paid, ticket) = igloo.begin_buy<_, MEME, _>(
        world::dex(), reg, &access, world::pool(), 100, 1, clock,
    );
    destroy(paid);
    igloo.settle_buy(
        world::rogue(), ticket, balance::create_for_testing(1), balance::zero(), clock,
    );
    abort
}

#[test, expected_failure(abort_code = igloo::EPoolNotOpen)]
fun an_unknown_pool_is_closed() {
    let mut w = world::new();
    w.buy_at(world::shady(), 100, 1, 1, 0);
    abort
}

#[test, expected_failure(abort_code = igloo::EPoolNotOpen)]
fun an_unknown_pool_is_closed_for_sells_too() {
    let mut w = world::new();
    w.buy(100, 1_000);
    w.sell_at(world::shady(), 1_000, 1, 1, 0);
    abort
}

#[test, expected_failure(abort_code = igloo::EPoolNotOpen)]
fun your_own_pool_waits_for_the_delay() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.add_pool(world::shady(), clock, ctx);
    w.wait(HOUR - 1);
    w.buy_at(world::shady(), 100, 1, 1, 0);
    abort
}

#[test]
fun your_own_pool_opens_after_the_delay() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.add_pool(world::shady(), clock, ctx);
    w.wait(HOUR);
    w.buy_at(world::shady(), 100, 50, 1, 0);
    w.sell_at(world::shady(), 50, 100, 1, 0);
    w.end();
}

#[test]
fun you_can_still_sell_into_a_delisted_pool() {
    let mut w = world::new();
    w.buy(100, 1_000);
    let (_, reg, admin, _, _, _) = w.parts();
    admin.delist_pool(reg, world::pool());
    w.sell(1_000, 100);
    assert_eq!(w.igloo().held<_, QUOTE>(), 1_000);
    w.end();
}

#[test, expected_failure(abort_code = igloo::EPoolNotOpen)]
fun you_cannot_buy_from_a_delisted_pool() {
    let mut w = world::new();
    let (_, reg, admin, _, _, _) = w.parts();
    admin.delist_pool(reg, world::pool());
    w.buy(100, 1_000);
    abort
}

// === Leaving ===

#[test]
fun an_exit_pays_out_after_the_delay() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let exit = igloo.request_exit<_, QUOTE>(400, clock, ctx);
    assert_eq!(w.igloo().held<_, QUOTE>(), 600);
    w.wait(HOUR);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let coin = igloo.claim_exit<_, QUOTE>(exit, clock, ctx);
    assert_eq!(coin.burn_for_testing(), 400);
    w.end();
}

#[test, expected_failure(abort_code = igloo::ETooEarly)]
fun an_exit_cannot_be_rushed() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let exit = igloo.request_exit<_, QUOTE>(400, clock, ctx);
    w.wait(HOUR - 1);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let _coin = igloo.claim_exit<_, QUOTE>(exit, clock, ctx);
    abort
}

#[test]
fun no_admin_action_can_stop_you_from_leaving() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(500);
    let (_, reg, admin, _, _, _) = w.parts();
    admin.remove_adapter<world::Dex>(reg);
    admin.delist_pool(reg, world::pool());
    admin.set_deposit_cap<QUOTE>(reg, 0);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.cancel_buy(block, ctx);
    let exit = igloo.request_exit<_, QUOTE>(980, clock, ctx);
    w.wait(HOUR);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    assert_eq!(igloo.claim_exit<_, QUOTE>(exit, clock, ctx).burn_for_testing(), 980);
    w.end();
}

#[test]
fun the_backup_address_can_take_funds_out() {
    let mut w = world::new();
    w.as_user(world::helper());
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let exit = igloo.request_exit<_, QUOTE>(1_000, clock, ctx);
    w.wait(HOUR);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    assert_eq!(igloo.claim_exit<_, QUOTE>(exit, clock, ctx).burn_for_testing(), 1_000);
    w.end();
}

#[test, expected_failure(abort_code = igloo::ENotAllowed)]
fun a_removed_backup_loses_its_exit() {
    let mut w = world::new();
    w.as_user(world::helper());
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let exit = igloo.request_exit<_, QUOTE>(1_000, clock, ctx);
    w.as_user(world::owner());
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.remove_backup(ctx);
    w.wait(HOUR);
    w.as_user(world::helper());
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let _coin = igloo.claim_exit<_, QUOTE>(exit, clock, ctx);
    abort
}

#[test]
fun the_owner_can_turn_back_a_backup_exit() {
    let mut w = world::new();
    w.as_user(world::helper());
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let exit = igloo.request_exit<_, QUOTE>(1_000, clock, ctx);
    w.as_user(world::owner());
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.cancel_exit<_, QUOTE>(exit, ctx);
    assert_eq!(w.igloo().held<_, QUOTE>(), 1_000);
    w.end();
}

#[test, expected_failure(abort_code = igloo::ENotAllowed)]
fun a_thief_cannot_request_an_exit() {
    let mut w = world::new();
    w.as_user(world::thief());
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.request_exit<_, QUOTE>(1, clock, ctx);
    abort
}

#[test, expected_failure(abort_code = igloo::ENotAllowed)]
fun the_owner_cannot_claim_the_backups_exit_as_their_own() {
    let mut w = world::new();
    w.as_user(world::helper());
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let exit = igloo.request_exit<_, QUOTE>(1_000, clock, ctx);
    w.wait(HOUR);
    w.as_user(world::owner());
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let _coin = igloo.claim_exit<_, QUOTE>(exit, clock, ctx);
    abort
}

#[test, expected_failure(abort_code = igloo::ENoSuchExit)]
fun an_exit_cannot_be_claimed_as_another_coin() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let exit = igloo.request_exit<_, QUOTE>(400, clock, ctx);
    w.wait(HOUR);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let _coin = igloo.claim_exit<_, MEME>(exit, clock, ctx);
    abort
}

#[test]
fun a_round_trip_through_an_exit_does_not_hide_a_loss() {
    let mut w = world::new();
    w.buy(100, 1_000);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let exit = igloo.request_exit<_, MEME>(1_000, clock, ctx);
    igloo.cancel_exit<_, MEME>(exit, ctx);
    w.sell(1_000, 80);
    assert_eq!(w.check(100), 1);
    w.end();
}

#[test]
fun coins_that_leave_take_their_cost_along() {
    let mut w = world::new();
    w.buy(100, 1_000);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let exit = igloo.request_exit<_, MEME>(750, clock, ctx);
    w.wait(HOUR);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    destroy(igloo.claim_exit<_, MEME>(exit, clock, ctx));
    let (tracked, cost) = w.igloo().position<_, MEME>();
    assert_eq!(tracked, 250);
    assert_eq!(cost, 25);
    w.end();
}

// === Deposits ===

#[test, expected_failure(abort_code = igloo::EOverDepositCap)]
fun the_beta_limit_holds() {
    let mut w = world::new();
    let (igloo, reg, _, _, _, ctx) = w.parts();
    igloo.deposit(reg, coin::mint_for_testing<QUOTE>(4_001, ctx));
    abort
}

#[test, expected_failure(abort_code = notyeti::registry::ENoDepositCap)]
fun an_unlisted_coin_cannot_be_deposited() {
    let mut w = world::new();
    let (igloo, reg, _, _, _, ctx) = w.parts();
    igloo.deposit(reg, coin::mint_for_testing<OTHER>(1, ctx));
    abort
}

// === Changing the rules ===

#[test]
fun stricter_rules_apply_at_once() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.set_rules(rules::new(HOUR, 1, 300, 10 * MINUTE, 30 * MINUTE, HOUR), clock, ctx);
    w.buy(10, 100);
    assert_eq!(w.check(10), 2);
    w.end();
}

#[test]
fun looser_rules_wait_for_the_delay() {
    let mut w = world::new();
    let loose = rules::new(0, 10, 10_000, MINUTE, 0, 0);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.set_rules(loose, clock, ctx);
    assert_eq!(w.igloo().current_rules().calm_buys(), 2);
    w.wait(HOUR);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.apply_rules(clock, ctx);
    assert_eq!(w.igloo().current_rules().calm_buys(), 10);
    w.end();
}

#[test, expected_failure(abort_code = igloo::ETooEarly)]
fun looser_rules_cannot_be_rushed() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.set_rules(rules::new(0, 10, 10_000, MINUTE, 0, 0), clock, ctx);
    igloo.apply_rules(clock, ctx);
    abort
}

#[test, expected_failure(abort_code = igloo::ELapsed)]
fun looser_rules_cannot_be_kept_in_a_drawer() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.set_rules(rules::new(0, 10, 10_000, MINUTE, 0, 0), clock, ctx);
    w.wait(HOUR + DAY);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.apply_rules(clock, ctx);
    abort
}

#[test, expected_failure(abort_code = igloo::ENothingPending)]
fun tightening_drops_a_queued_loosening() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.set_rules(rules::new(0, 10, 10_000, MINUTE, 0, 0), clock, ctx);
    igloo.set_rules(rules::new(HOUR, 1, 300, 10 * MINUTE, 30 * MINUTE, HOUR), clock, ctx);
    w.wait(HOUR);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.apply_rules(clock, ctx);
    abort
}

#[test, expected_failure(abort_code = igloo::ETooEarly)]
fun a_new_backup_waits_for_the_delay() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.set_backup(world::thief(), clock, ctx);
    igloo.apply_backup(clock, ctx);
    abort
}

// === Trading bots ===

#[test]
fun an_agent_trades_within_its_budget() {
    let mut w = world::new();
    let (igloo, reg, _, _, clock, ctx) = w.parts();
    let cap = igloo.issue_trade_cap(150, ctx);
    let access = igloo.as_agent(&cap);
    let (paid, ticket) = igloo.begin_buy<_, MEME, _>(
        world::dex(), reg, &access, world::pool(), 100, 1, clock,
    );
    destroy(paid);
    igloo.settle_buy(
        world::dex(), ticket, balance::create_for_testing(500), balance::create_for_testing(20), clock,
    );
    assert_eq!(igloo.budget_left(object::id(&cap)), 70);
    destroy(cap);
    w.end();
}

#[test, expected_failure(abort_code = igloo::EOverBudget)]
fun an_agent_cannot_overspend() {
    let mut w = world::new();
    let (igloo, reg, _, _, clock, ctx) = w.parts();
    let cap = igloo.issue_trade_cap(99, ctx);
    let access = igloo.as_agent(&cap);
    let (_paid, _ticket) = igloo.begin_buy<_, MEME, _>(
        world::dex(), reg, &access, world::pool(), 100, 1, clock,
    );
    abort
}

#[test, expected_failure(abort_code = igloo::EHotTrade)]
fun an_agent_follows_the_same_rules() {
    let mut w = world::new();
    w.burn_fingers();
    let (igloo, reg, _, _, clock, ctx) = w.parts();
    let cap = igloo.issue_trade_cap(500, ctx);
    let access = igloo.as_agent(&cap);
    let (_paid, _ticket) = igloo.begin_buy<_, MEME, _>(
        world::dex(), reg, &access, world::pool(), 100, 1, clock,
    );
    abort
}

#[test, expected_failure(abort_code = igloo::ERevoked)]
fun a_revoked_agent_is_locked_out() {
    let mut w = world::new();
    let (igloo, _, _, _, _, ctx) = w.parts();
    let cap = igloo.issue_trade_cap(500, ctx);
    igloo.revoke_trade_cap(object::id(&cap), ctx);
    let _access = igloo.as_agent(&cap);
    abort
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

#[test, expected_failure(abort_code = igloo::EWrongIgloo)]
fun a_permission_only_fits_its_own_igloo() {
    let mut w = world::new();
    w.as_user(world::thief());
    let (igloo, reg, _, _, clock, ctx) = w.parts();
    let other = igloo::open<QUOTE>(reg, rules::default(), option::none(), ctx);
    let access = other.as_owner(ctx);
    other.share();
    let (_paid, _ticket) = igloo.begin_buy<_, MEME, _>(
        world::dex(), reg, &access, world::pool(), 100, 1, clock,
    );
    abort
}

// === One igloo per person and coin ===

#[test]
fun an_igloo_lives_at_the_address_its_owner_implies() {
    let mut w = world::new();
    let (igloo, reg, _, _, _, _) = w.parts();
    assert_eq!(object::id_address(igloo), igloo::address_of<QUOTE>(reg, world::owner()));
    assert!(igloo::address_of<QUOTE>(reg, world::owner()) != igloo::address_of<MEME>(reg, world::owner()));
    assert!(igloo::address_of<QUOTE>(reg, world::owner()) != igloo::address_of<QUOTE>(reg, world::thief()));
    w.end();
}

#[test, expected_failure(abort_code = igloo::EAlreadyOpen)]
fun nobody_gets_a_second_igloo_with_softer_rules() {
    let mut w = world::new();
    let (_, reg, _, _, _, ctx) = w.parts();
    igloo::open<QUOTE>(reg, rules::default(), option::none(), ctx).share();
    abort
}
