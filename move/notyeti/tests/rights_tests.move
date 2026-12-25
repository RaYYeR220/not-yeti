/// Who may do what: the owner, the backup address, and everyone else.
#[test_only, allow(deprecated_usage, dead_code)]
module notyeti::rights_tests;

use notyeti::chill;
use notyeti::igloo::{Self, Igloo};
use notyeti::registry;
use notyeti::rules;
use notyeti::world::{Self, QUOTE, MEME};
use std::unit_test::{assert_eq, destroy};
use sui::clock::Clock;

const HOUR: u64 = 3_600_000;
const DAY: u64 = 86_400_000;

// === A stranger can't act as the owner ===

macro fun by_thief($f: |&mut Igloo<QUOTE>, &Clock, &mut TxContext|) {
    let mut w = world::new();
    w.as_user(world::thief());
    let (igloo, _, _, _, clock, ctx) = w.parts();
    $f(igloo, clock, ctx);
    abort 0
}
#[test, expected_failure(abort_code = igloo::ENotOwner)]
fun a_thief_cannot_trade() { by_thief!(|igloo, _, ctx| { igloo.as_owner(ctx); }) }
#[test, expected_failure(abort_code = igloo::ENotOwner)]
fun a_thief_cannot_hire_a_bot() { by_thief!(|igloo, _, ctx| destroy(igloo.issue_trade_cap(1, ctx))) }
#[test, expected_failure(abort_code = igloo::ENotOwner)]
fun a_thief_cannot_set_rules() { by_thief!(|igloo, clock, ctx| igloo.set_rules(rules::default(), clock, ctx)) }
#[test, expected_failure(abort_code = igloo::ENotOwner)]
fun a_thief_cannot_apply_rules() { by_thief!(|igloo, clock, ctx| igloo.apply_rules(clock, ctx)) }
#[test, expected_failure(abort_code = igloo::ENotOwner)]
fun a_thief_cannot_set_a_backup() { by_thief!(|igloo, clock, ctx| igloo.set_backup(@0xC, clock, ctx)) }
#[test, expected_failure(abort_code = igloo::ENotOwner)]
fun a_thief_cannot_apply_a_backup() { by_thief!(|igloo, clock, ctx| igloo.apply_backup(clock, ctx)) }
#[test, expected_failure(abort_code = igloo::ENotOwner)]
fun a_thief_cannot_remove_the_backup() { by_thief!(|igloo, _, ctx| igloo.remove_backup(ctx)) }
#[test, expected_failure(abort_code = igloo::ENotOwner)]
fun a_thief_cannot_add_a_pool() { by_thief!(|igloo, clock, ctx| igloo.add_pool(world::shady(), clock, ctx)) }

#[test, expected_failure(abort_code = igloo::ENotOwner)]
fun a_thief_cannot_remove_a_pool() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.add_pool(world::shady(), clock, ctx);
    w.as_user(world::thief());
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.remove_pool(world::shady(), ctx);
    abort 0
}

#[test, expected_failure(abort_code = igloo::ENotAllowed)]
fun a_thief_cannot_revoke_a_bot() {
    let mut w = world::new();
    let cap = w.hire(1);
    w.as_user(world::thief());
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.revoke_trade_cap(object::id(&cap), ctx);
    abort 0
}

#[test, expected_failure(abort_code = igloo::ENotAllowed)]
fun a_thief_cannot_call_off_an_exit() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let exit = igloo.request_exit<_, QUOTE>(1, clock, ctx);
    w.as_user(world::thief());
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.cancel_exit<_, QUOTE>(exit, ctx);
    abort 0
}

// === The owner's key is lost: the backup address still reaches every coin ===

#[test]
fun the_backup_gets_money_out_of_ice() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(980);
    w.as_user(world::helper());
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.cancel_buy(block, ctx);
    let exit = igloo.request_exit<_, QUOTE>(980, clock, ctx);
    w.wait(HOUR);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    assert_eq!(igloo.claim_exit<_, QUOTE>(exit, clock, ctx).burn_for_testing(), 980);
    w.end();
}

#[test]
fun the_backup_gets_money_out_of_an_abandoned_exit() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    let abandoned = igloo.request_exit<_, QUOTE>(1_000, clock, ctx);
    w.as_user(world::helper());
    w.wait(100 * DAY);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.cancel_exit<_, QUOTE>(abandoned, ctx);
    let mine = igloo.request_exit<_, QUOTE>(1_000, clock, ctx);
    w.wait(HOUR);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    assert_eq!(igloo.claim_exit<_, QUOTE>(mine, clock, ctx).burn_for_testing(), 1_000);
    w.end();
}

#[test, expected_failure(abort_code = igloo::ENotOwner)]
fun the_backup_cannot_trade() {
    let mut w = world::new();
    w.as_user(world::helper());
    w.buy(1, 1);
    abort 0
}

// === Changing the backup address ===

#[test]
fun a_new_backup_starts_after_the_delay() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.set_backup(@0xD, clock, ctx);
    w.wait(HOUR);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.apply_backup(clock, ctx);
    assert_eq!(w.igloo().backup(), option::some(@0xD));
    w.end();
}

#[test, expected_failure(abort_code = igloo::ENothingPending)]
fun removing_the_backup_drops_a_queued_one() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.set_backup(@0xD, clock, ctx);
    igloo.remove_backup(ctx);
    w.wait(HOUR);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.apply_backup(clock, ctx);
    abort 0
}

// === Own pools ===

#[test, expected_failure(abort_code = igloo::EPoolNotOpen)]
fun a_removed_pool_closes() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.add_pool(world::shady(), clock, ctx);
    w.wait(HOUR);
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.remove_pool(world::shady(), ctx);
    w.buy_at(world::shady(), 1, 1, 1, 0);
    abort 0
}

#[test]
fun adding_an_open_pool_again_changes_nothing() {
    let mut w = world::new();
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.add_pool(world::shady(), clock, ctx);
    w.wait(HOUR);
    w.buy_at(world::shady(), 100, 50, 1, 0);
    let (igloo, _, _, _, clock, ctx) = w.parts();
    igloo.add_pool(world::shady(), clock, ctx);
    w.sell_at(world::shady(), 50, 100, 1, 0);
    w.end();
}

// === Ice ===

#[test]
fun eight_blocks_fit() {
    let mut w = world::new();
    w.burn_fingers();
    8u64.do!(|_| { w.freeze_it(10); });
    assert_eq!(w.igloo().ice_count(), 8);
    w.end();
}

#[test, expected_failure(abort_code = igloo::EPoolNotOpen)]
fun freezing_needs_an_open_pool() {
    let mut w = world::new();
    w.burn_fingers();
    let (igloo, reg, _, _, clock, ctx) = w.parts();
    let access = igloo.as_owner(ctx);
    igloo.freeze_buy<_, MEME>(reg, access, world::shady(), 10, clock, ctx);
    abort 0
}

#[test, expected_failure(abort_code = igloo::EPoolNotOpen)]
fun a_delisted_pool_cannot_thaw() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    w.wait(HOUR / 6);
    let (_, reg, admin, _, _, _) = w.parts();
    admin.delist_pool(reg, world::pool());
    w.confirm(block, 1, 1);
    abort 0
}

#[test, expected_failure(abort_code = igloo::ENoSuchBlock)]
fun an_unknown_block_cannot_be_cancelled() {
    let mut w = world::new();
    let (igloo, _, _, _, _, ctx) = w.parts();
    igloo.cancel_buy(world::pool(), ctx);
    abort 0
}

#[test, expected_failure(abort_code = igloo::EAlreadyThawed)]
fun chill_after_the_thaw_is_pointless() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    w.wait(HOUR / 6);
    let (igloo, _, _, _, clock, _) = w.parts();
    let proof = chill::proof_for_testing(world::owner(), option::some(block), clock.timestamp_ms());
    igloo.apply_chill(block, proof, clock);
    abort 0
}

/// A block's id can be worked out before the freeze, so the start time counts.
#[test, expected_failure(abort_code = igloo::EWrongProof)]
fun a_game_from_before_the_freeze_does_not_count() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    let (igloo, _, _, _, clock, _) = w.parts();
    let proof = chill::proof_for_testing(
        world::owner(), option::some(block), clock.timestamp_ms() - 1,
    );
    igloo.apply_chill(block, proof, clock);
    abort 0
}

#[test, expected_failure(abort_code = igloo::ELofiLimit)]
fun lofi_cannot_add_nothing() {
    let mut w = world::new();
    w.burn_fingers();
    let block = w.freeze_it(100);
    let (igloo, reg, _, lofi, clock, _) = w.parts();
    igloo.lofi_add_time(reg, lofi, block, 0, clock);
    abort 0
}

#[test, expected_failure(abort_code = igloo::ENoSuchBlock)]
fun an_unknown_block_cannot_be_confirmed() {
    let mut w = world::new();
    w.confirm(world::pool(), 1, 1);
    abort 0
}

#[test, expected_failure(abort_code = igloo::ENoSuchBlock)]
fun lofi_cannot_add_time_to_an_unknown_block() {
    let mut w = world::new();
    let (igloo, reg, _, lofi, clock, _) = w.parts();
    igloo.lofi_add_time(reg, lofi, world::pool(), 1, clock);
    abort 0
}

#[test, expected_failure(abort_code = registry::EUnknownPool)]
fun an_unlisted_pool_cannot_be_delisted() {
    let mut w = world::new();
    let (_, reg, admin, _, _, _) = w.parts();
    registry::delist_pool(admin, reg, world::shady());
    abort 0
}
