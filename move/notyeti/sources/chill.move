/// Proof of Chill: a slow ice puzzle whose every move is replayed on-chain.
/// Lofi slides until a wall or the edge stops him. Stop on the exit to clear a
/// board. A session is three random boards and takes at least a minute.
/// It proves time spent and boards solved. It can't prove a mood.
module notyeti::chill;

use notyeti::registry::AdminCap;
use sui::clock::Clock;
use sui::event;
use sui::random::Random;

const SIDE: u8 = 8;
const CELLS: u8 = 64;
const BOARDS: u64 = 3;
const MAX_MOVES: u64 = 64;
const MIN_SESSION_MS: u64 = 60_000;

const UP: u8 = 0;
const RIGHT: u8 = 1;
const DOWN: u8 = 2;
const LEFT: u8 = 3;

#[error]
const EBadLevel: vector<u8> = b"This board is malformed or its solution doesn't reach the exit";
#[error]
const EBadMove: vector<u8> = b"Moves are 0 up, 1 right, 2 down, 3 left";
#[error]
const ENotEnoughLevels: vector<u8> = b"The level book needs at least three boards";
#[error]
const EWrongBoards: vector<u8> = b"Send one list of moves for each board";
#[error]
const ENotSolved: vector<u8> = b"Lofi didn't stop on the exit";
#[error]
const ETooFast: vector<u8> = b"Slow down: a session takes at least a minute";

/// Cells are numbered row by row from the top left. Bit `i` of `walls` is cell `i`.
public struct Level has copy, drop, store {
    walls: u64,
    start: u8,
    exit: u8,
    par: u8,
}

public struct LevelBook has key {
    id: UID,
    levels: vector<Level>,
}

/// A game in progress. Can't be transferred.
public struct Session has key {
    id: UID,
    player: address,
    boards: vector<u64>,
    /// The ice block this game is meant to thaw, if any.
    block: Option<ID>,
    started_at: u64,
}

/// Exists only inside the transaction that finished the session.
public struct ChillProof has drop {
    player: address,
    block: Option<ID>,
    started_at: u64,
}

public struct SessionStarted has copy, drop {
    session: ID,
    player: address,
    boards: vector<u64>,
    block: Option<ID>,
}

public struct SessionFinished has copy, drop {
    session: ID,
    player: address,
    block: Option<ID>,
    moves: u64,
    par: u64,
    took_ms: u64,
}

fun init(ctx: &mut TxContext) {
    transfer::share_object(LevelBook { id: object::new(ctx), levels: vector[] });
}

/// Boards are only stored together with a solution that works here, in Move,
/// so nobody can be handed a board without a way out.
public fun add_level(
    _: &AdminCap,
    book: &mut LevelBook,
    walls: u64,
    start: u8,
    exit: u8,
    solution: vector<u8>,
) {
    assert!(start < CELLS && exit < CELLS && start != exit, EBadLevel);
    assert!(!is_wall(walls, start) && !is_wall(walls, exit), EBadLevel);
    let par = solution.length();
    assert!(par <= MAX_MOVES, EBadLevel);
    let level = Level { walls, start, exit, par: par as u8 };
    assert!(level.solves(&solution), EBadLevel);
    book.levels.push_back(level);
}

/// Deals three different boards. `entry` and non-public, so no caller can look
/// at the draw and abort until it likes the result.
entry fun start(
    book: &LevelBook,
    block: Option<ID>,
    random: &Random,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let n = book.levels.length();
    assert!(n >= BOARDS, ENotEnoughLevels);
    let mut gen = random.new_generator(ctx);
    let mut deck = vector::tabulate!(n, |i| i);
    let boards = vector::tabulate!(BOARDS, |_| {
        let last = deck.length() - 1;
        deck.swap_remove(gen.generate_u64_in_range(0, last))
    });
    let session = Session {
        id: object::new(ctx),
        player: ctx.sender(),
        boards,
        block,
        started_at: clock.timestamp_ms(),
    };
    event::emit(SessionStarted {
        session: object::id(&session),
        player: session.player,
        boards: session.boards,
        block,
    });
    transfer::transfer(session, ctx.sender());
}

/// Replays every move. Aborts unless all three boards are solved.
public fun finish(
    session: Session,
    book: &LevelBook,
    moves: vector<vector<u8>>,
    clock: &Clock,
): ChillProof {
    let took_ms = clock.timestamp_ms() - session.started_at;
    assert!(took_ms >= MIN_SESSION_MS, ETooFast);
    assert!(moves.length() == session.boards.length(), EWrongBoards);
    let mut total = 0;
    let mut par = 0;
    session.boards.length().do!(|i| {
        let level = &book.levels[session.boards[i]];
        assert!(level.solves(&moves[i]), ENotSolved);
        total = total + moves[i].length();
        par = par + (level.par as u64);
    });
    let Session { id, player, block, started_at, .. } = session;
    event::emit(SessionFinished { session: id.to_inner(), player, block, moves: total, par, took_ms });
    id.delete();
    ChillProof { player, block, started_at }
}

public fun abandon(session: Session) {
    let Session { id, .. } = session;
    id.delete();
}

/// True if the moves end with Lofi standing on the exit.
public fun solves(level: &Level, moves: &vector<u8>): bool {
    if (moves.is_empty() || moves.length() > MAX_MOVES) return false;
    let mut pos = level.start;
    moves.do_ref!(|dir| pos = slide(level.walls, pos, *dir));
    pos == level.exit
}

/// Where Lofi stops when pushed from `pos`.
public fun slide(walls: u64, pos: u8, dir: u8): u8 {
    assert!(dir <= LEFT, EBadMove);
    let mut at = pos;
    loop {
        let (row, col) = (at / SIDE, at % SIDE);
        let blocked =
            (dir == UP && row == 0) ||
            (dir == RIGHT && col == SIDE - 1) ||
            (dir == DOWN && row == SIDE - 1) ||
            (dir == LEFT && col == 0);
        if (blocked) return at;
        let next =
            if (dir == UP) at - SIDE
            else if (dir == RIGHT) at + 1
            else if (dir == DOWN) at + SIDE
            else at - 1;
        if (is_wall(walls, next)) return at;
        at = next;
    }
}

fun is_wall(walls: u64, cell: u8): bool { (walls >> cell) & 1 == 1 }

public fun player(p: &ChillProof): address { p.player }
public fun block(p: &ChillProof): Option<ID> { p.block }
/// When the game behind this proof began.
public fun game_began_at(p: &ChillProof): u64 { p.started_at }
public fun boards(s: &Session): vector<u64> { s.boards }
public fun started_at(s: &Session): u64 { s.started_at }
public fun size(book: &LevelBook): u64 { book.levels.length() }

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) { init(ctx) }
#[test_only]
public fun level_for_testing(walls: u64, start: u8, exit: u8): Level {
    Level { walls, start, exit, par: 0 }
}
#[test_only]
public fun proof_for_testing(player: address, block: Option<ID>, started_at: u64): ChillProof {
    ChillProof { player, block, started_at }
}
#[test_only]
public fun start_for_testing(
    book: &LevelBook, block: Option<ID>, random: &Random, clock: &Clock, ctx: &mut TxContext,
) { start(book, block, random, clock, ctx) }
