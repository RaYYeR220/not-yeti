/// What the admin can and can't do. The registry lists which DEX adapters may
/// carry a trade, which pools are curated, and how much may be deposited during
/// the beta. It holds no funds, and nothing that lets an owner leave reads it.
module notyeti::registry;

use std::type_name::{Self, TypeName};
use sui::package;
use sui::table::{Self, Table};
use sui::vec_map::{Self, VecMap};
use sui::vec_set::{Self, VecSet};

#[error]
const ENoDepositCap: vector<u8> = b"This coin can't be deposited yet";
#[error]
const EUnknownPool: vector<u8> = b"This pool is not in the registry";
#[error]
const EUnknownAdapter: vector<u8> = b"This adapter is not in the registry";

public struct REGISTRY has drop {}

public struct AdminCap has key, store { id: UID }

/// Held by Lofi's AI service. All it can do is add minutes to an ice block.
public struct LofiCap has key, store { id: UID }

public struct Registry has key {
    id: UID,
    /// Adapter to "buys allowed". A retired adapter stays here so it can still sell.
    adapters: VecMap<TypeName, bool>,
    /// Coins an igloo may use as money. Never a memecoin: buying it would look
    /// like selling, and sells are never held back.
    quotes: VecSet<TypeName>,
    /// Pool id to "buys allowed". A delisted pool stays here so it can be sold into.
    pools: Table<ID, bool>,
    /// Coin type to the most an igloo may hold of it right after a deposit.
    deposit_caps: VecMap<TypeName, u64>,
    lofi_cap: ID,
}

fun init(otw: REGISTRY, ctx: &mut TxContext) {
    let lofi = LofiCap { id: object::new(ctx) };
    transfer::share_object(Registry {
        id: object::new(ctx),
        adapters: vec_map::empty(),
        quotes: vec_set::empty(),
        pools: table::new(ctx),
        deposit_caps: vec_map::empty(),
        lofi_cap: object::id(&lofi),
    });
    package::claim_and_keep(otw, ctx);
    transfer::public_transfer(lofi, ctx.sender());
    transfer::public_transfer(AdminCap { id: object::new(ctx) }, ctx.sender());
}

// === Admin ===

public fun add_adapter<W: drop>(_: &AdminCap, reg: &mut Registry) { reg.set_adapter<W>(true) }

/// Stops new buys through an adapter. Selling through it stays open.
public fun retire_adapter<W: drop>(_: &AdminCap, reg: &mut Registry) {
    assert!(reg.can_sell_with<W>(), EUnknownAdapter);
    reg.set_adapter<W>(false)
}

public fun allow_quote<Q>(_: &AdminCap, reg: &mut Registry) {
    reg.quotes.insert(type_name::with_defining_ids<Q>());
}

/// Igloos that are already open keep working.
public fun disallow_quote<Q>(_: &AdminCap, reg: &mut Registry) {
    reg.quotes.remove(&type_name::with_defining_ids<Q>());
}

public fun list_pool(_: &AdminCap, reg: &mut Registry, pool: ID) {
    if (reg.pools.contains(pool)) *&mut reg.pools[pool] = true
    else reg.pools.add(pool, true)
}

/// Stops new buys through a pool. Selling into it stays open.
public fun delist_pool(_: &AdminCap, reg: &mut Registry, pool: ID) {
    assert!(reg.pools.contains(pool), EUnknownPool);
    *&mut reg.pools[pool] = false;
}

public fun set_deposit_cap<T>(_: &AdminCap, reg: &mut Registry, cap: u64) {
    let t = type_name::with_defining_ids<T>();
    if (reg.deposit_caps.contains(&t)) { reg.deposit_caps.remove(&t); };
    reg.deposit_caps.insert(t, cap);
}

/// Replaces Lofi's key. The old one stops working at once.
public fun rotate_lofi_cap(_: &AdminCap, reg: &mut Registry, ctx: &mut TxContext): LofiCap {
    let cap = LofiCap { id: object::new(ctx) };
    reg.lofi_cap = object::id(&cap);
    cap
}

// === Reads ===

public fun can_buy_with<W: drop>(reg: &Registry): bool {
    let w = type_name::with_defining_ids<W>();
    reg.adapters.contains(&w) && reg.adapters[&w]
}

public fun can_sell_with<W: drop>(reg: &Registry): bool {
    reg.adapters.contains(&type_name::with_defining_ids<W>())
}

public fun is_quote<Q>(reg: &Registry): bool {
    reg.quotes.contains(&type_name::with_defining_ids<Q>())
}

public fun can_buy(reg: &Registry, pool: ID): bool {
    reg.pools.contains(pool) && reg.pools[pool]
}

public fun can_sell(reg: &Registry, pool: ID): bool {
    reg.pools.contains(pool)
}

public fun deposit_cap<T>(reg: &Registry): u64 {
    let t = type_name::with_defining_ids<T>();
    assert!(reg.deposit_caps.contains(&t), ENoDepositCap);
    reg.deposit_caps[&t]
}

public fun is_active_lofi(reg: &Registry, cap: &LofiCap): bool {
    reg.lofi_cap == object::id(cap)
}

fun set_adapter<W: drop>(reg: &mut Registry, buys: bool) {
    let w = type_name::with_defining_ids<W>();
    if (reg.adapters.contains(&w)) { reg.adapters.remove(&w); };
    reg.adapters.insert(w, buys);
}

public(package) fun uid(reg: &Registry): &UID { &reg.id }

public(package) fun uid_mut(reg: &mut Registry): &mut UID { &mut reg.id }

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) { init(REGISTRY {}, ctx) }
