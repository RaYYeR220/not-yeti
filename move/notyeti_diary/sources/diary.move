/// A private trading diary. Pages are encrypted in the browser and stored on
/// Walrus; the chain only keeps where each page is. Seal's key servers ask
/// `seal_approve` who may read, and the answer is always the same: its writer.
///
/// This package has to be made immutable right after publishing. Whoever could
/// upgrade it could also change that answer.
module notyeti_diary::diary;

use sui::bcs;
use sui::clock::Clock;

#[error]
const ENotYourDiary: vector<u8> = b"Only the writer can read this diary";

/// Belongs to its writer for good: there is no way to hand it over.
public struct Page has key {
    id: UID,
    /// Walrus blob id of the encrypted text.
    blob: u256,
    /// Walrus epoch the storage is paid until, as the writer noted it.
    until_epoch: u32,
    at: u64,
}

public fun write(blob: u256, until_epoch: u32, clock: &Clock, ctx: &mut TxContext) {
    transfer::transfer(Page { id: object::new(ctx), blob, until_epoch, at: clock.timestamp_ms() }, ctx.sender());
}

/// Forgets where the page is. The encrypted text itself fades when its storage ends.
public fun tear_out(page: Page) {
    let Page { id, .. } = page;
    id.delete();
}

/// The key's name is the writer's address, and nothing else is accepted.
entry fun seal_approve(id: vector<u8>, ctx: &TxContext) {
    assert!(id == bcs::to_bytes(&ctx.sender()), ENotYourDiary);
}

#[test_only] use sui::{clock, test_scenario as ts};
#[test_only] const ANN: address = @0xA11;
#[test_only] const BOB: address = @0xB0B;

#[test]
fun pages_go_to_their_writer_and_can_be_torn_out() {
    let mut s = ts::begin(ANN);
    let mut clock = clock::create_for_testing(s.ctx());
    clock.set_for_testing(77);
    write(5, 40, &clock, s.ctx());
    write(6, 41, &clock, s.ctx());
    s.next_tx(BOB);
    assert!(!s.has_most_recent_for_sender<Page>());
    s.next_tx(ANN);
    let page = s.take_from_sender<Page>();
    assert!(page.blob == 6 && page.until_epoch == 41 && page.at == 77);
    tear_out(page);
    s.next_tx(ANN);
    assert!(s.ids_for_sender<Page>().length() == 1);
    clock.destroy_for_testing();
    s.end();
}

#[test]
fun the_writer_can_read() {
    let mut s = ts::begin(ANN);
    seal_approve(bcs::to_bytes(&ANN), s.ctx());
    s.end();
}

#[test, expected_failure(abort_code = ENotYourDiary)]
fun nobody_else_can() {
    let mut s = ts::begin(BOB);
    seal_approve(bcs::to_bytes(&ANN), s.ctx());
    s.end();
}

/// A longer name would be a different key, so it can't pass for this one.
#[test, expected_failure(abort_code = ENotYourDiary)]
fun a_name_that_only_starts_right_is_refused() {
    let mut s = ts::begin(ANN);
    let mut id = bcs::to_bytes(&ANN);
    id.push_back(0);
    seal_approve(id, s.ctx());
    s.end();
}

#[test, expected_failure(abort_code = ENotYourDiary)]
fun an_empty_name_is_refused() {
    let mut s = ts::begin(ANN);
    seal_approve(vector[], s.ctx());
    s.end();
}
