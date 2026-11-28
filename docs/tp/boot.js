// Keep a usable retry screen even if an external module or network stalls.
const panel=document.getElementById('tpBoot'),text=document.getElementById('tpBootText'),retry=document.getElementById('tpBootRetry');
const timer=setTimeout(()=>{if(!panel.hidden){text.textContent='Kết nối đang chậm. Có thể thử tải lại.';retry.hidden=false}},18000);
import('/tp/app.js?v=mobile36').catch(()=>{clearTimeout(timer);if(!panel.hidden){text.textContent='Không tải được ứng dụng. Vui lòng kiểm tra mạng và thử lại.';retry.hidden=false}});
