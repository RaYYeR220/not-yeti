/// The part of Cetus' global config that an adapter can run into: once Cetus
/// moves to a new version, the old package stops working.
module mock_cetus::config;

const EWrongVersion: u64 = 10;

public struct GlobalConfig has key { id: UID, version: u64 }

public fun new(ctx: &mut TxContext): GlobalConfig { GlobalConfig { id: object::new(ctx), version: 1 } }
public fun move_to_next_version(config: &mut GlobalConfig) { config.version = config.version + 1; }
public fun checked_package_version(config: &GlobalConfig) { assert!(config.version == 1, EWrongVersion); }
public fun burn(config: GlobalConfig) {
    let GlobalConfig { id, .. } = config;
    id.delete();
}
