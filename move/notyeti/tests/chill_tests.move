#[test_only, allow(deprecated_usage)]
module notyeti::chill_tests;

use notyeti::chill::{Self, LevelBook, Session};
use notyeti::registry::{Self, AdminCap};
use std::unit_test::assert_eq;
use sui::clock::{Self, Clock};
use sui::random::{Self, Random};
use sui::test_scenario::{Self as ts, Scenario};

use fun chill::add_level as AdminCap.add_level;

const PLAYER: address = @0xA;
const MINUTE: u64 = 60_000;

#[test]
fun slides_to_each_edge() {
    assert_eq!(chill::slide(0, 27, 0), 3);
    assert_eq!(chill::slide(0, 27, 1), 31);
    assert_eq!(chill::slide(0, 27, 2), 59);
    assert_eq!(chill::slide(0, 27, 3), 24);
}

#[test]
fun stops_before_a_wall() {
    assert_eq!(chill::slide(1 << 3, 0, 1), 2);
    assert_eq!(chill::slide(1 << 1, 0, 1), 0);
    assert_eq!(chill::slide(1 << 63, 7, 2), 55);
}

#[test, expected_failure(abort_code = chill::EBadMove)]
fun unknown_direction_aborts() { chill::slide(0, 0, 4); }

#[test]
fun passing_over_the_exit_is_not_enough() {
    let level = chill::level_for_testing(0, 0, 3);
    assert!(!level.solves(&vector[1]));
    assert!(chill::level_for_testing(1 << 4, 0, 3).solves(&vector[1]));
}

#[test]
fun no_moves_and_too_many_moves_fail() {
    let level = chill::level_for_testing(0, 0, 7);
    assert!(!level.solves(&vector[]));
    // Ends on the exit, but takes 65 moves.
    assert!(!level.solves(&vector::tabulate!(65, |i| if (i % 2 == 0) 1 else 3)));
    assert!(level.solves(&vector::tabulate!(63, |i| if (i % 2 == 0) 1 else 3)));
}

fun table(): (Scenario, LevelBook, AdminCap, Random, Clock) {
    let mut sc = ts::begin(@0x0);
    random::create_for_testing(sc.ctx());
    sc.next_tx(@0x0);
    let mut random = sc.take_shared<Random>();
    random.update_randomness_state_for_testing(
        0, x"1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F", sc.ctx(),
    );
    sc.next_tx(PLAYER);
    registry::init_for_testing(sc.ctx());
    chill::init_for_testing(sc.ctx());
    sc.next_tx(PLAYER);
    let mut book = sc.take_shared<LevelBook>();
    let admin = sc.take_from_sender<AdminCap>();
    // Same board each time, so one answer fits every deal.
    5u64.do!(|_| admin.add_level(&mut book, 0, 0, 63, vector[1, 2]));
    let clock = clock::create_for_testing(sc.ctx());
    (sc, book, admin, random, clock)
}

fun clear(sc: Scenario, book: LevelBook, admin: AdminCap, random: Random, clock: Clock) {
    ts::return_shared(book);
    ts::return_shared(random);
    sc.return_to_sender(admin);
    clock.destroy_for_testing();
    sc.end();
}

#[test]
fun a_full_session_gives_a_proof() {
    let (mut sc, book, admin, random, mut clock) = table();
    let block = option::some(object::id_from_address(@0x77));
    chill::start_for_testing(&book, block, &random, &clock, sc.ctx());
    sc.next_tx(PLAYER);
    let session = sc.take_from_sender<Session>();
    let b = session.boards();
    assert_eq!(b.length(), 3);
    assert!(b[0] != b[1] && b[1] != b[2] && b[0] != b[2]);
    clock.set_for_testing(session.started_at() + MINUTE);
    let proof = session.finish(&book, vector[vector[1, 2], vector[2, 1], vector[1, 2]], &clock);
    assert_eq!(proof.player(), PLAYER);
    assert_eq!(proof.block(), block);
    clear(sc, book, admin, random, clock);
}

#[test, expected_failure(abort_code = chill::ETooFast)]
fun rushing_fails() {
    let (mut sc, book, _admin, random, mut clock) = table();
    chill::start_for_testing(&book, option::none(), &random, &clock, sc.ctx());
    sc.next_tx(PLAYER);
    let session = sc.take_from_sender<Session>();
    // Measured from the start itself: the test clock also ticks between transactions.
    clock.set_for_testing(session.started_at() + MINUTE - 1);
    session.finish(&book, vector[vector[1, 2], vector[1, 2], vector[1, 2]], &clock);
    abort
}

#[test, expected_failure(abort_code = chill::ENotSolved)]
fun one_unsolved_board_fails_the_session() {
    let (mut sc, book, _admin, random, mut clock) = table();
    chill::start_for_testing(&book, option::none(), &random, &clock, sc.ctx());
    sc.next_tx(PLAYER);
    let session = sc.take_from_sender<Session>();
    clock.set_for_testing(session.started_at() + MINUTE);
    session.finish(&book, vector[vector[1, 2], vector[1], vector[1, 2]], &clock);
    abort
}

#[test, expected_failure(abort_code = chill::EWrongBoards)]
fun skipping_a_board_fails_the_session() {
    let (mut sc, book, _admin, random, mut clock) = table();
    chill::start_for_testing(&book, option::none(), &random, &clock, sc.ctx());
    sc.next_tx(PLAYER);
    let session = sc.take_from_sender<Session>();
    clock.set_for_testing(session.started_at() + MINUTE);
    session.finish(&book, vector[vector[1, 2], vector[1, 2]], &clock);
    abort
}

#[test, expected_failure(abort_code = chill::EBadLevel)]
fun an_unsolvable_board_cannot_be_stored() {
    let (_sc, mut book, admin, _random, _clock) = table();
    admin.add_level(&mut book, 0, 0, 27, vector[1, 2]);
    abort
}

#[test, expected_failure(abort_code = chill::EBadLevel)]
fun a_board_that_starts_in_a_wall_cannot_be_stored() {
    let (_sc, mut book, admin, _random, _clock) = table();
    admin.add_level(&mut book, 1, 0, 63, vector[1, 2]);
    abort
}

// === Boards the admin can't add ===

fun add(start: u8, exit: u8, moves: vector<u8>) {
    let mut sc = ts::begin(PLAYER);
    registry::init_for_testing(sc.ctx());
    chill::init_for_testing(sc.ctx());
    sc.next_tx(PLAYER);
    let mut book = sc.take_shared<LevelBook>();
    sc.take_from_sender<AdminCap>().add_level(&mut book, 0, start, exit, moves);
    abort
}

#[test, expected_failure(abort_code = chill::EBadLevel)]
fun a_board_cannot_start_outside_itself() { add(64, 63, vector[1]) }

#[test, expected_failure(abort_code = chill::EBadLevel)]
fun a_board_cannot_start_on_its_exit() { add(0, 0, vector[1, 3]) }

/// Three boards that are all different need a book with enough of them.
#[test, expected_failure(abort_code = chill::ENotEnoughLevels)]
fun a_thin_book_cannot_deal() {
    let mut sc = ts::begin(@0x0);
    random::create_for_testing(sc.ctx());
    sc.next_tx(@0x0);
    let mut random = sc.take_shared<Random>();
    random.update_randomness_state_for_testing(
        0, x"1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F", sc.ctx(),
    );
    chill::init_for_testing(sc.ctx());
    sc.next_tx(PLAYER);
    let book = sc.take_shared<LevelBook>();
    let clock = clock::create_for_testing(sc.ctx());
    chill::start_for_testing(&book, option::none(), &random, &clock, sc.ctx());
    abort
}

/// A player gets 64 moves, so a board that needs more could never be won.
#[test, expected_failure(abort_code = chill::EBadLevel)]
fun a_board_cannot_need_too_many_moves() {
    let mut moves = vector::tabulate!(63, |_| 0); // into the wall, going nowhere
    moves.append(vector[1, 2]);
    add(0, 63, moves)
}
