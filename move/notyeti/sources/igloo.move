/// The igloo holds an owner's trading money and enforces the rules the owner
/// set for themselves. Calm buys go straight to a DEX. Hot buys are frozen in an
/// ice block and need a second, fresh confirmation. Sells are never held back.
///
/// Three promises, each covered by tests:
/// 1. Only the owner (or the backup address the owner named) can take funds out.
/// 2. No admin action can stop a cancel or an exit: those functions don't read
///    the registry at all.
/// 3. The minimum output the owner signed is checked here, not by the adapter.
module notyeti::igloo;

use notyeti::chill::ChillProof;
use notyeti::registry::{Registry, LofiCap};
use notyeti::rules::{Self, Rules};
use std::type_name::{Self, TypeName};
use sui::bag::{Self, Bag};
use sui::balance::{Self, Balance};
use sui::clock::Clock;
use sui::coin::{Self, Coin};
use sui::derived_object;
use sui::event;
use sui::object_bag::{Self, ObjectBag};
use sui::object_table::{Self, ObjectTable};
use sui::table::{Self, Table};
use sui::vec_map::{Self, VecMap};

const HOUR_MS: u64 = 3_600_000;
/// How long a thawed buy may still be confirmed.
const CONFIRM_WINDOW_MS: u64 = 3_600_000;
/// How long a loosened setting may be applied once its delay is over.
const APPLY_WINDOW_MS: u64 = 86_400_000;
const MAX_ICE: u64 = 8;

#[error]
const ENotOwner: vector<u8> = b"Only the igloo's owner can do this";
#[error]
const ENotAllowed: vector<u8> = b"Only the owner or the backup address can do this";
#[error]
const EAlreadyOpen: vector<u8> = b"You already have an igloo for this coin";
#[error]
const EWrongIgloo: vector<u8> = b"This permission belongs to another igloo";
#[error]
const ERevoked: vector<u8> = b"This trading permission was revoked";
#[error]
const EOverBudget: vector<u8> = b"This trade is above the agent's budget";
#[error]
const EZeroAmount: vector<u8> = b"The amount must be above zero";
#[error]
const ENotEnough: vector<u8> = b"The igloo doesn't hold that much";
#[error]
const EOverDepositCap: vector<u8> = b"This deposit is above the beta limit";
#[error]
const ESameCoin: vector<u8> = b"Pick two different coins";
#[error]
const EUnknownAdapter: vector<u8> = b"This DEX adapter is not approved";
#[error]
const EPoolNotOpen: vector<u8> = b"This pool is not open for this igloo";
#[error]
const EHotTrade: vector<u8> = b"Not yeti: this buy breaks your own rules, freeze it first";
#[error]
const ECalmTrade: vector<u8> = b"This buy is calm, there is nothing to freeze";
#[error]
const ETooMuchIce: vector<u8> = b"Eight ice blocks at most: cancel one first";
#[error]
const ENoSuchBlock: vector<u8> = b"There is no such ice block in this igloo";
#[error]
const EStillFrozen: vector<u8> = b"Not yeti: this ice block is still frozen";
#[error]
const EAlreadyThawed: vector<u8> = b"This ice block has already thawed";
#[error]
const EMelted: vector<u8> = b"Too late to confirm: cancel it and start again";
#[error]
const EWrongCoin: vector<u8> = b"This ice block is for another coin";
#[error]
const EWrongPool: vector<u8> = b"This ice block is for another pool";
#[error]
const EWrongProof: vector<u8> = b"This Proof of Chill is for another block or player";
#[error]
const EAlreadyChilled: vector<u8> = b"This block was already thawed faster once";
#[error]
const ELofiLimit: vector<u8> = b"Lofi can't add that much time";
#[error]
const EWrongLofi: vector<u8> = b"This is not Lofi's active key";
#[error]
const EWrongTicket: vector<u8> = b"This trade was started elsewhere";
#[error]
const ETooLittleOut: vector<u8> = b"The price moved past your limit";
#[error]
const EBadRefund: vector<u8> = b"The refund is larger than what was sent";
#[error]
const ENothingPending: vector<u8> = b"There is no pending change";
#[error]
const ETooEarly: vector<u8> = b"Not yeti: the delay you chose isn't over";
#[error]
const ELapsed: vector<u8> = b"This change lapsed, ask for it again";
#[error]
const ENoSuchExit: vector<u8> = b"There is no such exit in this igloo";

// === Objects ===

public struct Igloo<phantom Q> has key {
    id: UID,
    owner: address,
    backup: Option<address>,
    rules: Rules,
    pending_rules: Option<Pending<Rules>>,
    pending_backup: Option<Pending<address>>,
    /// Pools the owner added on their own, with the time each one opens.
    own_pools: VecMap<ID, u64>,
    funds: Bag,
    positions: Table<TypeName, Position>,
    /// The latest buys, oldest first.
    buys: vector<BuyMark>,
    ice: ObjectTable<ID, IceBlock<Q>>,
    exits: ObjectBag,
    /// Live trading permissions and the quote budget each has left.
    agents: VecMap<ID, u64>,
    tally: Tally,
}

/// A hot buy, waiting.
public struct IceBlock<phantom Q> has key, store {
    id: UID,
    coin: TypeName,
    pool: ID,
    funds: Balance<Q>,
    flags: u8,
    frozen_at: u64,
    thaw_at: u64,
    lofi_added_ms: u64,
    chilled: bool,
}

/// Funds on their way out. No longer tradable, claimable once ready.
public struct Exit<phantom T> has key, store {
    id: UID,
    by: address,
    funds: Balance<T>,
    ready_at: u64,
}

/// Lets a bot trade within a budget. It can't withdraw, thaw or change rules.
public struct TradeCap has key, store {
    id: UID,
    igloo: ID,
}

public struct Position has store {
    /// Coins bought here, so their cost is known.
    tracked: u64,
    /// What those coins cost, in the quote coin.
    cost: u64,
    last_loss_at: Option<u64>,
}

public struct BuyMark has copy, drop, store { at: u64, size: u64 }

public struct Pending<T: copy + drop + store> has copy, drop, store { value: T, ready_at: u64 }

public struct Tally has copy, drop, store {
    calm_buys: u64,
    frozen: u64,
    cancelled: u64,
    confirmed: u64,
    sells: u64,
}

public struct FundsKey<phantom T> has copy, drop, store {}

/// An igloo's address follows from its owner and quote coin, so anyone can find
/// it without an indexer, and nobody can keep a second, rule-free one beside it.
public struct IglooKey<phantom Q>(address) has copy, drop, store;

// === Values that live inside one transaction ===

public struct Access has drop { igloo: ID, agent: Option<ID> }

/// Must be handed back through `settle_buy`, or the transaction fails.
public struct BuyTicket<phantom Q, phantom X> {
    igloo: ID,
    adapter: TypeName,
    amount: u64,
    min_out: u64,
    agent: Option<ID>,
    /// The ice block this buy came from, if it was frozen.
    block: Option<ID>,
}

public struct SellTicket<phantom Q, phantom X> {
    igloo: ID,
    adapter: TypeName,
    amount: u64,
    min_out: u64,
}

// === Events ===

public struct Opened has copy, drop { igloo: ID, owner: address, quote: TypeName }
public struct Deposited has copy, drop { igloo: ID, coin: TypeName, amount: u64 }
public struct Bought has copy, drop {
    igloo: ID, coin: TypeName, spent: u64, received: u64, block: Option<ID>, by_agent: bool,
}
public struct Sold has copy, drop {
    igloo: ID, coin: TypeName, sold: u64, received: u64, at_a_loss: bool,
}
public struct Frozen has copy, drop {
    igloo: ID, block: ID, coin: TypeName, pool: ID, amount: u64, flags: u8, thaw_at: u64,
}
public struct Hurried has copy, drop { igloo: ID, block: ID, thaw_at: u64 }
public struct LofiAdded has copy, drop { igloo: ID, block: ID, added_ms: u64, thaw_at: u64 }
public struct Cancelled has copy, drop { igloo: ID, block: ID, coin: TypeName, amount: u64 }
public struct ExitRequested has copy, drop {
    igloo: ID, exit: ID, coin: TypeName, amount: u64, by: address, ready_at: u64,
}
public struct ExitClaimed has copy, drop { igloo: ID, exit: ID, by: address }
public struct ExitCancelled has copy, drop { igloo: ID, exit: ID }
public struct RulesChanged has copy, drop { igloo: ID, rules: Rules }
public struct RulesQueued has copy, drop { igloo: ID, rules: Rules, ready_at: u64 }

// === Opening and money in ===

public fun open<Q>(
    reg: &mut Registry,
    rules: Rules,
    backup: Option<address>,
    ctx: &mut TxContext,
): Igloo<Q> {
    // Aborts for a quote coin that has no beta limit yet.
    let _ = reg.deposit_cap<Q>();
    let key = IglooKey<Q>(ctx.sender());
    assert!(!derived_object::exists(reg.uid(), key), EAlreadyOpen);
    let igloo = Igloo<Q> {
        id: derived_object::claim(reg.uid_mut(), key),
        owner: ctx.sender(),
        backup,
        rules,
        pending_rules: option::none(),
        pending_backup: option::none(),
        own_pools: vec_map::empty(),
        funds: bag::new(ctx),
        positions: table::new(ctx),
        buys: vector[],
        ice: object_table::new(ctx),
        exits: object_bag::new(ctx),
        agents: vec_map::empty(),
        tally: Tally { calm_buys: 0, frozen: 0, cancelled: 0, confirmed: 0, sells: 0 },
    };
    event::emit(Opened { igloo: object::id(&igloo), owner: igloo.owner, quote: name<Q>() });
    igloo
}

public fun share<Q>(igloo: Igloo<Q>) { transfer::share_object(igloo) }

/// Coins brought from outside have no known cost, so selling them never counts
/// as a loss.
public fun deposit<Q, T>(igloo: &mut Igloo<Q>, reg: &Registry, coin: Coin<T>) {
    let amount = coin.value();
    assert!(amount > 0, EZeroAmount);
    assert!(
        (igloo.held<Q, T>() as u128) + (amount as u128) <= (reg.deposit_cap<T>() as u128),
        EOverDepositCap,
    );
    igloo.put(coin.into_balance());
    event::emit(Deposited { igloo: object::id(igloo), coin: name<T>(), amount });
}

// === Who is trading ===

public fun as_owner<Q>(igloo: &Igloo<Q>, ctx: &TxContext): Access {
    igloo.assert_owner(ctx);
    Access { igloo: object::id(igloo), agent: option::none() }
}

public fun as_agent<Q>(igloo: &Igloo<Q>, cap: &TradeCap): Access {
    assert!(cap.igloo == object::id(igloo), EWrongIgloo);
    let id = object::id(cap);
    assert!(igloo.agents.contains(&id), ERevoked);
    Access { igloo: cap.igloo, agent: option::some(id) }
}

public fun issue_trade_cap<Q>(igloo: &mut Igloo<Q>, budget: u64, ctx: &mut TxContext): TradeCap {
    igloo.assert_owner(ctx);
    let cap = TradeCap { id: object::new(ctx), igloo: object::id(igloo) };
    igloo.agents.insert(object::id(&cap), budget);
    cap
}

public fun revoke_trade_cap<Q>(igloo: &mut Igloo<Q>, cap: ID, ctx: &TxContext) {
    igloo.assert_owner(ctx);
    assert!(igloo.agents.contains(&cap), ERevoked);
    igloo.agents.remove(&cap);
}

// === Buying ===

/// Starts a calm buy. Called by a DEX adapter, which swaps and settles in the
/// same transaction. Aborts if the buy breaks any of the owner's rules.
public fun begin_buy<Q, X, W: drop>(
    igloo: &mut Igloo<Q>,
    _: W,
    reg: &Registry,
    access: &Access,
    pool: ID,
    amount: u64,
    min_out: u64,
    clock: &Clock,
): (Balance<Q>, BuyTicket<Q, X>) {
    assert!(reg.is_adapter<W>(), EUnknownAdapter);
    assert!(min_out > 0, EZeroAmount);
    igloo.check_buy_request<Q, X>(reg, access, pool, amount, clock);
    assert!(igloo.check<Q, X>(amount, clock) == 0, EHotTrade);
    igloo.spend_budget(access, amount);
    let ticket = BuyTicket<Q, X> {
        igloo: object::id(igloo),
        adapter: name<W>(),
        amount,
        min_out,
        agent: access.agent,
        block: option::none(),
    };
    (igloo.take(amount), ticket)
}

/// Finishes a buy: checks the signed minimum, stores the coins and their cost.
public fun settle_buy<Q, X, W: drop>(
    igloo: &mut Igloo<Q>,
    _: W,
    ticket: BuyTicket<Q, X>,
    out: Balance<X>,
    refund: Balance<Q>,
    clock: &Clock,
) {
    let BuyTicket { igloo: id, adapter, amount, min_out, agent, block } = ticket;
    assert!(id == object::id(igloo) && adapter == name<W>(), EWrongTicket);
    assert!(out.value() >= min_out, ETooLittleOut);
    assert!(refund.value() < amount, EBadRefund);
    let spent = amount - refund.value();
    let received = out.value();
    agent.do_ref!(|cap| if (igloo.agents.contains(cap)) {
        let left = &mut igloo.agents[cap];
        *left = *left + (amount - spent);
    });
    igloo.put(refund);
    igloo.put(out);
    let pos = igloo.position_mut<Q, X>();
    pos.tracked = pos.tracked + received;
    pos.cost = pos.cost + spent;
    if (igloo.buys.length() == rules::ring()) { igloo.buys.remove(0); };
    igloo.buys.push_back(BuyMark { at: clock.timestamp_ms(), size: spent });
    if (block.is_some()) igloo.tally.confirmed = igloo.tally.confirmed + 1
    else igloo.tally.calm_buys = igloo.tally.calm_buys + 1;
    event::emit(Bought {
        igloo: id, coin: name<X>(), spent, received, block, by_agent: agent.is_some(),
    });
}

// === Ice ===

/// Freezes a hot buy. The money waits inside the block and nothing is bought.
public fun freeze_buy<Q, X>(
    igloo: &mut Igloo<Q>,
    reg: &Registry,
    access: &Access,
    pool: ID,
    amount: u64,
    clock: &Clock,
    ctx: &mut TxContext,
): ID {
    igloo.check_buy_request<Q, X>(reg, access, pool, amount, clock);
    let flags = igloo.check<Q, X>(amount, clock);
    assert!(flags != 0, ECalmTrade);
    assert!(igloo.ice.length() < MAX_ICE, ETooMuchIce);
    igloo.spend_budget(access, amount);
    let now = clock.timestamp_ms();
    let block = IceBlock<Q> {
        id: object::new(ctx),
        coin: name<X>(),
        pool,
        funds: igloo.take(amount),
        flags,
        frozen_at: now,
        thaw_at: now + igloo.rules.freeze_ms(),
        lofi_added_ms: 0,
        chilled: false,
    };
    let id = object::id(&block);
    event::emit(Frozen {
        igloo: object::id(igloo), block: id, coin: block.coin, pool, amount, flags,
        thaw_at: block.thaw_at,
    });
    igloo.ice.add(id, block);
    igloo.tally.frozen = igloo.tally.frozen + 1;
    id
}

/// Changed your mind? Always free, at any moment, whatever the registry says.
public fun cancel_buy<Q>(igloo: &mut Igloo<Q>, block: ID, ctx: &TxContext) {
    igloo.assert_owner(ctx);
    let IceBlock { id, coin, funds, .. } = igloo.pop_block(block);
    id.delete();
    event::emit(Cancelled { igloo: object::id(igloo), block, coin, amount: funds.value() });
    igloo.put(funds);
    igloo.tally.cancelled = igloo.tally.cancelled + 1;
}

/// Confirms a thawed buy at a fresh price. Owner only: an agent's hot trade
/// always comes back to a human.
public fun begin_thawed_buy<Q, X, W: drop>(
    igloo: &mut Igloo<Q>,
    _: W,
    reg: &Registry,
    block: ID,
    pool: ID,
    min_out: u64,
    clock: &Clock,
    ctx: &TxContext,
): (Balance<Q>, BuyTicket<Q, X>) {
    igloo.assert_owner(ctx);
    assert!(reg.is_adapter<W>(), EUnknownAdapter);
    assert!(min_out > 0, EZeroAmount);
    assert!(igloo.can_buy_in(reg, pool, clock), EPoolNotOpen);
    let IceBlock { id, coin, pool: frozen_pool, funds, thaw_at, .. } = igloo.pop_block(block);
    id.delete();
    let now = clock.timestamp_ms();
    assert!(now >= thaw_at, EStillFrozen);
    assert!(now < thaw_at + CONFIRM_WINDOW_MS, EMelted);
    assert!(coin == name<X>(), EWrongCoin);
    assert!(pool == frozen_pool, EWrongPool);
    let ticket = BuyTicket<Q, X> {
        igloo: object::id(igloo),
        adapter: name<W>(),
        amount: funds.value(),
        min_out,
        agent: option::none(),
        block: option::some(block),
    };
    (funds, ticket)
}

/// Proof of Chill halves what is left of the wait, once per block, but the block
/// stays frozen for at least a minute in total.
public fun apply_chill<Q>(igloo: &mut Igloo<Q>, block: ID, proof: ChillProof, clock: &Clock) {
    assert!(proof.player() == igloo.owner, EWrongProof);
    assert!(proof.block() == option::some(block), EWrongProof);
    let now = clock.timestamp_ms();
    let igloo_id = object::id(igloo);
    let ice = igloo.block_mut(block);
    assert!(now < ice.thaw_at, EAlreadyThawed);
    assert!(!ice.chilled, EAlreadyChilled);
    ice.chilled = true;
    ice.thaw_at = (now + (ice.thaw_at - now) / 2).max(ice.frozen_at + rules::min_freeze_ms());
    event::emit(Hurried { igloo: igloo_id, block, thaw_at: ice.thaw_at });
}

/// The only thing Lofi's AI can do: add time to a frozen block, up to the limit
/// in the owner's rules.
public fun lofi_add_time<Q>(
    igloo: &mut Igloo<Q>,
    reg: &Registry,
    cap: &LofiCap,
    block: ID,
    add_ms: u64,
    clock: &Clock,
) {
    assert!(reg.is_active_lofi(cap), EWrongLofi);
    let limit = igloo.rules.ai_max_ms();
    let igloo_id = object::id(igloo);
    let ice = igloo.block_mut(block);
    assert!(clock.timestamp_ms() < ice.thaw_at, EAlreadyThawed);
    assert!(add_ms > 0 && add_ms <= limit && ice.lofi_added_ms + add_ms <= limit, ELofiLimit);
    ice.lofi_added_ms = ice.lofi_added_ms + add_ms;
    ice.thaw_at = ice.thaw_at + add_ms;
    event::emit(LofiAdded { igloo: igloo_id, block, added_ms: add_ms, thaw_at: ice.thaw_at });
}

// === Selling ===

/// Sells are never frozen. The pool only has to be one this igloo may use.
public fun begin_sell<Q, X, W: drop>(
    igloo: &mut Igloo<Q>,
    _: W,
    reg: &Registry,
    access: &Access,
    pool: ID,
    amount: u64,
    min_out: u64,
    clock: &Clock,
): (Balance<X>, SellTicket<Q, X>) {
    assert!(reg.is_adapter<W>(), EUnknownAdapter);
    assert!(access.igloo == object::id(igloo), EWrongIgloo);
    assert!(name<Q>() != name<X>(), ESameCoin);
    assert!(amount > 0 && min_out > 0, EZeroAmount);
    assert!(reg.can_sell(pool) || igloo.own_pool_open(pool, clock), EPoolNotOpen);
    let ticket = SellTicket<Q, X> {
        igloo: object::id(igloo), adapter: name<W>(), amount, min_out,
    };
    (igloo.take(amount), ticket)
}

public fun settle_sell<Q, X, W: drop>(
    igloo: &mut Igloo<Q>,
    _: W,
    ticket: SellTicket<Q, X>,
    out: Balance<Q>,
    refund: Balance<X>,
    clock: &Clock,
) {
    let SellTicket { igloo: id, adapter, amount, min_out } = ticket;
    assert!(id == object::id(igloo) && adapter == name<W>(), EWrongTicket);
    assert!(out.value() >= min_out, ETooLittleOut);
    assert!(refund.value() < amount, EBadRefund);
    let sold = amount - refund.value();
    let received = out.value();
    igloo.put(refund);
    igloo.put(out);
    // Coins with a known cost are sold first.
    let pos = igloo.position_mut<Q, X>();
    let tracked = sold.min(pos.tracked);
    let mut at_a_loss = false;
    if (tracked > 0) {
        let cost = share_of(pos.cost, tracked, pos.tracked);
        at_a_loss = share_of(received, tracked, sold) < cost;
        pos.tracked = pos.tracked - tracked;
        pos.cost = pos.cost - cost;
        if (at_a_loss) pos.last_loss_at = option::some(clock.timestamp_ms());
    };
    igloo.tally.sells = igloo.tally.sells + 1;
    event::emit(Sold { igloo: id, coin: name<X>(), sold, received, at_a_loss });
}

// === Leaving. None of these read the registry. ===

public fun request_exit<Q, T>(
    igloo: &mut Igloo<Q>,
    amount: u64,
    clock: &Clock,
    ctx: &mut TxContext,
): ID {
    igloo.assert_owner_or_backup(ctx);
    assert!(amount > 0, EZeroAmount);
    let exit = Exit<T> {
        id: object::new(ctx),
        by: ctx.sender(),
        funds: igloo.take(amount),
        ready_at: clock.timestamp_ms() + igloo.rules.exit_delay_ms(),
    };
    let id = object::id(&exit);
    event::emit(ExitRequested {
        igloo: object::id(igloo), exit: id, coin: name<T>(), amount, by: exit.by,
        ready_at: exit.ready_at,
    });
    igloo.exits.add(id, exit);
    id
}

public fun claim_exit<Q, T>(
    igloo: &mut Igloo<Q>,
    exit: ID,
    clock: &Clock,
    ctx: &mut TxContext,
): Coin<T> {
    igloo.assert_owner_or_backup(ctx);
    let Exit { id, by, funds, ready_at } = igloo.pop_exit<Q, T>(exit);
    id.delete();
    assert!(by == ctx.sender(), ENotAllowed);
    assert!(clock.timestamp_ms() >= ready_at, ETooEarly);
    // Coins that left take their recorded cost with them.
    let held = igloo.held<Q, T>();
    if (igloo.positions.contains(name<T>())) {
        let pos = igloo.position_mut<Q, T>();
        if (pos.tracked > held) {
            pos.cost = share_of(pos.cost, held, pos.tracked);
            pos.tracked = held;
        }
    };
    event::emit(ExitClaimed { igloo: object::id(igloo), exit, by });
    coin::from_balance(funds, ctx)
}

/// The owner can turn back any exit, including one the backup address started.
public fun cancel_exit<Q, T>(igloo: &mut Igloo<Q>, exit: ID, ctx: &TxContext) {
    igloo.assert_owner(ctx);
    let Exit { id, funds, .. } = igloo.pop_exit<Q, T>(exit);
    id.delete();
    igloo.put(funds);
    event::emit(ExitCancelled { igloo: object::id(igloo), exit });
}

// === Changing the rules ===

/// Stricter rules apply at once. If any value is looser, the whole change waits
/// for the exit delay that is in force now.
public fun set_rules<Q>(igloo: &mut Igloo<Q>, new: Rules, clock: &Clock, ctx: &TxContext) {
    igloo.assert_owner(ctx);
    let id = object::id(igloo);
    if (rules::is_loosening(&igloo.rules, &new)) {
        let ready_at = clock.timestamp_ms() + igloo.rules.exit_delay_ms();
        igloo.pending_rules = option::some(Pending { value: new, ready_at });
        event::emit(RulesQueued { igloo: id, rules: new, ready_at });
    } else {
        igloo.rules = new;
        igloo.pending_rules = option::none();
        event::emit(RulesChanged { igloo: id, rules: new });
    }
}

public fun apply_rules<Q>(igloo: &mut Igloo<Q>, clock: &Clock, ctx: &TxContext) {
    igloo.assert_owner(ctx);
    let new = ripe(&mut igloo.pending_rules, clock);
    igloo.rules = new;
    event::emit(RulesChanged { igloo: object::id(igloo), rules: new });
}

/// A new backup address waits for the exit delay, like any other loosening.
public fun set_backup<Q>(igloo: &mut Igloo<Q>, backup: address, clock: &Clock, ctx: &TxContext) {
    igloo.assert_owner(ctx);
    let ready_at = clock.timestamp_ms() + igloo.rules.exit_delay_ms();
    igloo.pending_backup = option::some(Pending { value: backup, ready_at });
}

public fun apply_backup<Q>(igloo: &mut Igloo<Q>, clock: &Clock, ctx: &TxContext) {
    igloo.assert_owner(ctx);
    let backup = ripe(&mut igloo.pending_backup, clock);
    igloo.backup = option::some(backup);
}

/// Removing the backup address is instant, in case its key leaked.
public fun remove_backup<Q>(igloo: &mut Igloo<Q>, ctx: &TxContext) {
    igloo.assert_owner(ctx);
    igloo.backup = option::none();
    igloo.pending_backup = option::none();
}

/// Opens a pool outside the curated list, after the exit delay. Without the
/// wait, a hot trade could hide in a pool made a second ago.
public fun add_pool<Q>(igloo: &mut Igloo<Q>, pool: ID, clock: &Clock, ctx: &TxContext) {
    igloo.assert_owner(ctx);
    if (igloo.own_pools.contains(&pool)) { igloo.own_pools.remove(&pool); };
    igloo.own_pools.insert(pool, clock.timestamp_ms() + igloo.rules.exit_delay_ms());
}

public fun remove_pool<Q>(igloo: &mut Igloo<Q>, pool: ID, ctx: &TxContext) {
    igloo.assert_owner(ctx);
    igloo.own_pools.remove(&pool);
}

// === Reads ===

/// Which rules a buy would break right now. Zero means calm.
public fun check<Q, X>(igloo: &Igloo<Q>, amount: u64, clock: &Clock): u8 {
    let now = clock.timestamp_ms();
    let coin = name<X>();
    let loss_age = if (igloo.positions.contains(coin)) {
        igloo.positions[coin].last_loss_at.map!(|at| now - at)
    } else option::none();
    let last_hour = igloo.buys.count!(|b| now - b.at < HOUR_MS);
    let sizes = igloo.buys.map_ref!(|b| b.size);
    igloo.rules.flags(loss_age, last_hour, &sizes, amount)
}

public fun held<Q, T>(igloo: &Igloo<Q>): u64 {
    let key = FundsKey<T> {};
    if (igloo.funds.contains(key)) igloo.funds.borrow<_, Balance<T>>(key).value() else 0
}

public fun position<Q, X>(igloo: &Igloo<Q>): (u64, u64) {
    let coin = name<X>();
    if (!igloo.positions.contains(coin)) return (0, 0);
    let pos = &igloo.positions[coin];
    (pos.tracked, pos.cost)
}

/// The address an owner's igloo has, or will have once it is opened.
public fun address_of<Q>(reg: &Registry, owner: address): address {
    derived_object::derive_address(object::id(reg), IglooKey<Q>(owner))
}

public fun owner<Q>(igloo: &Igloo<Q>): address { igloo.owner }
public fun backup<Q>(igloo: &Igloo<Q>): Option<address> { igloo.backup }
public fun current_rules<Q>(igloo: &Igloo<Q>): Rules { igloo.rules }
public fun ice_count<Q>(igloo: &Igloo<Q>): u64 { igloo.ice.length() }
public fun budget_left<Q>(igloo: &Igloo<Q>, cap: ID): u64 { igloo.agents[&cap] }
public fun thaw_at<Q>(igloo: &Igloo<Q>, block: ID): u64 { igloo.ice[block].thaw_at }
public fun block_flags<Q>(igloo: &Igloo<Q>, block: ID): u8 { igloo.ice[block].flags }
public fun block_amount<Q>(igloo: &Igloo<Q>, block: ID): u64 { igloo.ice[block].funds.value() }
public fun tally<Q>(igloo: &Igloo<Q>): (u64, u64, u64, u64, u64) {
    let t = &igloo.tally;
    (t.calm_buys, t.frozen, t.cancelled, t.confirmed, t.sells)
}

// === Internals ===

fun name<T>(): TypeName { type_name::with_defining_ids<T>() }

fun assert_owner<Q>(igloo: &Igloo<Q>, ctx: &TxContext) {
    assert!(ctx.sender() == igloo.owner, ENotOwner);
}

fun assert_owner_or_backup<Q>(igloo: &Igloo<Q>, ctx: &TxContext) {
    let who = ctx.sender();
    assert!(who == igloo.owner || igloo.backup == option::some(who), ENotAllowed);
}

fun check_buy_request<Q, X>(
    igloo: &Igloo<Q>,
    reg: &Registry,
    access: &Access,
    pool: ID,
    amount: u64,
    clock: &Clock,
) {
    assert!(access.igloo == object::id(igloo), EWrongIgloo);
    assert!(name<Q>() != name<X>(), ESameCoin);
    assert!(amount > 0, EZeroAmount);
    assert!(igloo.can_buy_in(reg, pool, clock), EPoolNotOpen);
}

fun can_buy_in<Q>(igloo: &Igloo<Q>, reg: &Registry, pool: ID, clock: &Clock): bool {
    reg.can_buy(pool) || igloo.own_pool_open(pool, clock)
}

fun own_pool_open<Q>(igloo: &Igloo<Q>, pool: ID, clock: &Clock): bool {
    igloo.own_pools.contains(&pool) && clock.timestamp_ms() >= igloo.own_pools[&pool]
}

fun spend_budget<Q>(igloo: &mut Igloo<Q>, access: &Access, amount: u64) {
    access.agent.do_ref!(|cap| {
        assert!(igloo.agents.contains(cap), ERevoked);
        let left = &mut igloo.agents[cap];
        assert!(*left >= amount, EOverBudget);
        *left = *left - amount;
    })
}

fun put<Q, T>(igloo: &mut Igloo<Q>, funds: Balance<T>) {
    if (funds.value() == 0) return funds.destroy_zero();
    let key = FundsKey<T> {};
    if (!igloo.funds.contains(key)) igloo.funds.add(key, balance::zero<T>());
    igloo.funds.borrow_mut<_, Balance<T>>(key).join(funds);
}

fun take<Q, T>(igloo: &mut Igloo<Q>, amount: u64): Balance<T> {
    assert!(igloo.held<Q, T>() >= amount, ENotEnough);
    igloo.funds.borrow_mut<_, Balance<T>>(FundsKey<T> {}).split(amount)
}

fun position_mut<Q, X>(igloo: &mut Igloo<Q>): &mut Position {
    let coin = name<X>();
    if (!igloo.positions.contains(coin)) {
        igloo.positions.add(coin, Position { tracked: 0, cost: 0, last_loss_at: option::none() });
    };
    &mut igloo.positions[coin]
}

fun pop_block<Q>(igloo: &mut Igloo<Q>, block: ID): IceBlock<Q> {
    assert!(igloo.ice.contains(block), ENoSuchBlock);
    igloo.ice.remove(block)
}

fun block_mut<Q>(igloo: &mut Igloo<Q>, block: ID): &mut IceBlock<Q> {
    assert!(igloo.ice.contains(block), ENoSuchBlock);
    &mut igloo.ice[block]
}

fun pop_exit<Q, T>(igloo: &mut Igloo<Q>, exit: ID): Exit<T> {
    assert!(igloo.exits.contains_with_type<ID, Exit<T>>(exit), ENoSuchExit);
    igloo.exits.remove(exit)
}

/// Takes a pending value whose delay is over and whose window hasn't lapsed.
fun ripe<T: copy + drop + store>(slot: &mut Option<Pending<T>>, clock: &Clock): T {
    assert!(slot.is_some(), ENothingPending);
    let Pending { value, ready_at } = slot.extract();
    let now = clock.timestamp_ms();
    assert!(now >= ready_at, ETooEarly);
    assert!(now < ready_at + APPLY_WINDOW_MS, ELapsed);
    value
}

/// `total * part / whole`, rounded down.
fun share_of(total: u64, part: u64, whole: u64): u64 {
    ((total as u128) * (part as u128) / (whole as u128)) as u64
}

#[test_only]
public fun bought_from(event: &Bought): Option<ID> { event.block }
