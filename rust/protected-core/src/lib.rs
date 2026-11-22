//! AutoTax protected Rust/WASM pilot.
//!
//! These routines validate untrusted local bytes and invoice identifiers.
//! The WASM bundle is NOT a licensing trust boundary: all paid entitlements,
//! atomic quota claims and mutations must be enforced independently by the server.
#![forbid(unsafe_code)]

use wasm_bindgen::prelude::*;

pub fn is_pdf_bytes(bytes: &[u8]) -> bool {
    bytes.len() >= 5 && bytes.starts_with(b"%PDF-")
}

pub fn crc32_ieee(bytes: &[u8]) -> u32 {
    let mut crc: u32 = !0;
    for &byte in bytes {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            let mask = 0u32.wrapping_sub(crc & 1);
            crc = (crc >> 1) ^ (0xedb8_8320 & mask);
        }
    }
    !crc
}

fn valid_field(value: &str, max: usize) -> bool {
    !value.is_empty()
        && value.len() <= max
        && value.bytes().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'/')
        })
}

pub fn canonical_invoice_key(
    mst: &str,
    direction: &str,
    form: &str,
    series: &str,
    number: &str,
) -> Result<String, &'static str> {
    if !matches!(mst.len(), 10 | 12 | 13) || !mst.bytes().all(|b| b.is_ascii_digit()) {
        return Err("invalid_mst");
    }
    if !matches!(direction, "purchase" | "sold") {
        return Err("invalid_direction");
    }
    if !valid_field(form, 60) || !valid_field(series, 60) || !valid_field(number, 60) {
        return Err("invalid_invoice_identity");
    }
    // Length prefix prevents delimiter collisions and preserves leading zeros.
    let fields = [mst, direction, form, series, number];
    Ok(fields.iter().map(|field| format!("{}:{}", field.len(), field))
        .collect::<Vec<_>>().join("|"))
}

#[wasm_bindgen]
pub fn pdf_signature_valid(bytes: &[u8]) -> bool {
    is_pdf_bytes(bytes)
}

#[wasm_bindgen]
pub fn invoice_crc32(bytes: &[u8]) -> u32 {
    crc32_ieee(bytes)
}

#[wasm_bindgen]
pub fn invoice_identity(
    mst: &str,
    direction: &str,
    form: &str,
    series: &str,
    number: &str,
) -> Result<String, JsValue> {
    canonical_invoice_key(mst, direction, form, series, number)
        .map_err(JsValue::from_str)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pdf_signature_matches_existing_extension_contract() {
        assert!(is_pdf_bytes(b"%PDF-"));
        assert!(is_pdf_bytes(b"%PDF-1.7\ncontent"));
        assert!(!is_pdf_bytes(b"<html>not a pdf"));
        assert!(!is_pdf_bytes(b"%PDF"));
    }

    #[test]
    fn crc32_standard_vector() {
        assert_eq!(crc32_ieee(b"123456789"), 0xcbf4_3926);
        assert_eq!(crc32_ieee(b""), 0);
    }

    #[test]
    fn identity_is_unambiguous_and_preserves_zeroes() {
        let a = canonical_invoice_key("0123456789", "purchase", "1C26", "AA/26E", "0000123").unwrap();
        let b = canonical_invoice_key("0123456789", "purchase", "1C26", "AA/26E", "123").unwrap();
        assert_ne!(a, b);
        assert!(a.contains("7:0000123"));
    }

    #[test]
    fn rejects_invalid_identity_without_guessing() {
        assert!(canonical_invoice_key("123", "purchase", "1C", "AA", "1").is_err());
        assert!(canonical_invoice_key("0123456789", "free", "1C", "AA", "1").is_err());
        assert!(canonical_invoice_key("0123456789", "sold", "1C", "AA", "1|2").is_err());
        assert!(canonical_invoice_key("0123456789", "sold", "1C", "AA", "").is_err());
    }
}
