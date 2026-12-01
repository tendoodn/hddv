// Silent startup; only show a compact error/retry notice on failure.
const panel=document.getElementById('tpBoot'),text=document.getElementById('tpBootText');
function showFailure(message){if(panel.dataset.pending!=='true')return;text.textContent=message;panel.hidden=false}
const timer=setTimeout(()=>showFailure('Kết nối quá thời gian. Vui lòng thử lại.'),35000);
import('/tp/app.js?v=cccd-preserve1').catch(()=>{clearTimeout(timer);showFailure('Không tải được ứng dụng. Vui lòng kiểm tra mạng và thử lại.')});
