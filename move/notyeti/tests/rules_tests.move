#[test_only]
module notyeti::rules_tests;

use notyeti::rules;
use std::unit_test::assert_eq;

const HOUR: u64 = 3_600_000;

#[test]
fun calm_when_nothing_is_wrong() {
    let r = rules::default();
    assert_eq!(r.flags(option::none(), 0, &vector[], 1_000_000), 0);
    assert_eq!(r.flags(option::none(), 1, &vector[100, 100, 100], 300), 0);
}

#[test]
fun rebuy_flag_ends_exactly_at_the_window() {
    let r = rules::default();
    assert_eq!(r.flags(option::some(0), 0, &vector[], 1), 1);
    assert_eq!(r.flags(option::some(HOUR - 1), 0, &vector[], 1), 1);
    assert_eq!(r.flags(option::some(HOUR), 0, &vector[], 1), 0);
}

#[test]
fun third_buy_in_an_hour_is_hot() {
    let r = rules::default();
    assert_eq!(r.flags(option::none(), 1, &vector[], 1), 0);
    assert_eq!(r.flags(option::none(), 2, &vector[], 1), 2);
}

#[test]
fun oversize_needs_three_samples_and_more_than_triple() {
    let r = rules::default();
    assert_eq!(r.flags(option::none(), 0, &vector[1, 1], 1_000), 0);
    assert_eq!(r.flags(option::none(), 0, &vector[100, 100, 100], 300), 0);
    assert_eq!(r.flags(option::none(), 0, &vector[100, 100, 100], 301), 4);
}

#[test]
fun oversize_survives_tiny_and_huge_numbers() {
    let r = rules::default();
    let max = std::u64::max_value!();
    assert_eq!(r.flags(option::none(), 0, &vector[1, 1, 1], max), 4);
    let huge = vector::tabulate!(10, |_| max);
    assert_eq!(r.flags(option::none(), 0, &huge, max), 0);
}

#[test]
fun flags_add_up() {
    let r = rules::default();
    assert_eq!(r.flags(option::some(1), 5, &vector[1, 1, 1], 100), 7);
}

#[test]
fun any_looser_value_counts_as_loosening() {
    let r = rules::default();
    assert!(!rules::is_loosening(&r, &r));
    let strict = rules::new(HOUR * 2, 1, 200, 900_000, 1_800_000, HOUR * 2);
    assert!(!rules::is_loosening(&r, &strict));
    // Each one is stricter everywhere except in a single value.
    vector[
        rules::new(HOUR - 1, 1, 200, 900_000, 1_800_000, HOUR * 2),
        rules::new(HOUR * 2, 3, 200, 900_000, 1_800_000, HOUR * 2),
        rules::new(HOUR * 2, 1, 301, 900_000, 1_800_000, HOUR * 2),
        rules::new(HOUR * 2, 1, 200, 599_999, 1_800_000, HOUR * 2),
        rules::new(HOUR * 2, 1, 200, 900_000, 1_799_999, HOUR * 2),
        rules::new(HOUR * 2, 1, 200, 900_000, 1_800_000, HOUR - 1),
    ].do!(|looser| assert!(rules::is_loosening(&r, &looser)));
}

#[test, expected_failure(abort_code = rules::EOutOfBounds)]
fun freeze_under_a_minute_is_rejected() { rules::new(0, 1, 100, 59_999, 0, 0); }
#[test, expected_failure(abort_code = rules::EOutOfBounds)]
fun exit_delay_over_a_day_is_rejected() { rules::new(0, 1, 100, 60_000, 0, 86_400_001); }
#[test, expected_failure(abort_code = rules::EOutOfBounds)]
fun ai_time_over_half_an_hour_is_rejected() { rules::new(0, 1, 100, 60_000, 1_800_001, 0); }
#[test, expected_failure(abort_code = rules::EOutOfBounds)]
fun zero_calm_buys_is_rejected() { rules::new(0, 0, 100, 60_000, 0, 0); }
#[test, expected_failure(abort_code = rules::EOutOfBounds)]
fun more_calm_buys_than_memory_is_rejected() { rules::new(0, 11, 100, 60_000, 0, 0); }
#[test, expected_failure(abort_code = rules::EOutOfBounds)]
fun rebuy_window_over_a_day_is_rejected() { rules::new(86_400_001, 1, 100, 60_000, 0, 0); }
#[test, expected_failure(abort_code = rules::EOutOfBounds)]
fun a_size_limit_below_the_usual_size_is_rejected() { rules::new(0, 1, 99, 60_000, 0, 0); }
#[test, expected_failure(abort_code = rules::EOutOfBounds)]
fun a_size_limit_over_a_hundred_times_is_rejected() { rules::new(0, 1, 10_001, 60_000, 0, 0); }
