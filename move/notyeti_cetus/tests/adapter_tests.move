/// The adapter against a stand-in for Cetus. Run with `sui move test -e mock`.
#[test_only, allow(deprecated_usage, unused_mut_ref)]
module notyeti_cetus::adapter_tests;

use cetus::config::{Self, GlobalConfig};
use cetus::pool::{Self, Pool};
use notyeti::igloo::{Self, Igloo};
use notyeti::registry::{Self, Registry, AdminCap};
use notyeti::rules;
use notyeti_cetus::cetus_adapter::{Self as dex, Cetus};
use std::unit_test::{assert_eq, destroy};
use sui::balance;
use sui::clock::{Self, Clock};
use sui::coin;
use sui::test_scenario::{Self as ts, Scenario};

public struct QUOTE has drop {}
public struct MEME has drop {}

const PLAYER: address = @0xA;
const START: u64 = 1_000_000;
const POOL_QUOTE: u64 = 10_000_000;
const POOL_MEME: u64 = 50_000_000;
const NO_LIMIT: u64 = 1_000_000_000;

public struct World {
    sc: Scenario,
    clock: Clock,
    reg: Registry,
    admin: AdminCap,
    igloo: Igloo<QUOTE>,
    config: GlobalConfig,
}

fun new(): World {
    let mut sc = ts::begin(PLAYER);
    registry::init_for_testing(sc.ctx());
    sc.next_tx(PLAYER);
    let mut reg = sc.take_shared<Registry>();
    let admin = sc.take_from_sender<AdminCap>();
    admin.add_adapter<Cetus>(&mut reg);
    admin.allow_quote<QUOTE>(&mut reg);
    admin.set_deposit_cap<QUOTE>(&mut reg, START);
    let mut clock = clock::create_for_testing(sc.ctx());
    clock.set_for_testing(1_000_000_000);
    let config = config::new(sc.ctx());
    let mut igloo = igloo::open<QUOTE>(&mut reg, rules::default(), option::none(), sc.ctx());
    igloo.deposit(&reg, coin::mint_for_testing<QUOTE>(START, sc.ctx()));
    igloo.share();
    sc.next_tx(PLAYER);
    let igloo = sc.take_shared<Igloo<QUOTE>>();
    World { sc, clock, reg, admin, igloo, config }
}

fun end(w: World) {
    let World { sc, clock, reg, admin, igloo, config } = w;
    clock.destroy_for_testing();
    ts::return_shared(reg);
    ts::return_shared(igloo);
    destroy(admin);
    config.burn();
    sc.end();
}

/// The memecoin is the pool's coin A.
fun pool_a(w: &mut World, takes_at_most: u64): Pool<MEME, QUOTE> {
    let pool = pool::new(
        balance::create_for_testing(POOL_MEME), balance::create_for_testing(POOL_QUOTE),
        takes_at_most, w.sc.ctx(),
    );
    w.admin.list_pool(&mut w.reg, object::id(&pool));
    pool
}

/// The memecoin is the pool's coin B.
fun pool_b(w: &mut World, takes_at_most: u64): Pool<QUOTE, MEME> {
    let pool = pool::new(
        balance::create_for_testing(POOL_QUOTE), balance::create_for_testing(POOL_MEME),
        takes_at_most, w.sc.ctx(),
    );
    w.admin.list_pool(&mut w.reg, object::id(&pool));
    pool
}

/// Coins only ever move between the igloo and the pool.
fun nothing_is_missing(w: &World, pool_quote: u64, pool_meme: u64) {
    assert_eq!(w.igloo.held<_, QUOTE>() + pool_quote, POOL_QUOTE + START);
    assert_eq!(w.igloo.held<_, MEME>() + pool_meme, POOL_MEME);
}

fun buy_a(w: &mut World, pool: &mut Pool<MEME, QUOTE>, amount: u64) {
    let order = w.igloo.buy_order(w.igloo.as_owner(w.sc.ctx()), object::id(pool), amount, 1);
    dex::buy_a(&mut w.igloo, &w.reg, order, &w.config, pool, &w.clock);
}
fun sell_a(w: &mut World, pool: &mut Pool<MEME, QUOTE>, amount: u64) {
    let order = w.igloo.sell_order(w.igloo.as_owner(w.sc.ctx()), object::id(pool), amount, 1);
    dex::sell_a(&mut w.igloo, &w.reg, order, &w.config, pool, &w.clock);
}
fun thaw_a(w: &mut World, pool: &mut Pool<MEME, QUOTE>, block: ID) {
    let order = w.igloo.thaw_order(block, 1, w.sc.ctx());
    dex::buy_a(&mut w.igloo, &w.reg, order, &w.config, pool, &w.clock);
}
fun buy_b(w: &mut World, pool: &mut Pool<QUOTE, MEME>, amount: u64) {
    let order = w.igloo.buy_order(w.igloo.as_owner(w.sc.ctx()), object::id(pool), amount, 1);
    dex::buy_b(&mut w.igloo, &w.reg, order, &w.config, pool, &w.clock);
}
fun sell_b(w: &mut World, pool: &mut Pool<QUOTE, MEME>, amount: u64) {
    let order = w.igloo.sell_order(w.igloo.as_owner(w.sc.ctx()), object::id(pool), amount, 1);
    dex::sell_b(&mut w.igloo, &w.reg, order, &w.config, pool, &w.clock);
}
fun thaw_b(w: &mut World, pool: &mut Pool<QUOTE, MEME>, block: ID) {
    let order = w.igloo.thaw_order(block, 1, w.sc.ctx());
    dex::buy_b(&mut w.igloo, &w.reg, order, &w.config, pool, &w.clock);
}

/// Freezes a buy and waits it out.
fun freeze_and_wait(w: &mut World, pool: ID): ID {
    let access = w.igloo.as_owner(w.sc.ctx());
    let block = w.igloo.freeze_buy<_, MEME>(&w.reg, access, pool, 2_000, &w.clock, w.sc.ctx());
    w.clock.increment_for_testing(600_000);
    block
}

/// Buys, sells at a loss (the fee sees to that), freezes the way back in, thaws.
/// `$left` is how much of coin (quote, meme) the pool holds.
macro fun round_trip<$P>(
    $pool: |&mut World| -> $P,
    $takes_at_most: u64,
    $buy: |&mut World, &mut $P, u64|,
    $sell: |&mut World, &mut $P, u64|,
    $thaw: |&mut World, &mut $P, ID|,
    $left: |&$P| -> (u64, u64),
) {
    let mut w = new();
    let mut pool = $pool(&mut w);
    $buy(&mut w, &mut pool, 1_000);
    let (quote, meme) = $left(&pool);
    w.nothing_is_missing(quote, meme);
    let (tracked, cost) = w.igloo.position<_, MEME>();
    assert_eq!(tracked, w.igloo.held<_, MEME>());
    assert_eq!(cost, 1_000u64.min($takes_at_most));

    $sell(&mut w, &mut pool, tracked);
    let (quote, meme) = $left(&pool);
    w.nothing_is_missing(quote, meme);

    let block = w.freeze_and_wait(object::id(&pool));
    $thaw(&mut w, &mut pool, block);
    let (quote, meme) = $left(&pool);
    w.nothing_is_missing(quote, meme);
    assert_eq!(w.igloo.ice_count(), 0);
    destroy(pool);
    w.end();
}

fun side_a(takes_at_most: u64) {
    round_trip!(
        |w| w.pool_a(takes_at_most), takes_at_most,
        |w, pool, amount| w.buy_a(pool, amount),
        |w, pool, amount| w.sell_a(pool, amount),
        |w, pool, block| w.thaw_a(pool, block),
        |pool| { let (meme, quote) = pool.reserves(); (quote, meme) },
    )
}

fun side_b(takes_at_most: u64) {
    round_trip!(
        |w| w.pool_b(takes_at_most), takes_at_most,
        |w, pool, amount| w.buy_b(pool, amount),
        |w, pool, amount| w.sell_b(pool, amount),
        |w, pool, block| w.thaw_b(pool, block),
        |pool| pool.reserves(),
    )
}

#[test]
fun trades_when_the_memecoin_is_coin_a() { side_a(NO_LIMIT) }
#[test]
fun trades_when_the_memecoin_is_coin_b() { side_b(NO_LIMIT) }
#[test]
fun a_shallow_pool_gives_the_rest_back_a() { side_a(300) }
#[test]
fun a_shallow_pool_gives_the_rest_back_b() { side_b(300) }

/// Buys once, breaks something, and tries to sell.
macro fun after_a_buy($break: |&mut World, &mut Pool<MEME, QUOTE>|) {
    let mut w = new();
    let mut pool = w.pool_a(NO_LIMIT);
    w.buy_a(&mut pool, 1_000);
    $break(&mut w, &mut pool);
    w.sell_a(&mut pool, 100);
    abort
}

#[test, expected_failure(abort_code = igloo::ETooLittleOut)]
fun a_pool_that_pays_nothing_is_refused() { after_a_buy!(|_, pool| pool.give_nothing()) }

/// The limits of the promise that sells never freeze: Cetus itself can stop them.
/// The coins can still leave through an exit.
#[test, expected_failure(abort_code = 11, location = cetus::pool)]
fun a_paused_pool_stops_sells() { after_a_buy!(|_, pool| pool.pause()) }

#[test, expected_failure(abort_code = 10, location = cetus::config)]
fun a_new_cetus_version_stops_sells_until_the_adapter_follows() {
    after_a_buy!(|w, _| w.config.move_to_next_version())
}
