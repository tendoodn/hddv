/* AutoTax MST — cấu hình triển khai
 * ------------------------------------------------------------------
 * Không chứa khoá bí mật. Chỉ là địa chỉ công khai.
 *
 * apiBase   : đường dẫn proxy CÙNG GỐC (khuyến nghị). Mặc định /mst/api.
 *             Nếu proxy chưa được bật, trang tự chuyển sang gọi trực tiếp broker.
 * brokerUrl : điểm cuối broker đã cấp phép của AutoTax Edge.
 * maxBatch  : số MST tối đa mỗi lượt.
 * ------------------------------------------------------------------
 */
window.AUTOTAX_MST_CONFIG = {
  version: "1.0.0",

  apiBase: "/mst/api",
  brokerUrl: "https://lggtdlxztweyyzdcjkbg.supabase.co/functions/v1/autotax-mst-lookup",

  maxBatch: 50,
  maxTries: 6,
  requestTimeout: 30000,

  // Giãn cách giữa 2 lần xin CAPTCHA của Cổng Thuế (ms) để không bị giới hạn tần suất.
  portalGapMs: 1500,
  // Khi nguồn báo giới hạn lượt: chờ bao lâu rồi thử lại một lần duy nhất (ms).
  rateLimitWaitMs: 8000,

  // Lưu danh sách MST tra gần đây trong sessionStorage (mất khi đóng tab).
  historyLimit: 10
};
