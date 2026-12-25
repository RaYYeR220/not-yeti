/// A tiny world for tests: one owner, one igloo with 1,000 of the quote coin,
/// and a pretend DEX that pays out whatever the test says.
#[test_only, allow(deprecated_usage)]
module notyeti::world;

use notyeti::igloo::{Self, Igloo, TradeCap};
use notyeti::registry::{Self, Registry, AdminCap, LofiCap};
use notyeti::rules::{Self, Rules};
use sui::balance;
use sui::clock::{Self, Clock};
use sui::coin;
use sui::test_scenario::{Self as ts, Scenario};

public struct QUOTE has drop {}
public struct MEME has drop {}
public struct OTHER has drop {}
public struct Dex has drop {}
public struct Rogue has drop {}

public struct World {
    sc: Scenario,
    clock: Clock,
    reg: Registry,
    admin: AdminCap,
    lofi: LofiCap,
    igloo: Igloo<QUOTE>,
}

public fun owner(): address { @0xA }
public fun helper(): address { @0xB }
public fun thief(): address { @0xC }
public fun pool(): ID { object::id_from_address(@0x9001) }
public fun shady(): ID { object::id_from_address(@0xBAD) }

public fun new(): World { new_with(rules::default()) }

public fun new_with(r: Rules): World {
    let mut sc = ts::begin(owner());
    registry::init_for_testing(sc.ctx());
    sc.next_tx(owner());
    let mut reg = sc.take_shared<Registry>();
    let admin = sc.take_from_sender<AdminCap>();
    let lofi = sc.take_from_sender<LofiCap>();
    admin.add_adapter<Dex>(&mut reg);
    admin.list_pool(&mut reg, pool());
    admin.allow_quote<QUOTE>(&mut reg);
    admin.set_deposit_cap<QUOTE>(&mut reg, 5_000);
    admin.set_deposit_cap<MEME>(&mut reg, 5_000);
    let mut clock = clock::create_for_testing(sc.ctx());
    clock.set_for_testing(1_000_000_000);
    let mut igloo = igloo::open<QUOTE>(&mut reg, r, option::some(helper()), sc.ctx());
    let coin = coin::mint_for_testing<QUOTE>(1_000, sc.ctx());
    igloo.deposit(&reg, coin);
    igloo.share();
    sc.next_tx(owner());
    let igloo = sc.take_shared<Igloo<QUOTE>>();
    World { sc, clock, reg, admin, lofi, igloo }
}

public fun end(w: World) {
    let World { sc, clock, reg, admin, lofi, igloo } = w;
    clock.destroy_for_testing();
    ts::return_shared(reg);
    transfer::public_transfer(admin, @0xA);
    transfer::public_transfer(lofi, @0xA);
    ts::return_shared(igloo);
    sc.end();
}

public fun as_user(w: &mut World, who: address) { w.sc.next_tx(who); }
/// Moves this world's clock by exactly `ms`. The framework's own increment also
/// counts the tick it adds between transactions.
public fun wait(w: &mut World, ms: u64) {
    let to = w.clock.timestamp_ms() + ms;
    w.clock.set_for_testing(to);
}
public fun now(w: &World): u64 { w.clock.timestamp_ms() }

/// Splits the world into the pieces a call needs.
public fun parts(w: &mut World): (&mut Igloo<QUOTE>, &mut Registry, &AdminCap, &LofiCap, &Clock, &mut TxContext) {
    (&mut w.igloo, &mut w.reg, &w.admin, &w.lofi, &w.clock, w.sc.ctx())
}
public fun igloo(w: &World): &Igloo<QUOTE> { &w.igloo }

public fun buy(w: &mut World, amount: u64, out: u64) { buy_at(w, pool(), amount, out, 1, 0) }

public fun buy_at(w: &mut World, pool: ID, amount: u64, out: u64, min_out: u64, refund: u64) {
    let order = w.igloo.buy_order<_, MEME>(w.igloo.as_owner(w.sc.ctx()), pool, amount, min_out);
    let (paid, ticket) = w.igloo.begin_buy(Dex {}, &w.reg, order, pool, &w.clock);
    paid.destroy_for_testing();
    w.igloo.settle_buy(
        Dex {}, ticket, balance::create_for_testing(out), balance::create_for_testing(refund), &w.clock,
    );
}

public fun sell(w: &mut World, amount: u64, out: u64) { sell_at(w, pool(), amount, out, 1, 0) }

public fun sell_at(w: &mut World, pool: ID, amount: u64, out: u64, min_out: u64, refund: u64) {
    let order = w.igloo.sell_order<_, MEME>(w.igloo.as_owner(w.sc.ctx()), pool, amount, min_out);
    let (paid, ticket) = w.igloo.begin_sell(Dex {}, &w.reg, order, pool, &w.clock);
    paid.destroy_for_testing();
    w.igloo.settle_sell(
        Dex {}, ticket, balance::create_for_testing(out), balance::create_for_testing(refund), &w.clock,
    );
}

public fun freeze_it(w: &mut World, amount: u64): ID {
    let access = w.igloo.as_owner(w.sc.ctx());
    w.igloo.freeze_buy<_, MEME>(&w.reg, access, pool(), amount, &w.clock, w.sc.ctx())
}

public fun confirm(w: &mut World, block: ID, out: u64, min_out: u64) {
    let order = w.igloo.thaw_order<_, MEME>(block, min_out, w.sc.ctx());
    let (paid, ticket) = w.igloo.begin_buy(Dex {}, &w.reg, order, pool(), &w.clock);
    paid.destroy_for_testing();
    w.igloo.settle_buy(
        Dex {}, ticket, balance::create_for_testing(out), balance::zero(), &w.clock,
    );
}

/// A bot with its own key, trading in this igloo.
public fun hire(w: &mut World, budget: u64): TradeCap { w.igloo.issue_trade_cap(budget, w.sc.ctx()) }

public fun agent_buy(w: &mut World, cap: &TradeCap, amount: u64, out: u64, refund: u64) {
    let order = w.igloo.buy_order<_, MEME>(w.igloo.as_agent(cap), pool(), amount, 1);
    let (paid, ticket) = w.igloo.begin_buy(Dex {}, &w.reg, order, pool(), &w.clock);
    paid.destroy_for_testing();
    w.igloo.settle_buy(
        Dex {}, ticket, balance::create_for_testing(out), balance::create_for_testing(refund), &w.clock,
    );
}

public fun agent_sell(w: &mut World, cap: &TradeCap, amount: u64, out: u64, refund: u64) {
    let order = w.igloo.sell_order<_, MEME>(w.igloo.as_agent(cap), pool(), amount, 1);
    let (paid, ticket) = w.igloo.begin_sell(Dex {}, &w.reg, order, pool(), &w.clock);
    paid.destroy_for_testing();
    w.igloo.settle_sell(
        Dex {}, ticket, balance::create_for_testing(out), balance::create_for_testing(refund), &w.clock,
    );
}

public fun agent_freeze(w: &mut World, cap: &TradeCap, amount: u64): ID {
    let access = w.igloo.as_agent(cap);
    w.igloo.freeze_buy<_, MEME>(&w.reg, access, pool(), amount, &w.clock, w.sc.ctx())
}

public fun check(w: &World, amount: u64): u8 { w.igloo.check<_, MEME>(amount, &w.clock) }

/// Buy, sell lower, and the next buy of the same coin is hot.
public fun burn_fingers(w: &mut World) { w.buy(100, 1_000); w.sell(1_000, 80); }

public fun dex(): Dex { Dex {} }
public fun rogue(): Rogue { Rogue {} }
