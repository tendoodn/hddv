//! Isolated AutoTax invoice filtering/sorting core for wasm32-unknown-unknown.
//! Input timestamps are calculated by the existing browser issueTime() code.
//! No network, credentials, Supabase access, PDF transformation or DOM changes.

use std::alloc::{alloc, dealloc, Layout};
use std::cmp::Ordering;
use std::ptr::null_mut;

const JS_NO_DATE: f64 = 9_007_199_254_740_991.0; // Number.MAX_SAFE_INTEGER

/// Allocate 8-byte aligned WASM linear-memory bytes for the JS typed-array bridge.
/// Pair every successful allocation with free_bytes(ptr, identical_size).
#[no_mangle]
pub extern "C" fn alloc_bytes(size: usize) -> *mut u8 {
    if size == 0 {
        return null_mut();
    }
    let Ok(layout) = Layout::from_size_align(size, 8) else {
        return null_mut();
    };
    unsafe { alloc(layout) }
}

#[no_mangle]
pub extern "C" fn free_bytes(ptr: *mut u8, size: usize) {
    if ptr.is_null() || size == 0 {
        return;
    }
    if let Ok(layout) = Layout::from_size_align(size, 8) {
        unsafe { dealloc(ptr, layout) };
    }
}

fn by_date(a: &(u32, f64), b: &(u32, f64), ascending: bool) -> Ordering {
    let a_missing = !a.1.is_finite() || a.1 == JS_NO_DATE;
    let b_missing = !b.1.is_finite() || b.1 == JS_NO_DATE;
    match a_missing.cmp(&b_missing) {
        Ordering::Equal => {
            let order = if a_missing {
                Ordering::Equal
            } else if ascending {
                a.1.partial_cmp(&b.1).unwrap_or(Ordering::Equal)
            } else {
                b.1.partial_cmp(&a.1).unwrap_or(Ordering::Equal)
            };
            order.then_with(|| a.0.cmp(&b.0))
        }
        order => order,
    }
}

fn sorted_indices(kinds: &[u8], times: &[f64], target: u32, ascending: bool) -> Vec<u32> {
    let mut rows: Vec<(u32, f64)> = kinds.iter().zip(times.iter())
        .enumerate()
        .filter(|(_, (kind, _))| target == 0 || u32::from(**kind) == target)
        .map(|(index, (_, &time))| (index as u32, time))
        .collect();
    rows.sort_unstable_by(|a, b| by_date(a, b, ascending));
    rows.into_iter().map(|(index, _)| index).collect()
}

/// Input: len kind bytes (0 other, 1 purchase, 2 sold), len f64 timestamps,
/// and output capacity >= len * sizeof(u32). 0 = all, 1 = purchase, 2 = sold.
/// Return value: number of u32 indexes written. All pointers are WASM offsets.
///
/// # Safety
/// Caller must provide non-null, valid, correctly aligned memory ranges of the
/// declared lengths, with writable output not overlapping input ranges.
#[no_mangle]
pub unsafe extern "C" fn sort_invoice_indices(
    kinds_ptr: *const u8,
    times_ptr: *const f64,
    len: usize,
    target: u32,
    ascending: u32,
    output_ptr: *mut u32,
) -> usize {
    if len == 0 || len > u32::MAX as usize
        || kinds_ptr.is_null() || times_ptr.is_null() || output_ptr.is_null()
    {
        return 0;
    }
    let kinds = unsafe { std::slice::from_raw_parts(kinds_ptr, len) };
    let times = unsafe { std::slice::from_raw_parts(times_ptr, len) };
    let result = sorted_indices(kinds, times, target, ascending != 0);
    let out = unsafe { std::slice::from_raw_parts_mut(output_ptr, len) };
    out[..result.len()].copy_from_slice(&result);
    result.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn descending_is_stable_and_missing_dates_last() {
        let kinds = [1, 2, 1, 1, 2, 1];
        let t = [10.0, JS_NO_DATE, 30.0, 30.0, 20.0, f64::NAN];
        assert_eq!(sorted_indices(&kinds, &t, 0, false), vec![2, 3, 4, 0, 1, 5]);
        assert_eq!(sorted_indices(&kinds, &t, 0, true), vec![0, 4, 2, 3, 1, 5]);
    }

    #[test]
    fn filter_before_sort_keeps_original_relative_ties() {
        let kinds = [1, 2, 2, 1, 2, 0];
        let t = [5.0, 5.0, 5.0, 5.0, 1.0, 100.0];
        assert_eq!(sorted_indices(&kinds, &t, 2, false), vec![1, 2, 4]);
        assert_eq!(sorted_indices(&kinds, &t, 1, true), vec![0, 3]);
        assert_eq!(sorted_indices(&kinds, &t, 3, false), Vec::<u32>::new());
    }

    #[test]
    fn wasm_abi_returns_order() {
        let kinds = [1u8, 2, 1];
        let times = [4.0f64, 8.0, 5.0];
        let mut out = [0u32; 3];
        let count = unsafe {
            sort_invoice_indices(kinds.as_ptr(), times.as_ptr(), 3, 0, 0, out.as_mut_ptr())
        };
        assert_eq!(count, 3);
        assert_eq!(out, [1, 2, 0]);
    }
}
