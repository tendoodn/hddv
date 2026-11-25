// TP Office deterministic calculations.
// Pure Rust/WebAssembly, no access to Supabase, auth, DOM, or CCCD.
#![cfg_attr(not(test), no_std)]

#[cfg(not(test))]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! { loop {} }

fn leap(year:i32)->bool { year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) }

fn dim(year:i32,month:i32)->i32 {
    match month {
        1|3|5|7|8|10|12=>31,
        4|6|9|11=>30,
        2=>if leap(year) {29} else {28},
        _=>0
    }
}

fn parts(yyyymmdd:i32)->Option<(i32,i32,i32)>{
    let y=yyyymmdd/10000;
    let m=yyyymmdd/100%100;
    let d=yyyymmdd%100;
    if !(1900..=2200).contains(&y) || !(1..=12).contains(&m) || d<1 || d>dim(y,m) {return None;}
    Some((y,m,d))
}

fn day_index(y:i32,m:i32,d:i32)->i32{
    // Proleptic Gregorian calendar, days relative to 1970-01-01.
    let y=y-if m<=2 {1}else{0};
    let era=if y>=0 {y}else{y-399}/400;
    let yoe=y-era*400;
    let m_adj=m+if m>2 {-3}else{9};
    let doy=(153*m_adj+2)/5+d-1;
    let doe=yoe*365+yoe/4-yoe/100+doy;
    era*146097+doe-719468
}

#[no_mangle]
pub extern "C" fn tp_debt_vnd(amount:i64,paid:i64)->i64{
    if amount<0 || paid<0 {return -1;}
    amount.saturating_sub(paid).max(0)
}

#[no_mangle]
pub extern "C" fn tp_expiry_yyyymmdd(start:i32,years:i32)->i32{
    if !(1..=3).contains(&years){return 0;}
    match parts(start){
        Some((y,m,d)) if y+years<=2200=>{
            let end_y=y+years;
            end_y*10000 + m*100 + core::cmp::min(d,dim(end_y,m))
        },
        _=>0
    }
}

#[no_mangle]
pub extern "C" fn tp_days_between(from_yyyymmdd:i32,to_yyyymmdd:i32)->i32{
    match (parts(from_yyyymmdd),parts(to_yyyymmdd)){
        (Some((y1,m1,d1)),Some((y2,m2,d2)))=>
            day_index(y2,m2,d2)-day_index(y1,m1,d1),
        _=>i32::MIN
    }
}

// Exposed for smoke tests, not a backend authorization check.
#[no_mangle]
pub extern "C" fn tp_engine_version()->i32 { 1 }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn matches_js_fallback() {
        assert_eq!(tp_engine_version(), 1);
        assert_eq!(tp_debt_vnd(500_000, 300_000), 200_000);
        assert_eq!(tp_debt_vnd(100, 300), 0);
        assert_eq!(tp_debt_vnd(-1, 0), -1);
        assert_eq!(tp_expiry_yyyymmdd(20240229, 1), 20250228);
        assert_eq!(tp_expiry_yyyymmdd(20240229, 2), 20260228);
        assert_eq!(tp_expiry_yyyymmdd(20240229, 4), 0);
        assert_eq!(tp_days_between(20240228, 20240301), 2);
        assert_eq!(tp_days_between(20230228, 20230301), 1);
        assert_eq!(tp_days_between(20230230, 20230301), i32::MIN);
    }
}
